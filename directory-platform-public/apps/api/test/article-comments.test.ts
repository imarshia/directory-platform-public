import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "better-auth/crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { publicContentSnapshotSchema } from "@directory/shared";
import { createAuth } from "../src/auth";
import { createMathCaptcha, verifyMathCaptcha } from "../src/captcha";
import { app } from "../src/index";
import type { Env } from "../src/env";

// Same real-SQLite-behind-D1 harness as reviews.test.ts.
function d1(db: DatabaseSync) {
  const clean = (args: unknown[]) =>
    args.map((a) =>
      a === undefined ? null : typeof a === "boolean" ? (a ? 1 : 0) : a,
    ) as never[];
  function statement(sql: string, args: unknown[] = []) {
    return {
      bind: (...next: unknown[]) => statement(sql, next),
      async run() {
        const result = db.prepare(sql).run(...clean(args));
        return { success: true, meta: { changes: Number(result.changes) } };
      },
      async all<T>() {
        return {
          success: true,
          results: db.prepare(sql).all(...clean(args)) as T[],
          meta: { changes: 0 },
        };
      },
      async first<T>() {
        return (db.prepare(sql).get(...clean(args)) as T) ?? null;
      },
      async raw<T>() {
        return db.prepare(sql).all(...clean(args)) as T[];
      },
    };
  }
  return {
    prepare: (sql: string) => statement(sql),
    async batch(statements: { run: () => Promise<unknown> }[]) {
      const out = [];
      for (const stmt of statements) out.push(await stmt.run());
      return out;
    },
  };
}

const NOW = "2026-12-24T00:00:00.000Z";
const SECRET = "test-secret-at-least-32-characters-long";
let env: Env;
let adminCookie = "";
let userCookie = "";
let otherCookie = "";

async function makeEnv(excludeMigration?: string): Promise<Env> {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(
    new URL("../migrations", import.meta.url),
  ).sort()) {
    if (file === excludeMigration) continue;
    db.exec(
      readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"),
    );
  }
  for (const [id, slug, status] of [
    ["art_1", "test-article", "published"],
    ["art_draft", "draft-article", "draft"],
  ] as const) {
    db.prepare(
      `INSERT INTO articles (id, title, slug, excerpt, body, author, status, created_at, updated_at, published_at)
       VALUES (?, ?, ?, 'A test article excerpt', 'Body', 'Tester', ?, ?, ?, ?)`,
    ).run(id, `Article ${slug}`, slug, status, NOW, NOW, NOW);
  }
  const hash = await hashPassword("a-long-password-12+");
  const users: [string, string, string, string, string | null][] = [
    ["usr_admin", "Admin", "admin@example.com", "admin", null],
    [
      "usr_user",
      "Sara User",
      "user@example.com",
      "user",
      "https://example.com/sara.png",
    ],
    ["usr_other", "Other User", "other@example.com", "user", null],
  ];
  for (const [id, name, email, role, image] of users) {
    db.prepare(
      `INSERT INTO "user" ("id", "name", "email", "emailVerified", "image", "role", "createdAt", "updatedAt")
       VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
    ).run(id, name, email, image, role, NOW, NOW);
    db.prepare(
      `INSERT INTO "account" ("id", "userId", "accountId", "providerId", "password", "createdAt", "updatedAt")
       VALUES (?, ?, ?, 'credential', ?, ?, ?)`,
    ).run(`acc_${id}`, id, id, hash, NOW, NOW);
  }
  return {
    DB: d1(db),
    BETTER_AUTH_SECRET: SECRET,
    BETTER_AUTH_URL: "https://directory-admin.example.workers.dev",
    CONTENT_EXPORT_TOKEN: "export-token-0123456789abcdef0123456789",
    ENVIRONMENT: "test",
  } as unknown as Env;
}

async function signIn(targetEnv: Env, email: string): Promise<string> {
  const response = await createAuth(targetEnv).api.signInEmail({
    body: { email, password: "a-long-password-12+" },
    asResponse: true,
  });
  const cookie = response.headers.get("set-cookie") ?? "";
  expect(cookie).toContain("better-auth");
  return cookie.split(";")[0] ?? "";
}

function call(path: string, cookie: string, init: RequestInit = {}) {
  return app.request(
    path,
    {
      ...init,
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
        ...(init.headers ?? {}),
      },
    },
    env,
  );
}

interface Challenge {
  question: string;
  a: number;
  b: number;
  operator: "+" | "-";
  token: string;
}

async function fetchCaptcha(cookie: string, articleId = "art_1") {
  const response = await call(
    `/api/public/articles/${articleId}/comments/captcha`,
    cookie,
  );
  expect(response.status).toBe(200);
  const challenge = (await response.json()) as Challenge;
  const answer =
    challenge.operator === "+"
      ? challenge.a + challenge.b
      : challenge.a - challenge.b;
  return { challenge, answer };
}

async function postComment(
  cookie: string,
  overrides: Record<string, unknown> = {},
  articleId = "art_1",
) {
  const { challenge, answer } = await fetchCaptcha(cookie, articleId);
  return call(`/api/public/articles/${articleId}/comments`, cookie, {
    method: "POST",
    body: JSON.stringify({
      name: "Sara",
      rating: 5,
      body: "Very useful article, thanks",
      captchaToken: challenge.token,
      captchaAnswer: answer,
      ...overrides,
    }),
  });
}

beforeAll(async () => {
  env = await makeEnv();
  adminCookie = await signIn(env, "admin@example.com");
  userCookie = await signIn(env, "user@example.com");
  otherCookie = await signIn(env, "other@example.com");
});

describe("math captcha", () => {
  it("verifies a signed challenge and rejects tampering, wrong subject and expiry", async () => {
    const challenge = await createMathCaptcha(SECRET, "art_1:usr_user");
    const answer =
      challenge.operator === "+"
        ? challenge.a + challenge.b
        : challenge.a - challenge.b;
    await expect(
      verifyMathCaptcha(SECRET, "art_1:usr_user", challenge.token, answer),
    ).resolves.toBe(true);
    await expect(
      verifyMathCaptcha(SECRET, "art_1:usr_user", challenge.token, answer + 1),
    ).resolves.toBe(false);
    await expect(
      verifyMathCaptcha(SECRET, "art_1:usr_other", challenge.token, answer),
    ).resolves.toBe(false);
    const tampered = `${challenge.token.slice(0, -2)}xx`;
    await expect(
      verifyMathCaptcha(SECRET, "art_1:usr_user", tampered, answer),
    ).resolves.toBe(false);
    await expect(
      verifyMathCaptcha(
        SECRET,
        "art_1:usr_user",
        challenge.token,
        answer,
        Date.now() + 11 * 60 * 1000,
      ),
    ).resolves.toBe(false);
    await expect(
      verifyMathCaptcha(
        "wrong-secret-wrong-secret-wrong-secret",
        "art_1:usr_user",
        challenge.token,
        answer,
      ),
    ).resolves.toBe(false);
  });
});

describe("article comments", () => {
  it("rejects anonymous writes/captcha and public users on admin routes", async () => {
    const anonPost = await call("/api/public/articles/art_1/comments", "", {
      method: "POST",
      body: JSON.stringify({
        name: "Anon",
        rating: 5,
        body: "Hello there",
        captchaToken: "x",
        captchaAnswer: 1,
      }),
    });
    expect(anonPost.status).toBe(401);
    const anonCaptcha = await call(
      "/api/public/articles/art_1/comments/captcha",
      "",
    );
    expect(anonCaptcha.status).toBe(401);
    const adminRoute = await call("/api/admin/article-comments", userCookie);
    expect(adminRoute.status).toBe(403);
    const draftCaptcha = await call(
      "/api/public/articles/art_draft/comments/captcha",
      userCookie,
    );
    expect(draftCaptcha.status).toBe(404);
    const draftList = await call("/api/public/articles/art_draft/comments", "");
    expect(draftList.status).toBe(404);
  });

  it("requires a correct captcha, creates pending, enforces one per user", async () => {
    const { challenge, answer } = await fetchCaptcha(userCookie);
    const wrong = await call(
      "/api/public/articles/art_1/comments",
      userCookie,
      {
        method: "POST",
        body: JSON.stringify({
          name: "Sara",
          rating: 5,
          body: "Very useful article, thanks",
          captchaToken: challenge.token,
          captchaAnswer: answer + 1,
        }),
      },
    );
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: string }).error).toBe(
      "captcha_invalid",
    );

    const created = await postComment(userCookie);
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      item: { displayName: string; status: string; authorImage: string };
    };
    expect(createdBody.item.displayName).toBe("Sara");
    expect(createdBody.item.status).toBe("pending");
    expect(createdBody.item.authorImage).toBe("https://example.com/sara.png");

    const duplicate = await postComment(userCookie);
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { error: string }).error).toBe(
      "already_commented",
    );

    // Pending comment is invisible publicly.
    const publicBefore = await call("/api/public/articles/art_1/comments", "");
    const beforeBody = (await publicBefore.json()) as {
      items: unknown[];
      aggregate: unknown;
    };
    expect(beforeBody.items).toHaveLength(0);
    expect(beforeBody.aggregate).toBeNull();

    // /me returns profile name/email/image plus the pending comment.
    const me = await call("/api/public/articles/art_1/comments/me", userCookie);
    const meBody = (await me.json()) as {
      user: { name: string; email: string; image: string };
      item: { status: string };
    };
    expect(meBody.user).toEqual({
      name: "Sara User",
      email: "user@example.com",
      image: "https://example.com/sara.png",
    });
    expect(meBody.item.status).toBe("pending");
  });

  it("moderates with admin reply, aggregates, and exports approved only", async () => {
    const otherCreated = await postComment(otherCookie, {
      name: "Other",
      rating: 3,
      body: "Decent but short",
    });
    expect(otherCreated.status).toBe(201);

    const pending = await call(
      "/api/admin/article-comments?status=pending",
      adminCookie,
    );
    const pendingBody = (await pending.json()) as {
      items: {
        id: string;
        displayName: string;
        authorName: string;
        authorEmail: string;
        authorImage: string | null;
        articleTitle: string;
        articleSlug: string;
      }[];
    };
    expect(pendingBody.items).toHaveLength(2);
    const sara = pendingBody.items.find((i) => i.displayName === "Sara");
    expect(sara?.authorName).toBe("Sara User");
    expect(sara?.authorEmail).toBe("user@example.com");
    expect(sara?.authorImage).toBe("https://example.com/sara.png");
    expect(sara?.articleSlug).toBe("test-article");

    // Approve Sara's comment together with an admin reply.
    const approve = await call(
      `/api/admin/article-comments/${sara?.id}`,
      adminCookie,
      {
        method: "PUT",
        body: JSON.stringify({
          status: "approved",
          adminReply: "Thanks for your feedback",
        }),
      },
    );
    expect(approve.status).toBe(200);
    const approveBody = (await approve.json()) as {
      item: { adminReply: string; replyAt: string };
    };
    expect(approveBody.item.adminReply).toBe("Thanks for your feedback");
    expect(approveBody.item.replyAt).toBeTruthy();

    const other = pendingBody.items.find((i) => i.displayName === "Other");
    const approveOther = await call(
      `/api/admin/article-comments/${other?.id}`,
      adminCookie,
      { method: "PUT", body: JSON.stringify({ status: "approved" }) },
    );
    expect(approveOther.status).toBe(200);

    const publicAfter = await call("/api/public/articles/art_1/comments", "");
    const afterBody = (await publicAfter.json()) as {
      items: { displayName: string; adminReply: string | null }[];
      aggregate: {
        articleId: string;
        averageRating: number;
        commentCount: number;
      };
    };
    expect(afterBody.items).toHaveLength(2);
    expect(
      afterBody.items.find((i) => i.displayName === "Sara")?.adminReply,
    ).toBe("Thanks for your feedback");
    expect(afterBody.aggregate).toEqual({
      articleId: "art_1",
      averageRating: 4,
      commentCount: 2,
      reviewCount: 2,
    });

    const exported = await app.request(
      "/internal/export/public",
      {
        headers: {
          authorization: "Bearer export-token-0123456789abcdef0123456789",
        },
      },
      env,
    );
    expect(exported.status).toBe(200);
    const snapshot = publicContentSnapshotSchema.parse(await exported.json());
    expect(snapshot.articleComments).toHaveLength(2);
    expect(
      snapshot.articleComments.every(
        (comment) => comment.status === "approved",
      ),
    ).toBe(true);
    expect(snapshot.articleCommentAggregates).toEqual([
      { articleId: "art_1", averageRating: 4, commentCount: 2, reviewCount: 2 },
    ]);

    // Empty moderation payload is rejected.
    const empty = await call(
      `/api/admin/article-comments/${sara?.id}`,
      adminCookie,
      { method: "PUT", body: JSON.stringify({}) },
    );
    expect(empty.status).toBe(400);
  });

  it("editing own comment returns it to pending and clears the admin reply", async () => {
    const { challenge, answer } = await fetchCaptcha(userCookie);
    const edited = await call(
      "/api/public/articles/art_1/comments",
      userCookie,
      {
        method: "PUT",
        body: JSON.stringify({
          name: "Sara Updated",
          rating: 4,
          body: "Updated opinion after rereading",
          captchaToken: challenge.token,
          captchaAnswer: answer,
        }),
      },
    );
    expect(edited.status).toBe(200);
    const editedBody = (await edited.json()) as {
      item: {
        status: string;
        adminReply: string | null;
        replyAt: string | null;
      };
    };
    expect(editedBody.item.status).toBe("pending");
    expect(editedBody.item.adminReply).toBeNull();
    expect(editedBody.item.replyAt).toBeNull();

    const publicNow = await call("/api/public/articles/art_1/comments", "");
    const nowBody = (await publicNow.json()) as {
      items: unknown[];
      aggregate: { commentCount: number };
    };
    expect(nowBody.items).toHaveLength(1);
    expect(nowBody.aggregate.commentCount).toBe(1);

    // Admin rejects, then deletes; overview counts pending before that.
    const overview = await call("/api/admin/overview", adminCookie);
    expect(
      ((await overview.json()) as { pendingArticleComments: number })
        .pendingArticleComments,
    ).toBe(1);

    const pending = await call(
      "/api/admin/article-comments?status=pending",
      adminCookie,
    );
    const pendingItems = ((await pending.json()) as { items: { id: string }[] })
      .items;
    expect(pendingItems).toHaveLength(1);
    const commentId = pendingItems[0]?.id ?? "";
    const reject = await call(
      `/api/admin/article-comments/${commentId}`,
      adminCookie,
      { method: "PUT", body: JSON.stringify({ status: "rejected" }) },
    );
    expect(reject.status).toBe(200);
    const removed = await call(
      `/api/admin/article-comments/${commentId}`,
      adminCookie,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(200);
    const me = await call("/api/public/articles/art_1/comments/me", userCookie);
    expect(((await me.json()) as { item: unknown }).item).toBeNull();
  });

  it("accepts the generic public captcha, displayName and string answer", async () => {
    const anonCaptcha = await call("/api/public/captcha", "");
    expect(anonCaptcha.status).toBe(200);
    const challenge = (await anonCaptcha.json()) as Challenge;
    const answer =
      challenge.operator === "+"
        ? challenge.a + challenge.b
        : challenge.a - challenge.b;
    const created = await call(
      "/api/public/articles/art_1/comments",
      userCookie,
      {
        method: "POST",
        body: JSON.stringify({
          displayName: "Sara Public",
          rating: 5,
          body: "Submitted through the public form shape",
          captchaToken: challenge.token,
          captchaAnswer: String(answer),
        }),
      },
    );
    expect(created.status).toBe(201);
    const pending = await call(
      "/api/admin/article-comments?status=pending",
      adminCookie,
    );
    const items = ((await pending.json()) as { items: { id: string }[] }).items;
    expect(items).toHaveLength(1);
    const removed = await call(
      `/api/admin/article-comments/${items[0]?.id}`,
      adminCookie,
      { method: "DELETE" },
    );
    expect(removed.status).toBe(200);
  });

  it("rate limits comment write attempts per user", async () => {
    // otherCookie has used 1 write attempt so far; 9 wrong-captcha
    // attempts bring it to the 10/hour limit, the next is rejected.
    for (let attempt = 0; attempt < 9; attempt += 1) {
      const { challenge, answer } = await fetchCaptcha(otherCookie);
      const response = await call(
        "/api/public/articles/art_1/comments",
        otherCookie,
        {
          method: "POST",
          body: JSON.stringify({
            name: "Other",
            rating: 3,
            body: "Guessing the captcha",
            captchaToken: challenge.token,
            captchaAnswer: answer + 1,
          }),
        },
      );
      expect(response.status).toBe(400);
    }
    const { challenge, answer } = await fetchCaptcha(otherCookie);
    const limited = await call(
      "/api/public/articles/art_1/comments",
      otherCookie,
      {
        method: "POST",
        body: JSON.stringify({
          name: "Other",
          rating: 3,
          body: "One attempt too many",
          captchaToken: challenge.token,
          captchaAnswer: answer,
        }),
      },
    );
    expect(limited.status).toBe(429);
  });
});

describe("pre-migration tolerance (no 0012)", () => {
  it("export and public list keep working without article_comments", async () => {
    const legacyEnv = await makeEnv("0012_article_comments.sql");
    const exported = await app.request(
      "/internal/export/public",
      {
        headers: {
          authorization: "Bearer export-token-0123456789abcdef0123456789",
        },
      },
      legacyEnv,
    );
    expect(exported.status).toBe(200);
    const snapshot = publicContentSnapshotSchema.parse(await exported.json());
    expect(snapshot.articleComments).toEqual([]);
    expect(snapshot.articleCommentAggregates).toEqual([]);

    const list = await app.request(
      "/api/public/articles/art_1/comments",
      {},
      legacyEnv,
    );
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ items: [], aggregate: null });
  });
});

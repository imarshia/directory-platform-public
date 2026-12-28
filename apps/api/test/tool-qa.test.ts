import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "better-auth/crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../src/auth";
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
    ["tool_1", "ollama", "published"],
    ["tool_draft", "draft-tool", "draft"],
  ] as const) {
    db.prepare(
      `INSERT INTO listings (id, type, name, slug, summary, status, created_at, updated_at, published_at)
       VALUES (?, 'tool', ?, ?, 'Summary', ?, ?, ?, ?)`,
    ).run(id, slug, slug, status, NOW, NOW, NOW);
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

async function fetchCaptcha() {
  const response = await call(`/api/public/captcha`, "");
  expect(response.status).toBe(200);
  const challenge = (await response.json()) as Challenge;
  const answer =
    challenge.operator === "+"
      ? challenge.a + challenge.b
      : challenge.a - challenge.b;
  return { challenge, answer };
}

async function postQa(
  cookie: string,
  overrides: Record<string, unknown> = {},
  listingId = "tool_1",
) {
  const { challenge, answer } = await fetchCaptcha();
  return call(`/api/public/tools/${listingId}/qa`, cookie, {
    method: "POST",
    body: JSON.stringify({
      name: "Sara",
      body: "Does it run on a normal laptop?",
      pageType: "tool",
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

describe("tool Q&A", () => {
  let questionId = "";

  it("rejects anonymous writes and non-admin moderation", async () => {
    expect((await postQa("")).status).toBe(401);
    expect((await call("/api/admin/tool-qa", userCookie)).status).toBe(403);
  });

  it("stores a question as pending and hides it publicly", async () => {
    const res = await postQa(userCookie);
    expect(res.status).toBe(201);
    const data = (await res.json()) as { item: { id: string; status: string } };
    expect(data.item.status).toBe("pending");
    questionId = data.item.id;
    const list = await call("/api/public/tools/tool_1/qa?page=tool", "");
    expect(list.status).toBe(200);
    expect(((await list.json()) as { items: unknown[] }).items).toHaveLength(0);
  });

  it("honeypot submissions store nothing", async () => {
    const res = await postQa(userCookie, { website: "https://spam.example" });
    expect(res.status).toBe(201);
    const admin = await call("/api/admin/tool-qa?status=pending", adminCookie);
    const items = ((await admin.json()) as { items: unknown[] }).items;
    expect(items).toHaveLength(1);
  });

  it("rejects replies to pending parents and draft tools", async () => {
    expect((await postQa(otherCookie, { parentId: questionId })).status).toBe(400);
    expect((await postQa(userCookie, {}, "tool_draft")).status).toBe(404);
    expect((await call("/api/public/tools/tool_1/qa?page=bogus", "")).status).toBe(400);
  });

  it("admin approval publishes; users reply to each other threaded", async () => {
    const approve = await call(`/api/admin/tool-qa/${questionId}`, adminCookie, {
      method: "PUT",
      body: JSON.stringify({ status: "approved" }),
    });
    expect(approve.status).toBe(200);
    const reply = await postQa(otherCookie, {
      parentId: questionId,
      body: "Yes, the 8B model runs fine.",
    });
    expect(reply.status).toBe(201);
    const replyId = ((await reply.json()) as { item: { id: string } }).item.id;
    await call(`/api/admin/tool-qa/${replyId}`, adminCookie, {
      method: "PUT",
      body: JSON.stringify({ status: "approved" }),
    });
    const list = await call("/api/public/tools/tool_1/qa?page=tool", "");
    const items = ((await list.json()) as {
      items: { id: string; parentId: string | null }[];
    }).items;
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.id === replyId)?.parentId).toBe(questionId);
    // Alternatives page is a separate thread.
    const alt = await call("/api/public/tools/tool_1/qa?page=alternatives", "");
    expect(((await alt.json()) as { items: unknown[] }).items).toHaveLength(0);
  });

  it("admin list carries source page label data", async () => {
    const res = await call("/api/admin/tool-qa?status=approved", adminCookie);
    const items = ((await res.json()) as {
      items: { pageType: string; listingSlug: string; parentBody: string | null }[];
    }).items;
    expect(items[0]?.listingSlug).toBe("ollama");
    expect(items.some((i) => i.parentBody)).toBe(true);
  });
});

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "better-auth/crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { googleLoginEnabled } from "../src/auth";
import { createAuth } from "../src/auth";
import { app } from "../src/index";
import type { Env } from "../src/env";

// Real SQLite behind a minimal D1-shaped wrapper: the exact production
// SQL and Better Auth session flow run, only the D1 transport is faked.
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

const NOW = "2026-12-22T00:00:00.000Z";
let env: Env;
let adminCookie = "";
let userCookie = "";
let otherCookie = "";

async function signIn(email: string): Promise<string> {
  const response = await createAuth(env).api.signInEmail({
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

beforeAll(async () => {
  const db = new DatabaseSync(":memory:");
  for (const file of [
    "0001_init.sql",
    "0002_auth.sql",
    "0003_seo.sql",
    "0005_storage_key.sql",
    "0006_reviews.sql",
    "0007_security_rate_limits.sql",
    "0008_article_body_format.sql",
    "0011_article_faqs.sql",
    "0013_article_categories.sql",
    "0017_two_factor.sql",
  ]) {
    db.exec(
      readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"),
    );
  }
  db.prepare(
    `INSERT INTO categories (id,parent_id,listing_type,name,slug,status,created_at,updated_at)
     VALUES ('cat_cafe','cat_businesses',NULL,'کافه','cafe','published',?,?),
            ('cat_tehran','cat_places',NULL,'تهران','tehran','published',?,?)`,
  ).run(NOW,NOW,NOW,NOW);
  db.prepare(
    `INSERT INTO listings (id, type, name, slug, summary, status, created_at, updated_at, published_at)
     VALUES ('lst_1', 'business', 'Test Biz', 'test-biz', 'A test business summary', 'published', ?, ?, ?)`,
  ).run(NOW, NOW, NOW);
  const hash = await hashPassword("a-long-password-12+");
  const users: [string, string, string][] = [
    ["usr_admin", "admin@example.com", "admin"],
    ["usr_user", "user@example.com", "user"],
    ["usr_other", "other@example.com", "user"],
  ];
  for (const [id, email, role] of users) {
    db.prepare(
      `INSERT INTO "user" ("id", "name", "email", "emailVerified", "role", "createdAt", "updatedAt")
       VALUES (?, ?, ?, 1, ?, ?, ?)`,
    ).run(id, id, email, role, NOW, NOW);
    db.prepare(
      `INSERT INTO "account" ("id", "userId", "accountId", "providerId", "password", "createdAt", "updatedAt")
       VALUES (?, ?, ?, 'credential', ?, ?, ?)`,
    ).run(`acc_${id}`, id, id, hash, NOW, NOW);
  }
  env = {
    DB: d1(db),
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters-long",
    BETTER_AUTH_URL: "https://directory-admin.example.workers.dev",
    CONTENT_EXPORT_TOKEN: "export-token-0123456789abcdef0123456789",
    ENVIRONMENT: "test",
  } as unknown as Env;
  adminCookie = await signIn("admin@example.com");
  userCookie = await signIn("user@example.com");
  otherCookie = await signIn("other@example.com");
});

describe("reviews", () => {
  it("enables Google login only when both secrets are set", () => {
    expect(googleLoginEnabled(env)).toBe(false);
    expect(
      googleLoginEnabled({
        ...env,
        GOOGLE_CLIENT_ID: " id ",
        GOOGLE_CLIENT_SECRET: "secret",
      }),
    ).toBe(true);
  });

  it("rejects anonymous review submission and public users on admin routes", async () => {
    const anon = await call("/api/public/listings/lst_1/reviews", "", {
      method: "POST",
      body: JSON.stringify({ rating: 5, body: "Great place" }),
    });
    expect(anon.status).toBe(401);
    const adminRoute = await call("/api/admin/reviews", userCookie);
    expect(adminRoute.status).toBe(403);
    const overview = await call("/api/admin/overview", userCookie);
    expect(overview.status).toBe(403);
    const adminOk = await call("/api/admin/reviews", adminCookie);
    expect(adminOk.status).toBe(200);
  });

  it("creates a pending review, enforces one per user, moderates, exports approved only", async () => {
    const created = await call(
      "/api/public/listings/lst_1/reviews",
      userCookie,
      {
        method: "POST",
        body: JSON.stringify({ rating: 4, body: "Good service overall" }),
      },
    );
    expect(created.status).toBe(201);
    const duplicate = await call(
      "/api/public/listings/lst_1/reviews",
      userCookie,
      { method: "POST", body: JSON.stringify({ rating: 5, body: "Again" }) },
    );
    expect(duplicate.status).toBe(409);

    // Pending review is invisible publicly and in the export.
    const publicBefore = await call("/api/public/listings/lst_1/reviews", "");
    const beforeBody = (await publicBefore.json()) as {
      items: unknown[];
      aggregate: unknown;
    };
    expect(beforeBody.items).toHaveLength(0);
    expect(beforeBody.aggregate).toBeNull();

    const pending = await call(
      "/api/admin/reviews?status=pending",
      adminCookie,
    );
    const pendingBody = (await pending.json()) as {
      items: { id: string; authorEmail: string }[];
    };
    expect(pendingBody.items).toHaveLength(1);
    expect(pendingBody.items[0]?.authorEmail).toBe("user@example.com");
    const reviewId = pendingBody.items[0]?.id ?? "";

    const approve = await call(`/api/admin/reviews/${reviewId}`, adminCookie, {
      method: "PUT",
      body: JSON.stringify({ status: "approved" }),
    });
    expect(approve.status).toBe(200);

    const publicAfter = await call("/api/public/listings/lst_1/reviews", "");
    const afterBody = (await publicAfter.json()) as {
      items: { rating: number }[];
      aggregate: { averageRating: number; reviewCount: number };
    };
    expect(afterBody.items).toHaveLength(1);
    expect(afterBody.aggregate).toEqual({
      listingId: "lst_1",
      averageRating: 4,
      reviewCount: 1,
    });

    const exported = await app.request(
      "/internal/export/public",
      { headers: { authorization: "Bearer export-token-0123456789abcdef0123456789" } },
      env,
    );
    expect(exported.status).toBe(200);
    const snapshot = (await exported.json()) as {
      reviews: { status: string }[];
      reviewAggregates: { reviewCount: number }[];
    };
    expect(snapshot.reviews).toHaveLength(1);
    expect(snapshot.reviews[0]?.status).toBe("approved");
    expect(snapshot.reviewAggregates[0]?.reviewCount).toBe(1);
  });

  it("editing own review returns it to pending; others cannot edit or delete it", async () => {
    const otherEdit = await call(
      "/api/public/listings/lst_1/reviews",
      otherCookie,
      {
        method: "PUT",
        body: JSON.stringify({ rating: 1, body: "Hijack attempt" }),
      },
    );
    expect(otherEdit.status).toBe(404);
    const otherDelete = await call(
      "/api/public/listings/lst_1/reviews",
      otherCookie,
      {
        method: "DELETE",
      },
    );
    expect(otherDelete.status).toBe(404);

    const edited = await call(
      "/api/public/listings/lst_1/reviews",
      userCookie,
      {
        method: "PUT",
        body: JSON.stringify({ rating: 5, body: "Even better now" }),
      },
    );
    expect(edited.status).toBe(200);
    const mine = await call(
      "/api/public/listings/lst_1/reviews/me",
      userCookie,
    );
    const mineBody = (await mine.json()) as { item: { status: string } };
    expect(mineBody.item.status).toBe("pending");

    const removed = await call(
      "/api/public/listings/lst_1/reviews",
      userCookie,
      {
        method: "DELETE",
      },
    );
    expect(removed.status).toBe(200);
  });

  it("creates article with fresh slug and only conflicts on real duplicate", async () => {
    const payload={title:"بهترین شمع برای تارا",slug:"tara-spark-plug-2",excerpt:"این یک چکیده تستی برای مقاله است.",body:"<p>متن</p>",bodyFormat:"html",author:"عرشیا",categoryIds:["cat_businesses","cat_cafe","cat_tehran"],status:"published",sourceType:"research",faqs:[{question:"سوال اول؟",answer:"پاسخ اول",sortOrder:0},{question:"سوال دوم؟",answer:"پاسخ دوم",sortOrder:1}]};
    const created=await call("/api/admin/articles",adminCookie,{method:"POST",body:JSON.stringify(payload)});
    expect(created.status).toBe(201);
    const listed=await call("/api/admin/articles",adminCookie); const items=((await listed.json()) as {items:{slug:string;categoryIds:string[];faqs:{question:string}[]}[]}).items;
    expect(items.find(a=>a.slug==="tara-spark-plug-2")?.faqs.map(f=>f.question)).toEqual(["سوال اول؟","سوال دوم؟"]);
    expect(items.find(a=>a.slug==="tara-spark-plug-2")?.categoryIds).toEqual(["cat_businesses","cat_cafe","cat_tehran"]);
    const duplicate=await call("/api/admin/articles",adminCookie,{method:"POST",body:JSON.stringify(payload)});
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as {suggestion:string}).suggestion).toBe("tara-spark-plug-3");
  });
});

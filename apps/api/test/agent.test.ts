import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import type { Env } from "../src/env";

const TOKEN = "agent-token-for-tests-0123456789abcdef";
const auth = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };

interface FakeState {
  articles: Record<string, unknown>[];
  categories: { id: string; slug: string; status: string }[];
  inserts: string[];
}

/** In-memory D1 stand-in covering the agent import/stats SQL paths. */
function fakeEnv(state: FakeState): Env {
  const db = {
    prepare(sql: string) {
      const stmt = {
        bind(...args: unknown[]) {
          return {
            sql,
            args,
            async first() {
              if (sql.includes("security_rate_limits")) return { count: 1 };
              if (sql.includes("AS count")) return { count: args.length };
              if (sql.includes("COUNT(*) AS n")) return { n: 3 };
              if (sql.includes("FROM articles WHERE slug")) {
                const row = state.articles.find((a) => a.slug === args[0]);
                return row ? { id: row.id, status: row.status } : null;
              }
              if (sql.includes("FROM categories WHERE slug")) {
                const row = state.categories.find((c) => c.slug === args[0]);
                return row ? { id: row.id, status: row.status } : null;
              }
              if (sql.includes("publish_runs")) return null;
              return null;
            },
            async all() {
              if (sql.includes("FROM categories WHERE slug IN")) {
                return {
                  results: state.categories.filter((c) =>
                    (args as string[]).includes(c.slug),
                  ),
                };
              }
              if (sql.includes("FROM articles ORDER BY"))
                return { results: state.articles };
              return { results: [] };
            },
            async run() {
              state.inserts.push(sql);
              if (sql.startsWith("INSERT INTO articles")) {
                state.articles.push({
                  id: args[0],
                  title: args[1],
                  slug: args[2],
                  excerpt: args[3],
                  body: args[4],
                  body_format: args[5],
                  cover_media_id: args[6],
                  category_id: args[7],
                  author: args[8],
                  status: args[9],
                  meta_title: args[10],
                  meta_description: args[11],
                  canonical_url: args[12],
                  noindex: args[13],
                  source_type: args[14],
                  source_url: args[15],
                  created_at: args[16],
                  updated_at: args[17],
                  published_at: args[18],
                });
              }
              return { meta: { changes: 1 } };
            },
          };
        },
        first: () => stmt.bind().first(),
        all: () => stmt.bind().all(),
        run: () => stmt.bind().run(),
      };
      return stmt;
    },
    async batch(statements: { sql: string }[]) {
      for (const s of statements) state.inserts.push(s.sql);
      return statements.map(() => ({ meta: { changes: 1 } }));
    },
  };
  return {
    DB: db,
    BETTER_AUTH_SECRET: "test-secret-that-is-long-enough-for-tests",
    CONTENT_EXPORT_TOKEN: "export-token-for-tests-0123456789abcdef",
    AGENT_API_TOKEN: TOKEN,
    ENVIRONMENT: "test",
  } as unknown as unknown as Env;
}

const articlePayload = {
  title: "بهترین ابزارهای ایمیل مارکتینگ ایرانی",
  slug: "best-iranian-email-marketing-tools",
  excerpt: "مقایسه پنج سرویس ایرانی با قیمت واقعی و سقف ارسال مشخص برای انتخاب درست.",
  body: "<p>متن مقاله</p>",
  bodyFormat: "html",
  author: "عرشیا صدرالذاکرین",
  categorySlugs: ["tools"],
  faqs: [
    { question: "سوال اول چیست؟", answer: "پاسخ اول این است." },
    { question: "سوال دوم چیست؟", answer: "پاسخ دوم این است." },
  ],
};

describe("agent API", () => {
  it("fails closed without a token and rejects a wrong token", async () => {
    const state: FakeState = { articles: [], categories: [], inserts: [] };
    const noToken = { ...fakeEnv(state), AGENT_API_TOKEN: undefined } as unknown as Env;
    expect((await app.request("/api/agent/stats", { headers: auth }, noToken)).status).toBe(503);
    const wrong = await app.request(
      "/api/agent/stats",
      { headers: { authorization: "Bearer wrong" } },
      fakeEnv(state),
    );
    expect(wrong.status).toBe(401);
  });

  it("serves the OpenAPI spec publicly without secrets", async () => {
    const state: FakeState = { articles: [], categories: [], inserts: [] };
    const response = await app.request("/api/agent/openapi.json", {}, fakeEnv(state));
    expect(response.status).toBe(200);
    const spec = (await response.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/agent/articles/import"]).toBeTruthy();
    expect(spec.paths["/api/agent/articles/by-slug/{slug}/faqs"]).toBeTruthy();
    expect(JSON.stringify(spec)).not.toContain(TOKEN);
  });

  it("imports an article with FAQs as draft and is idempotent by slug", async () => {
    const state: FakeState = {
      articles: [],
      categories: [{ id: "cat_tools", slug: "tools", status: "published" }],
      inserts: [],
    };
    const env = fakeEnv(state);
    const created = await app.request(
      "/api/agent/articles/import",
      { method: "POST", headers: auth, body: JSON.stringify(articlePayload) },
      env,
    );
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as Record<string, unknown>;
    expect(createdBody.action).toBe("created");
    expect(createdBody.status).toBe("draft");
    expect(createdBody.faqCount).toBe(2);
    expect(state.inserts.some((s) => s.includes("INSERT INTO article_faqs"))).toBe(true);

    const updated = await app.request(
      "/api/agent/articles/import",
      { method: "POST", headers: auth, body: JSON.stringify(articlePayload) },
      env,
    );
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as Record<string, unknown>).action).toBe("updated");
    expect(state.articles).toHaveLength(1);
  });

  it("refuses implicit publish and implicit unpublish", async () => {
    const state: FakeState = {
      articles: [],
      categories: [{ id: "cat_tools", slug: "tools", status: "published" }],
      inserts: [],
    };
    const env = fakeEnv(state);
    const implicit = await app.request(
      "/api/agent/articles/import",
      {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ ...articlePayload, status: "published" }),
      },
      env,
    );
    expect(implicit.status).toBe(400);
    expect(((await implicit.json()) as Record<string, unknown>).error).toBe(
      "publish_flag_required",
    );

    const sitePublish = await app.request(
      "/api/agent/publish",
      { method: "POST", headers: auth, body: JSON.stringify({}) },
      env,
    );
    expect(sitePublish.status).toBe(400);
  });

  it("requires confirm for deletes and keeps newsletter read-only", async () => {
    const state: FakeState = { articles: [], categories: [], inserts: [] };
    const env = fakeEnv(state);
    const del = await app.request(
      "/api/agent/articles/art_1",
      { method: "DELETE", headers: auth },
      env,
    );
    expect(del.status).toBe(400);
    const newsletter = await app.request(
      "/api/agent/newsletter",
      { method: "POST", headers: auth, body: JSON.stringify({}) },
      env,
    );
    expect(newsletter.status).toBe(405);
  });

  it("answers MCP initialize, tools/list and tools/call over HTTP", async () => {
    const state: FakeState = { articles: [], categories: [], inserts: [] };
    const env = fakeEnv(state);
    const rpc = (body: unknown) =>
      app.request(
        "/mcp",
        { method: "POST", headers: auth, body: JSON.stringify(body) },
        env,
      );
    const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(init.status).toBe(200);
    const list = (await (
      await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })
    ).json()) as { result: { tools: { name: string }[] } };
    const names = list.result.tools.map((t) => t.name);
    expect(names).toContain("directory_import_article");
    expect(names).toContain("directory_set_article_faqs");
    expect(names).toContain("directory_publish_site");
    const call = (await (
      await rpc({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "directory_stats", arguments: {} },
      })
    ).json()) as { result: { isError: boolean; content: { text: string }[] } };
    expect(call.result.isError).toBe(false);
    expect(JSON.parse(call.result.content[0]?.text ?? "{}").articles).toBe(3);
    const anon = await app.request(
      "/mcp",
      { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      env,
    );
    expect(anon.status).toBe(401);
  });
});

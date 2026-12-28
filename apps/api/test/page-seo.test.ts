import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { STATIC_SITE_PAGES } from "@directory/shared";
import { app } from "../src/index";
import { registerPageSeoRoutes } from "../src/page-seo";
import type { AppBindings, Env } from "../src/env";

function makeEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync(
    new URL("../migrations", import.meta.url),
  ).sort()) {
    sqlite.exec(
      readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"),
    );
  }
  const clean = (args: unknown[]) =>
    args.map((a) =>
      a === undefined ? null : typeof a === "boolean" ? (a ? 1 : 0) : a,
    ) as never[];
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    async first() {
      return sqlite.prepare(sql).get(...clean(args)) ?? null;
    },
    async all() {
      return {
        success: true,
        results: sqlite.prepare(sql).all(...clean(args)),
        meta: { changes: 0 },
      };
    },
    async run() {
      const r = sqlite.prepare(sql).run(...clean(args));
      return { success: true, meta: { changes: Number(r.changes) } };
    },
  });
  const DB = {
    prepare: (sql: string) => statement(sql),
    async batch(stmts: { run(): Promise<unknown> }[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
  const now = "2026-12-26T00:00:00.000Z";
  sqlite
    .prepare(
      `INSERT INTO categories(id,name,slug,description,status,meta_title,noindex,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    )
    .run("cat_1", "اینترنت", "internet", "دسته اینترنت", "published", null, 0, now, now);
  sqlite
    .prepare(
      `INSERT INTO articles(id,title,slug,excerpt,body,author,status,created_at,updated_at,published_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      "art_1",
      "بهترین هاست ایران",
      "best-hosting-iran",
      "راهنمای انتخاب هاست",
      "Body",
      "Arshia",
      "published",
      now,
      now,
      now,
    );
  sqlite
    .prepare(
      `INSERT INTO listings(id,type,name,slug,summary,status,created_at,updated_at,published_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      "tool_a",
      "tool",
      "Notion",
      "notion",
      "A famous notes tool for teams.",
      "published",
      now,
      now,
      now,
    );
  sqlite
    .prepare(
      `INSERT INTO listings(id,type,name,slug,summary,status,created_at,updated_at,published_at)
       VALUES(?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      "tool_b",
      "tool",
      "AppFlowy",
      "appflowy",
      "An open source notes tool.",
      "published",
      now,
      now,
      now,
    );
  sqlite
    .prepare(
      `INSERT INTO tool_alternatives(tool_id,alternative_tool_id,status,created_at,updated_at)
       VALUES(?,?,?,?,?)`,
    )
    .run("tool_a", "tool_b", "published", now, now);
  const env = {
    DB,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    CONTENT_EXPORT_TOKEN: "t".repeat(40),
    ENVIRONMENT: "test",
    BETTER_AUTH_URL: "https://directory-admin.example.workers.dev",
  } as unknown as Env;
  return { env, sqlite };
}

function adminApp() {
  const testApp = new Hono<AppBindings>();
  testApp.use("/api/admin/*", async (c, next) => {
    c.set("adminUser", {
      id: "admin_1",
      email: "admin@example.com",
      name: "Admin",
      role: "admin",
    } as never);
    await next();
  });
  registerPageSeoRoutes(testApp);
  return testApp;
}

describe("page seo panel section", () => {
  it("lists every static page plus dynamic content pages", async () => {
    const { env } = makeEnv();
    const response = await adminApp().request("/api/admin/pages", {}, env);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: {
        path: string;
        type: string;
        defaults: { noindex: boolean; metaTitle: string };
      }[];
      total: number;
    };
    const paths = body.items.map((p) => p.path);
    for (const page of STATIC_SITE_PAGES) {
      expect(paths).toContain(page.path);
    }
    expect(paths).toContain("/categories/internet/");
    expect(paths).toContain("/articles/best-hosting-iran/");
    expect(paths).toContain("/tools/notion/");
    expect(paths).toContain("/tools/appflowy/");
    expect(paths).toContain("/tools/notion/alternatives/");
    const home = body.items.find((p) => p.path === "/");
    expect(home?.defaults.noindex).toBe(false);
    const login = body.items.find((p) => p.path === "/login/");
    expect(login?.defaults.noindex).toBe(true);
    // Tool defaults mirror the public ToolDetail template: the
    // alternative relation belongs in the meta title.
    const appflowy = body.items.find((p) => p.path === "/tools/appflowy/");
    expect(appflowy?.defaults.metaTitle).toBe(
      "AppFlowy چیه؟ جایگزین Notion | دایرکتوری",
    );
    const notion = body.items.find((p) => p.path === "/tools/notion/");
    expect(notion?.defaults.metaTitle).toBe(
      "Notion چیه؟ جایگزین‌هاش رو ببین | دایرکتوری",
    );
  });

  it("saves, updates and clears an override", async () => {
    const { env } = makeEnv();
    const testApp = adminApp();
    const put = (body: unknown) =>
      testApp.request(
        "/api/admin/pages/seo",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        env,
      );
    const saved = await put({
      path: "/about/",
      metaTitle: "درباره عرشیا | دایرکتوری",
      noindex: true,
    });
    expect(saved.status).toBe(200);
    const list = (await (
      await testApp.request("/api/admin/pages", {}, env)
    ).json()) as {
      items: {
        path: string;
        override: { metaTitle: string; noindex: boolean } | null;
      }[];
    };
    const about = list.items.find((p) => p.path === "/about/");
    expect(about?.override?.metaTitle).toBe("درباره عرشیا | دایرکتوری");
    expect(about?.override?.noindex).toBe(true);

    const cleared = await put({ path: "/about/" });
    expect(cleared.status).toBe(200);
    const clearedBody = (await cleared.json()) as { override: unknown };
    expect(clearedBody.override).toBeNull();
  });

  it("rejects unknown paths and invalid canonicals", async () => {
    const { env } = makeEnv();
    const testApp = adminApp();
    const put = (body: unknown) =>
      testApp.request(
        "/api/admin/pages/seo",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        env,
      );
    expect((await put({ path: "/nope/", metaTitle: "x" })).status).toBe(404);
    expect(
      (await put({ path: "/about/", canonicalUrl: "http://example.com/" }))
        .status,
    ).toBe(400);
    expect(
      (await put({ path: "/about/", canonicalUrl: "javascript:alert(1)" }))
        .status,
    ).toBe(400);
  });

  it("exports overrides in the public snapshot", async () => {
    const { env, sqlite } = makeEnv();
    sqlite
      .prepare(
        `INSERT INTO page_seo_overrides(path, meta_title, noindex, updated_at)
         VALUES(?,?,?,?)`,
      )
      .run("/about/", "عنوان سفارشی", 1, "2026-12-26T00:00:00.000Z");
    const response = await app.request(
      "/internal/export/public",
      { headers: { authorization: "Bearer tttttttttttttttttttttttttttttttttttttttt" } },
      env,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      pageSeoOverrides: { path: string; metaTitle: string; noindex: boolean }[];
    };
    expect(body.pageSeoOverrides).toHaveLength(1);
    expect(body.pageSeoOverrides[0]?.path).toBe("/about/");
    expect(body.pageSeoOverrides[0]?.noindex).toBe(true);
  });
});

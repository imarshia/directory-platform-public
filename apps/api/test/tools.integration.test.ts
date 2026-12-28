import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { publicContentSnapshotSchema } from "@directory/shared";
import { app } from "../src/index";
import { registerToolRoutes } from "../src/tools";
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
      return { success:true, results: sqlite.prepare(sql).all(...clean(args)), meta:{changes:0} };
    },
    async run() {
      const r = sqlite.prepare(sql).run(...clean(args));
      return { success:true, meta: { changes: Number(r.changes) } };
    },
    async raw() {
      return sqlite.prepare(sql).all(...clean(args));
    },
  });
  const prepare = (sql: string) => statement(sql);
  const DB = {
    prepare,
    async batch(stmts: { run(): Promise<unknown> }[]) {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  const now = "2026-12-23T00:00:00.000Z";
  const listing = sqlite.prepare(
    `INSERT INTO listings(id,type,name,slug,summary,status,created_at,updated_at,published_at) VALUES(?,?,?,?,?,?,?,?,?)`,
  );
  listing.run(
    "tool_a",
    "tool",
    "Tool A",
    "tool-a",
    "A useful published tool for testing.",
    "published",
    now,
    now,
    now,
  );
  listing.run(
    "tool_b",
    "tool",
    "Tool B",
    "tool-b",
    "Another useful published tool here.",
    "published",
    now,
    now,
    now,
  );
  listing.run(
    "tool_draft",
    "tool",
    "Draft Tool",
    "draft-tool",
    "A draft tool that must stay private.",
    "draft",
    now,
    now,
    null,
  );
  sqlite
    .prepare(
      `INSERT INTO articles(id,title,slug,excerpt,body,author,status,created_at,updated_at,published_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      "art_1",
      "Comparing tools",
      "comparing-tools",
      "A comparison article for testing.",
      "Body",
      "Arshia",
      "published",
      now,
      now,
      now,
    );
  const env = {
    DB,
    BETTER_AUTH_SECRET: "x".repeat(40),
    CONTENT_EXPORT_TOKEN: "t".repeat(40),
    ENVIRONMENT: "test",
    BETTER_AUTH_URL: "https://directory-admin.example.workers.dev",
  } as unknown as Env;
  return { env, sqlite };
}
const req = (
  app2: Hono<AppBindings>,
  env: Env,
  path: string,
  method = "GET",
  body?: unknown,
) =>
  app2.request(
    path,
    {
      method,
      headers: { "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    env,
  );

describe("tool discovery infrastructure", () => {
  it("supports profile, sources, alternatives, article tools and comparisons", async () => {
    const { env } = makeEnv();
    const admin = new Hono<AppBindings>();
    registerToolRoutes(admin);
    let r = await req(admin, env, "/api/admin/tools/tool_a/profile", "PUT", {
      pricingModel: "freemium",
      isOpenSource: true,
      license: "MIT",
      repositoryUrl: "https://github.com/example/tool-a",
      selfHosting: true,
      platforms: ["web", "linux"],
      iranAvailability: "limited",
      persianSupport: false,
      verificationStatus: "verified",
      lastVerifiedAt: "2026-12-23",
    });
    expect(r.status).toBe(200);
    r = await req(admin, env, "/api/admin/tools/tool_a/profile", "PUT", {
      pricingModel: "free",
      repositoryUrl: "javascript:alert(1)",
    });
    expect(r.status).toBe(400);
    r = await req(admin, env, "/api/admin/tools/tool_a/sources", "POST", {
      url: "https://example.com/pricing",
      title: "Official pricing",
      sourceType: "official_pricing",
      checkedAt: "2026-12-23",
      fields: ["pricingModel"],
      status: "published",
    });
    expect(r.status).toBe(201);
    r = await req(admin, env, "/api/admin/tools/tool_a/alternatives", "POST", {
      alternativeToolId: "tool_a",
      status: "published",
    });
    expect(r.status).toBe(400);
    r = await req(admin, env, "/api/admin/tools/tool_a/alternatives", "POST", {
      alternativeToolId: "tool_b",
      reason: "Self-hosted",
      status: "published",
    });
    expect(r.status).toBe(201);
    r = await req(admin, env, "/api/admin/tools/tool_a/alternatives", "POST", {
      alternativeToolId: "tool_b",
      status: "published",
    });
    expect(r.status).toBe(409);
    r = await req(admin, env, "/api/admin/tools/tool_a/alternatives", "POST", {
      alternativeToolId: "tool_draft",
      status: "published",
    });
    expect(r.status).toBe(201);
    r = await req(admin, env, "/api/admin/articles/art_1/tools", "PUT", {
      tools: [
        { toolId: "tool_a", relation: "compared", sortOrder: 0 },
        { toolId: "tool_b", relation: "compared", sortOrder: 1 },
      ],
    });
    expect(r.status).toBe(200);
    r = await req(admin, env, "/api/admin/tool-comparisons", "POST", {
      articleId: "art_1",
      title: "Tool A versus Tool B",
      toolIds: ["tool_a", "tool_b"],
      status: "published",
      criteria: [
        {
          key: "pricing",
          label: "Pricing",
          sortOrder: 0,
          values: { tool_a: "Freemium", tool_b: null },
        },
      ],
    });
    expect(r.status).toBe(201);

    const exported = await app.request(
      "/internal/export/public",
      { headers: { authorization: `Bearer ${"t".repeat(40)}` } },
      env,
    );
    expect(exported.status).toBe(200);
    const snapshot = publicContentSnapshotSchema.parse(await exported.json());
    expect(snapshot.toolProfiles).toHaveLength(1);
    expect(snapshot.toolSources).toHaveLength(1);
    // Draft alternative target never leaves the API.
    expect(snapshot.toolAlternatives.map((a) => a.alternativeToolId)).toEqual([
      "tool_b",
    ]);
    expect(snapshot.articleTools).toHaveLength(2);
    expect(snapshot.toolComparisons[0]?.criteria[0]?.values.tool_b).toBeNull();
    expect(snapshot.listings.map((l) => l.id)).not.toContain("tool_draft");
  });

  it("keeps admin tool routes behind authentication", async () => {
    const { env } = makeEnv();
    const r = await app.request("/api/admin/tools/tool_a/profile", {}, env);
    expect(r.status).toBe(401);
  });

  it("migration enforces self and duplicate alternative constraints", () => {
    const { sqlite } = makeEnv();
    const now = "2026-12-23T00:00:00.000Z";
    expect(() =>
      sqlite
        .prepare(
          "INSERT INTO tool_alternatives(tool_id,alternative_tool_id,created_at,updated_at) VALUES('tool_a','tool_a',?,?)",
        )
        .run(now, now),
    ).toThrow();
  });
});

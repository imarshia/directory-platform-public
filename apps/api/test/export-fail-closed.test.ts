import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import type { Env } from "../src/env";

// Regression: the publish export must fail closed. A database error in any
// export query must fail the export (stopping publish) instead of silently
// publishing stripped sections. Only an exact missing-table error for the
// expected pre-migration table is tolerated as an empty result.

const articleRow = {
  id: "art_1",
  title: "Article",
  slug: "article",
  excerpt: "Excerpt",
  body: "Body",
  body_format: "markdown",
  cover_media_id: null,
  category_id: null,
  author: "Arshia",
  status: "published",
  meta_title: null,
  meta_description: null,
  canonical_url: null,
  noindex: 0,
  source_type: "original",
  source_url: null,
  created_at: "2026-12-28T00:00:00.000Z",
  updated_at: "2026-12-28T00:00:00.000Z",
  published_at: "2026-12-28T00:00:00.000Z",
};

// SQL substring that identifies each previously error-swallowing query.
const CASES: { name: string; sql: string; table: string }[] = [
  { name: "tool_profiles", sql: "FROM tool_profiles", table: "tool_profiles" },
  { name: "tool_sources", sql: "FROM tool_sources", table: "tool_sources" },
  {
    name: "tool_alternatives",
    sql: "FROM tool_alternatives",
    table: "tool_alternatives",
  },
  { name: "article_tools", sql: "FROM article_tools", table: "article_tools" },
  {
    name: "tool_comparisons",
    sql: "FROM tool_comparisons",
    table: "tool_comparisons",
  },
  {
    name: "search_synonyms",
    sql: "FROM search_synonyms",
    table: "search_synonyms",
  },
  {
    name: "page_seo_overrides",
    sql: "FROM page_seo_overrides",
    table: "page_seo_overrides",
  },
  {
    name: "article_categories",
    sql: "FROM article_categories",
    table: "article_categories",
  },
  { name: "article_faqs", sql: "FROM article_faqs", table: "article_faqs" },
];

function makeEnv(failSql: string | null, error: Error | null): Env {
  const db = {
    prepare: (sql: string) => {
      const stmt = {
        bind: () => stmt,
        first: async () => ({ count: 1 }),
        run: async () => ({ meta: { changes: 1 } }),
        all: async () => {
          if (failSql && sql.includes(failSql)) throw error;
          if (sql.includes("FROM articles WHERE status = 'published'"))
            return { results: [articleRow] };
          return { results: [] };
        },
      };
      return stmt;
    },
  };
  return {
    DB: db,
    BETTER_AUTH_SECRET: "test-secret-that-is-long-enough-for-tests",
    CONTENT_EXPORT_TOKEN: "export-token-for-tests-0123456789abcdef",
    SETUP_TOKEN: "setup-token-for-tests-0123456789abcdef",
  } as unknown as Env;
}

async function exportStatus(env: Env): Promise<number> {
  const response = await app.request(
    "/internal/export/public",
    {
      headers: {
        authorization: "Bearer export-token-for-tests-0123456789abcdef",
      },
    },
    env,
  );
  return response.status;
}

describe("export fail-closed", () => {
  it("exports successfully when every query works", async () => {
    expect(await exportStatus(makeEnv(null, null))).toBe(200);
  });

  for (const { name, sql, table } of CASES) {
    it(`fails the export on an unexpected ${name} error`, async () => {
      const status = await exportStatus(
        makeEnv(sql, new Error("database is locked")),
      );
      expect(status).toBe(500);
    });

    it(`tolerates exact missing ${table} table (pre-migration)`, async () => {
      const status = await exportStatus(
        makeEnv(sql, new Error(`no such table: ${table}`)),
      );
      expect(status).toBe(200);
    });

    it(`fails the export when a different table is missing in ${name} query`, async () => {
      const status = await exportStatus(
        makeEnv(sql, new Error("no such table: some_other_table")),
      );
      expect(status).toBe(500);
    });
  }

  it("still tolerates missing article_comments and tool_qa tables", async () => {
    expect(
      await exportStatus(
        makeEnv(
          "article_comments",
          new Error("no such table: article_comments"),
        ),
      ),
    ).toBe(200);
    expect(
      await exportStatus(
        makeEnv("tool_qa", new Error("no such table: tool_qa")),
      ),
    ).toBe(200);
  });

  it("fails on unexpected article_comments and tool_qa errors", async () => {
    expect(
      await exportStatus(
        makeEnv("article_comments", new Error("database is locked")),
      ),
    ).toBe(500);
    expect(
      await exportStatus(makeEnv("tool_qa", new Error("database is locked"))),
    ).toBe(500);
  });
});

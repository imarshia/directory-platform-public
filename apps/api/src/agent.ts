import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import agentTools from "@directory/shared/agent-tools.json";
import type { AppBindings, Env } from "./env";
import {
  clientIp,
  consumeRateLimit,
  hasValidBearer,
  securityEvent,
} from "./security";

/**
 * Agent API: token-authenticated, server-to-server access to everything the
 * admin panel can do, for AI agents (Muse, ChatGPT Actions, Claude, MCP
 * clients). It deliberately reuses the existing /api/admin/* handlers by
 * internal dispatch, so validation, sanitization and storage logic exist
 * exactly once. The agent layer only adds:
 *  - bearer auth with a dedicated AGENT_API_TOKEN secret (fail closed),
 *  - idempotent slug upserts (articles + FAQ, categories, tools/listings),
 *  - publish safety: new content is draft, publishing needs publish:true,
 *    unpublishing live content needs unpublish:true, deletes need confirm,
 *  - read-only newsletter/users, expanded stats,
 *  - a remote MCP (Streamable HTTP, stateless JSON-RPC) endpoint at /mcp,
 *  - an OpenAPI 3.1 spec at /api/agent/openapi.json for ChatGPT Actions
 *    and Claude connectors.
 * See AGENT_DOCS.md at the repository root.
 */

type Ctx = Context<AppBindings>;
type Json = Record<string, unknown>;

const err = (c: Ctx, status: number, error: string, message: string) =>
  c.json({ error, message }, status as 400);

async function readBody(c: Ctx): Promise<Json | null> {
  const body = await c.req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body)
    ? (body as Json)
    : null;
}

function agentToken(env: Env): string | null {
  const token = env.AGENT_API_TOKEN;
  return token && token.length >= 32 ? token : null;
}

/** Dispatch to an existing admin handler inside this same Worker. */
async function dispatchAdmin(
  app: Hono<AppBindings>,
  c: Ctx,
  method: string,
  adminPath: string,
  body?: unknown,
  raw?: { body: BodyInit; contentType: string },
): Promise<Response> {
  const token = agentToken(c.env) as string;
  const url = new URL(adminPath, "https://agent.internal");
  const init: RequestInit = {
    method,
    headers: {
      "x-agent-dispatch": token,
      ...(raw
        ? { "content-type": raw.contentType }
        : body !== undefined
          ? { "content-type": "application/json" }
          : {}),
    },
    ...(raw
      ? { body: raw.body }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  };
  return app.request(url.toString(), init, c.env);
}

async function dispatchJson(
  app: Hono<AppBindings>,
  c: Ctx,
  method: string,
  adminPath: string,
  body?: unknown,
): Promise<{ status: number; data: Json }> {
  const response = await dispatchAdmin(app, c, method, adminPath, body);
  const data = (await response.json().catch(() => ({}))) as Json;
  return { status: response.status, data };
}

interface Flags {
  publish: boolean;
  unpublish: boolean;
  confirm: boolean;
  rest: Json;
}

function splitFlags(body: Json): Flags {
  const { publish, unpublish, confirm, ...rest } = body;
  return {
    publish: publish === true,
    unpublish: unpublish === true,
    confirm: confirm === true,
    rest,
  };
}

/**
 * Resolve the status an upsert may write. Returns an error string when the
 * requested transition needs an explicit flag that was not given.
 */
function resolveStatus(
  requested: unknown,
  existingStatus: string | null,
  flags: Flags,
): { status: string } | { error: string } {
  if (flags.publish && flags.unpublish)
    return { error: "publish and unpublish cannot both be true." };
  if (flags.publish) return { status: "published" };
  if (flags.unpublish) return { status: "draft" };
  if (requested === "published")
    return {
      error:
        "Refusing to publish implicitly. Send publish:true to publish, or omit status to keep draft/current status.",
    };
  if (
    existingStatus === "published" &&
    (requested === "draft" || requested === "archived")
  )
    return {
      error:
        "Refusing to unpublish implicitly. Send unpublish:true to take live content down.",
    };
  if (typeof requested === "string" && requested) return { status: requested };
  // No explicit status: preserve live state on update, draft on create.
  return { status: existingStatus ?? "draft" };
}

async function findBySlug(
  env: Env,
  table: "articles" | "categories" | "listings",
  slug: string,
  type?: string,
): Promise<{ id: string; status: string } | null> {
  const row = type
    ? await env.DB.prepare(
        `SELECT id, status FROM ${table} WHERE slug = ? AND type = ?`,
      )
        .bind(slug, type)
        .first<{ id: string; status: string }>()
    : await env.DB.prepare(`SELECT id, status FROM ${table} WHERE slug = ?`)
        .bind(slug)
        .first<{ id: string; status: string }>();
  return row ?? null;
}

async function resolveCategorySlugs(
  env: Env,
  slugs: string[],
): Promise<string[] | null> {
  if (!slugs.length) return [];
  const marks = slugs.map(() => "?").join(", ");
  const { results } = await env.DB.prepare(
    `SELECT id, slug FROM categories WHERE slug IN (${marks})`,
  )
    .bind(...slugs)
    .all<{ id: string; slug: string }>();
  if (results.length !== new Set(slugs).size) return null;
  const bySlug = new Map(results.map((r) => [r.slug, r.id]));
  return slugs.map((s) => bySlug.get(s) as string);
}

/** Fetch a full article (with FAQs) through the admin list handler. */
async function fetchArticle(
  app: Hono<AppBindings>,
  c: Ctx,
  slug: string,
): Promise<Json | null> {
  const { status, data } = await dispatchJson(app, c, "GET", "/api/admin/articles");
  if (status !== 200) return null;
  const items = (data.items ?? []) as Json[];
  return items.find((a) => a.slug === slug) ?? null;
}

function articleInputFrom(article: Json, overrides: Json): Json {
  const {
    id: _id,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    publishedAt: _publishedAt,
    ...rest
  } = article;
  return { ...rest, ...overrides };
}

export function registerAgentRoutes(app: Hono<AppBindings>) {
  // OpenAPI spec is public: it contains no data and no secrets, and
  // ChatGPT Actions / Claude need to fetch it before auth is configured.
  app.get("/api/agent/openapi.json", (c) =>
    c.json(buildOpenApiSpec(new URL(c.req.url).origin)),
  );

  app.use("/api/agent/*", async (c, next) => {
    const token = agentToken(c.env);
    if (!token) {
      return err(
        c,
        503,
        "agent_api_not_configured",
        "Agent API is not configured. Set the AGENT_API_TOKEN Worker secret (min 32 chars).",
      );
    }
    if (!(await hasValidBearer(c.req.raw, token))) {
      const withinLimit = await consumeRateLimit(
        c.env.DB,
        "agent-auth-failure",
        clientIp(c.req.raw),
        20,
        15 * 60,
      );
      securityEvent("agent_auth_rejected", {
        path: new URL(c.req.url).pathname,
      });
      if (withinLimit === "unavailable")
        return err(c, 503, "service_unavailable", "Service temporarily unavailable. Try later.");
      if (withinLimit === "limited")
        return err(c, 429, "rate_limited", "Too many attempts. Try later.");
      return err(c, 401, "unauthorized", "Valid agent bearer token required.");
    }
    await next();
    if (c.req.method !== "GET") {
      securityEvent("agent_mutation", {
        path: new URL(c.req.url).pathname,
        method: c.req.method,
        status: c.res.status,
      });
    }
  });

  app.get("/api/agent/stats", async (c) => {
    const count = async (sql: string): Promise<number> => {
      const row = await c.env.DB.prepare(sql)
        .first<{ n: number }>()
        .catch(() => null);
      return Number(row?.n ?? 0);
    };
    const [
      articles,
      publishedArticles,
      listings,
      tools,
      publishedTools,
      categories,
      cities,
      media,
      pendingReviews,
      pendingComments,
      pendingToolQa,
      newsletterSubscribers,
    ] = await Promise.all([
      count("SELECT COUNT(*) AS n FROM articles"),
      count("SELECT COUNT(*) AS n FROM articles WHERE status='published'"),
      count("SELECT COUNT(*) AS n FROM listings"),
      count("SELECT COUNT(*) AS n FROM listings WHERE type='tool'"),
      count(
        "SELECT COUNT(*) AS n FROM listings WHERE type='tool' AND status='published'",
      ),
      count("SELECT COUNT(*) AS n FROM categories"),
      count("SELECT COUNT(*) AS n FROM cities"),
      count("SELECT COUNT(*) AS n FROM media"),
      count("SELECT COUNT(*) AS n FROM reviews WHERE status='pending'"),
      count(
        "SELECT COUNT(*) AS n FROM article_comments WHERE status='pending'",
      ),
      count("SELECT COUNT(*) AS n FROM tool_qa WHERE status='pending'"),
      count(
        "SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE status='subscribed'",
      ),
    ]);
    const last = await c.env.DB.prepare(
      "SELECT id, status, requested_at, finished_at FROM publish_runs ORDER BY requested_at DESC LIMIT 1",
    )
      .first<Record<string, unknown>>()
      .catch(() => null);
    return c.json({
      articles,
      publishedArticles,
      draftArticles: articles - publishedArticles,
      listings,
      tools,
      publishedTools,
      categories,
      cities,
      media,
      pendingReviews,
      pendingArticleComments: pendingComments,
      pendingToolQa,
      newsletterSubscribers,
      lastPublish: last
        ? {
            id: String(last.id),
            status: String(last.status),
            requestedAt: String(last.requested_at),
            finishedAt: last.finished_at ? String(last.finished_at) : null,
          }
        : null,
    });
  });

  // Settings read: page SEO overrides, redirects, search synonyms and
  // which integrations are configured (booleans only, never secret values).
  app.get("/api/agent/settings", async (c) => {
    const [pages, redirects, synonyms, overview] = await Promise.all([
      dispatchJson(app, c, "GET", "/api/admin/pages"),
      dispatchJson(app, c, "GET", "/api/admin/redirects"),
      dispatchJson(app, c, "GET", "/api/admin/search-synonyms"),
      dispatchJson(app, c, "GET", "/api/admin/overview"),
    ]);
    return c.json({
      environment: c.env.ENVIRONMENT ?? null,
      publicSiteUrl: c.env.PUBLIC_SITE_URL ?? null,
      adminUrl: c.env.BETTER_AUTH_URL ?? null,
      configured: {
        agentApi: Boolean(agentToken(c.env)),
        contentExport: Boolean(c.env.CONTENT_EXPORT_TOKEN),
        googleDriveMedia: Boolean(c.env.GOOGLE_DRIVE_REFRESH_TOKEN),
        googleSignIn: Boolean(c.env.GOOGLE_CLIENT_ID),
        githubPublish: Boolean(c.env.GITHUB_ACTIONS_TOKEN),
      },
      overview: overview.data,
      pages: pages.data,
      redirects: redirects.data,
      searchSynonyms: synonyms.data,
    });
  });

  // Backup/export read: summary counts, last publish, and the full public
  // content snapshot (same payload CI exports). Weekly D1 backup artifacts
  // live in GitHub Actions; this API cannot download them, it reports the
  // export path instead of pretending otherwise.
  app.get("/api/agent/export/summary", async (c) => {
    const stats = await app.request(
      "https://agent.internal/api/agent/stats",
      { headers: { authorization: `Bearer ${agentToken(c.env)}` } },
      c.env,
    );
    return c.json({
      exportEndpoint: "/api/agent/export/public",
      backupArtifacts: "GitHub Actions weekly directory-backup-* artifact (see docs/SECURITY.md)",
      stats: await stats.json().catch(() => null),
    });
  });

  app.get("/api/agent/export/public", async (c) => {
    if (!c.env.CONTENT_EXPORT_TOKEN)
      return err(c, 503, "export_not_configured", "CONTENT_EXPORT_TOKEN is not set.");
    const query = new URL(c.req.url).search;
    return app.request(
      `https://agent.internal/internal/export/public${query}`,
      { headers: { authorization: `Bearer ${c.env.CONTENT_EXPORT_TOKEN}` } },
      c.env,
    );
  });

  // --- Idempotent imports -------------------------------------------------

  app.post(
    "/api/agent/articles/import",
    bodyLimit({ maxSize: 512 * 1024 }),
    async (c) => {
      const body = await readBody(c);
      if (!body || typeof body.slug !== "string")
        return err(c, 400, "invalid_input", "JSON body with slug is required.");
      const flags = splitFlags(body);
      const { categorySlugs, ...rest } = flags.rest;
      let categoryIds = Array.isArray(rest.categoryIds)
        ? (rest.categoryIds as string[])
        : [];
      if (Array.isArray(categorySlugs) && categorySlugs.length) {
        const resolved = await resolveCategorySlugs(
          c.env,
          categorySlugs as string[],
        );
        if (!resolved)
          return err(
            c,
            400,
            "invalid_input",
            "One of categorySlugs does not exist. Create it first via POST /api/agent/categories/import.",
          );
        categoryIds = [...new Set([...categoryIds, ...resolved])];
      }
      const existing = await findBySlug(c.env, "articles", body.slug);
      const resolved = resolveStatus(rest.status, existing?.status ?? null, flags);
      if ("error" in resolved)
        return err(c, 400, "publish_flag_required", resolved.error);
      const payload: Json = {
        faqs: [],
        ...rest,
        categoryIds,
        status: resolved.status,
      };
      delete payload.categoryId;
      const result = existing
        ? await dispatchJson(
            app,
            c,
            "PUT",
            `/api/admin/articles/${existing.id}`,
            payload,
          )
        : await dispatchJson(app, c, "POST", "/api/admin/articles", payload);
      if (result.status >= 400) return c.json(result.data, result.status as 400);
      const article = await fetchArticle(app, c, body.slug);
      return c.json(
        {
          ok: true,
          action: existing ? "updated" : "created",
          id: existing?.id ?? result.data.id,
          slug: body.slug,
          status: resolved.status,
          faqCount: Array.isArray(payload.faqs) ? payload.faqs.length : 0,
          article,
        },
        existing ? 200 : 201,
      );
    },
  );

  app.get("/api/agent/articles/by-slug/:slug", async (c) => {
    const article = await fetchArticle(app, c, c.req.param("slug"));
    if (!article) return err(c, 404, "not_found", "Article not found.");
    return c.json({ item: article });
  });

  // FAQ-only replace: the two-second path. Body and status are preserved.
  app.put(
    "/api/agent/articles/by-slug/:slug/faqs",
    bodyLimit({ maxSize: 256 * 1024 }),
    async (c) => {
      const body = await readBody(c);
      if (!body || !Array.isArray(body.faqs))
        return err(c, 400, "invalid_input", "Body must be { faqs: [{question, answer}] }.");
      const slug = c.req.param("slug");
      const article = await fetchArticle(app, c, slug);
      if (!article) return err(c, 404, "not_found", "Article not found.");
      const faqs = (body.faqs as Json[]).map((f, i) => ({
        question: f.question,
        answer: f.answer,
        sortOrder: i,
      }));
      const result = await dispatchJson(
        app,
        c,
        "PUT",
        `/api/admin/articles/${String(article.id)}`,
        articleInputFrom(article, { faqs }),
      );
      if (result.status >= 400) return c.json(result.data, result.status as 400);
      return c.json({ ok: true, slug, faqCount: faqs.length, status: article.status });
    },
  );

  for (const action of ["publish", "unpublish"] as const) {
    app.post(`/api/agent/articles/by-slug/:slug/${action}`, async (c) => {
      const body = (await readBody(c)) ?? {};
      if (body[action] !== true)
        return err(
          c,
          400,
          "publish_flag_required",
          `Send { "${action}": true } to ${action} explicitly.`,
        );
      const slug = c.req.param("slug");
      const article = await fetchArticle(app, c, slug);
      if (!article) return err(c, 404, "not_found", "Article not found.");
      const status = action === "publish" ? "published" : "draft";
      const result = await dispatchJson(
        app,
        c,
        "PUT",
        `/api/admin/articles/${String(article.id)}`,
        articleInputFrom(article, { status }),
      );
      if (result.status >= 400) return c.json(result.data, result.status as 400);
      return c.json({ ok: true, slug, status });
    });
  }

  app.post(
    "/api/agent/categories/import",
    bodyLimit({ maxSize: 64 * 1024 }),
    async (c) => {
      const body = await readBody(c);
      if (!body || typeof body.slug !== "string")
        return err(c, 400, "invalid_input", "JSON body with slug is required.");
      const flags = splitFlags(body);
      const existing = await findBySlug(c.env, "categories", body.slug);
      const resolved = resolveStatus(flags.rest.status, existing?.status ?? null, flags);
      if ("error" in resolved)
        return err(c, 400, "publish_flag_required", resolved.error);
      const payload = { ...flags.rest, status: resolved.status };
      const result = existing
        ? await dispatchJson(app, c, "PUT", `/api/admin/categories/${existing.id}`, payload)
        : await dispatchJson(app, c, "POST", "/api/admin/categories", payload);
      if (result.status >= 400) return c.json(result.data, result.status as 400);
      return c.json(
        {
          ok: true,
          action: existing ? "updated" : "created",
          id: existing?.id ?? result.data.id,
          slug: body.slug,
          status: resolved.status,
        },
        existing ? 200 : 201,
      );
    },
  );

  const importListing = async (c: Ctx, forcedType?: string) => {
    const body = await readBody(c);
    if (!body || typeof body.slug !== "string")
      return err(c, 400, "invalid_input", "JSON body with slug is required.");
    const type = forcedType ?? (typeof body.type === "string" ? body.type : null);
    if (!type || !["business", "place", "tool"].includes(type))
      return err(c, 400, "invalid_input", "type must be business, place or tool.");
    const flags = splitFlags(body);
    const { profile, ...rest } = flags.rest;
    const existing = await findBySlug(c.env, "listings", body.slug, type);
    const resolved = resolveStatus(rest.status, existing?.status ?? null, flags);
    if ("error" in resolved)
      return err(c, 400, "publish_flag_required", resolved.error);
    const payload: Json = { ...rest, type, status: resolved.status };
    const result = existing
      ? await dispatchJson(app, c, "PUT", `/api/admin/listings/${existing.id}`, payload)
      : await dispatchJson(app, c, "POST", "/api/admin/listings", payload);
    if (result.status >= 400) return c.json(result.data, result.status as 400);
    const item = (result.data.item ?? null) as Json | null;
    const id = existing?.id ?? (item?.id as string | undefined);
    let profileResult: unknown = undefined;
    if (profile && typeof profile === "object" && id) {
      const p = await dispatchJson(
        app,
        c,
        "PUT",
        `/api/admin/tools/${id}/profile`,
        profile as Json,
      );
      profileResult =
        p.status >= 400 ? { error: p.data } : { ok: true };
      if (p.status >= 400)
        return c.json(
          {
            ok: false,
            action: existing ? "updated" : "created",
            id,
            slug: body.slug,
            status: resolved.status,
            profile: profileResult,
          },
          207,
        );
    }
    return c.json(
      {
        ok: true,
        action: existing ? "updated" : "created",
        id,
        slug: body.slug,
        type,
        status: resolved.status,
        ...(profileResult !== undefined ? { profile: profileResult } : {}),
        item,
      },
      existing ? 200 : 201,
    );
  };

  app.post("/api/agent/tools/import", bodyLimit({ maxSize: 256 * 1024 }), (c) =>
    importListing(c, "tool"),
  );
  app.post("/api/agent/listings/import", bodyLimit({ maxSize: 256 * 1024 }), (c) =>
    importListing(c),
  );

  // Site publish: explicit flag only.
  app.post("/api/agent/publish", async (c) => {
    const body = (await readBody(c)) ?? {};
    if (body.publish !== true)
      return err(
        c,
        400,
        "publish_flag_required",
        'Send { "publish": true } to trigger a site publish explicitly.',
      );
    const result = await dispatchJson(app, c, "POST", "/api/admin/publish", {});
    return c.json(result.data, result.status as 202);
  });

  // Generic request escape hatch (also used by the MCP directory_request tool).
  app.post("/api/agent/request", bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
    const body = await readBody(c);
    if (
      !body ||
      typeof body.method !== "string" ||
      typeof body.path !== "string" ||
      !body.path.startsWith("/api/agent/")
    )
      return err(c, 400, "invalid_input", "Body must be { method, path: '/api/agent/...', body?, confirm? }.");
    const inner: Json = {
      ...((body.body as Json | undefined) ?? {}),
      ...(body.confirm === true ? { confirm: true } : {}),
    };
    const response = await app.request(
      new URL(body.path, "https://agent.internal").toString(),
      {
        method: body.method,
        headers: {
          authorization: `Bearer ${agentToken(c.env)}`,
          "content-type": "application/json",
        },
        ...(body.method === "GET" ? {} : { body: JSON.stringify(inner) }),
      },
      c.env,
    );
    return response;
  });

  // --- Generic passthrough to admin handlers ------------------------------
  // Everything else the panel can do: listings, tools profile/sources/
  // alternatives, media, moderation queues, newsletter (read), users
  // (read), cities, redirects, search synonyms, page SEO, comparisons.
  app.all("/api/agent/*", async (c) => {
    const path = new URL(c.req.url).pathname;
    const rest = path.replace(/^\/api\/agent/, "");
    const method = c.req.method;

    const readOnly = ["/newsletter", "/users"];
    if (readOnly.includes(rest) && method !== "GET")
      return err(c, 405, "method_not_allowed", `${rest} is read-only via the agent API.`);

    const allowed =
      /^\/(articles|listings|categories|cities|media|reviews|article-comments|tool-qa|newsletter|users|overview|redirects|search-synonyms|pages|tool-comparisons)(\/.*)?$/.test(
        rest,
      ) ||
      /^\/tools\/[^/]+\/(profile|sources|alternatives)(\/.*)?$/.test(rest) ||
      /^\/articles\/[^/]+\/tools$/.test(rest) ||
      rest === "/publish/history";
    if (!allowed)
      return err(c, 404, "not_found", "Unknown agent endpoint. See AGENT_DOCS.md.");

    const query = new URL(c.req.url).search;
    const adminPath = `/api/admin${rest}${query}`;

    if (method === "GET" || method === "HEAD") {
      return dispatchAdmin(app, c, method, adminPath);
    }

    // Media upload: multipart passthrough, same validation as the panel.
    if (rest === "/media" && method === "POST") {
      const contentType = c.req.header("content-type") ?? "";
      if (!contentType.startsWith("multipart/form-data"))
        return err(c, 415, "unsupported_media_type", "Media upload must be multipart/form-data with a file field.");
      const bytes = await c.req.arrayBuffer();
      return dispatchAdmin(app, c, method, adminPath, undefined, {
        body: bytes,
        contentType,
      });
    }

    if (method === "DELETE") {
      const confirmed =
        c.req.query("confirm") === "true" ||
        c.req.header("x-confirm-delete") === "true";
      if (!confirmed)
        return err(
          c,
          400,
          "confirm_required",
          "Deletes need ?confirm=true (or x-confirm-delete: true header).",
        );
      return dispatchAdmin(app, c, method, adminPath);
    }

    const body = (await readBody(c)) ?? {};
    const flags = splitFlags(body);
    if (flags.rest.status === "published" && !flags.publish)
      return err(
        c,
        400,
        "publish_flag_required",
        "Refusing to publish implicitly. Add publish:true, or keep status draft.",
      );
    const payload: Json = { ...flags.rest };
    if (flags.publish && "status" in payload) payload.status = "published";
    if (flags.unpublish && "status" in payload) payload.status = "draft";
    // Creates default to draft when the resource has a status field and
    // the caller did not choose one (admin schemas also default draft).
    return dispatchAdmin(app, c, method, adminPath, payload);
  });
}

// --- Remote MCP (Streamable HTTP, stateless) -------------------------------

interface AgentTool {
  name: string;
  description: string;
  method: string;
  path: string;
  inputSchema: Json;
}

const TOOLS = (agentTools as { tools: AgentTool[] }).tools;

export function toolRequest(
  tool: AgentTool,
  args: Json,
): { method: string; path: string; body?: Json } {
  const remaining: Json = { ...args };
  const path = tool.path.replace(/\{(\w+)\}/g, (_m, key: string) => {
    const value = remaining[key];
    delete remaining[key];
    return encodeURIComponent(String(value ?? ""));
  });
  if (tool.method === "GET") {
    const query = new URLSearchParams(
      Object.entries(remaining)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return { method: "GET", path: query ? `${path}?${query}` : path };
  }
  return { method: tool.method, path, body: remaining };
}

export function registerMcpRoutes(app: Hono<AppBindings>) {
  app.get("/mcp", (c) =>
    c.json(
      {
        error: "method_not_allowed",
        message:
          "Stateless MCP endpoint: POST JSON-RPC (initialize, tools/list, tools/call) with Authorization: Bearer <AGENT_API_TOKEN>.",
      },
      405,
    ),
  );

  app.post("/mcp", bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
    const token = agentToken(c.env);
    if (!token)
      return err(c, 503, "agent_api_not_configured", "Set the AGENT_API_TOKEN Worker secret.");
    if (!(await hasValidBearer(c.req.raw, token))) {
      securityEvent("mcp_auth_rejected", {});
      return err(c, 401, "unauthorized", "Valid agent bearer token required.");
    }
    const rpc = (await c.req.json().catch(() => null)) as Json | null;
    if (!rpc || rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string")
      return c.json(
        { jsonrpc: "2.0", id: rpc?.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC request" } },
        400,
      );
    const id = rpc.id ?? null;
    const reply = (result: unknown) => c.json({ jsonrpc: "2.0", id, result });
    const rpcError = (code: number, message: string) =>
      c.json({ jsonrpc: "2.0", id, error: { code, message } });

    switch (rpc.method) {
      case "initialize":
        return reply({
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: "directory-agent", version: "1.0.0" },
          instructions:
            "Directory platform agent tools. New content is draft; publishing always needs an explicit publish:true. FAQ-only fix: directory_set_article_faqs.",
        });
      case "ping":
        return reply({});
      case "tools/list":
        return reply({
          tools: TOOLS.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        });
      case "tools/call": {
        const params = (rpc.params ?? {}) as Json;
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) return rpcError(-32602, `Unknown tool: ${String(params.name)}`);
        const args = (params.arguments ?? {}) as Json;
        const request = toolRequest(tool, args);
        const response = await app.request(
          new URL(request.path, "https://agent.internal").toString(),
          {
            method: request.method,
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
            },
            ...(request.body !== undefined
              ? { body: JSON.stringify(request.body) }
              : {}),
          },
          c.env,
        );
        const text = await response.text();
        return reply({
          content: [{ type: "text", text }],
          isError: response.status >= 400,
        });
      }
      default:
        if (rpc.method.startsWith("notifications/"))
          return new Response(null, { status: 202 });
        return rpcError(-32601, `Method not found: ${rpc.method}`);
    }
  });
}

// --- OpenAPI 3.1 (ChatGPT Actions / Claude connectors) ---------------------

export function buildOpenApiSpec(serverUrl: string): Json {
  const jsonBody = (schema: Json) => ({
    required: true,
    content: { "application/json": { schema } },
  });
  const ok = (description: string) => ({
    description,
    content: { "application/json": { schema: { type: "object" } } },
  });
  const faqArray = {
    type: "array",
    items: {
      type: "object",
      properties: {
        question: { type: "string" },
        answer: { type: "string" },
      },
      required: ["question", "answer"],
    },
  };
  const publishFlags = {
    publish: {
      type: "boolean",
      description: "Must be true to publish. Without it content stays draft/current.",
    },
    unpublish: {
      type: "boolean",
      description: "Must be true to take live content back to draft.",
    },
  };
  const slugParam = {
    name: "slug",
    in: "path",
    required: true,
    schema: { type: "string" },
  };
  const idParam = {
    name: "id",
    in: "path",
    required: true,
    schema: { type: "string" },
  };
  const moderation = (summary: string) => ({
    summary,
    requestBody: jsonBody({
      type: "object",
      properties: {
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
        adminReply: { type: ["string", "null"] },
      },
    }),
    responses: { "200": ok("Moderated") },
  });

  return {
    openapi: "3.1.0",
    info: {
      title: "Directory Agent API",
      version: "1.0.0",
      description:
        "Token-authenticated agent access to the directory platform: articles + FAQ import, categories, tools/alternatives, media, comment/review/Q&A moderation, newsletter (read), stats and explicit publishing. New content is draft; publishing requires publish:true.",
    },
    servers: [{ url: serverUrl }],
    security: [{ agentBearer: [] }],
    components: {
      securitySchemes: {
        agentBearer: { type: "http", scheme: "bearer" },
      },
    },
    paths: {
      "/api/agent/stats": {
        get: { summary: "Platform stats and moderation queue counts", operationId: "getStats", responses: { "200": ok("Stats") } },
      },
      "/api/agent/articles": {
        get: { summary: "List articles with FAQ arrays", operationId: "listArticles", responses: { "200": ok("Articles") } },
        post: {
          summary: "Create article (draft unless publish:true)",
          operationId: "createArticle",
          requestBody: jsonBody({ type: "object", properties: { title: { type: "string" }, slug: { type: "string" }, excerpt: { type: "string" }, body: { type: "string" }, bodyFormat: { type: "string", enum: ["markdown", "html"] }, author: { type: "string" }, faqs: faqArray, ...publishFlags }, required: ["title", "slug", "excerpt", "body", "author"] }),
          responses: { "201": ok("Created") },
        },
      },
      "/api/agent/articles/import": {
        post: {
          summary: "Idempotent article upsert by slug, with FAQ array and categorySlugs",
          operationId: "importArticle",
          requestBody: jsonBody({ type: "object", properties: { title: { type: "string" }, slug: { type: "string" }, excerpt: { type: "string" }, body: { type: "string" }, bodyFormat: { type: "string", enum: ["markdown", "html"] }, author: { type: "string" }, coverMediaId: { type: ["string", "null"] }, categorySlugs: { type: "array", items: { type: "string" } }, categoryIds: { type: "array", items: { type: "string" } }, metaTitle: { type: ["string", "null"] }, metaDescription: { type: ["string", "null"] }, faqs: faqArray, ...publishFlags }, required: ["title", "slug", "excerpt", "body", "author"] }),
          responses: { "200": ok("Updated"), "201": ok("Created") },
        },
      },
      "/api/agent/articles/by-slug/{slug}": {
        get: { summary: "Get article by slug", operationId: "getArticle", parameters: [slugParam], responses: { "200": ok("Article") } },
      },
      "/api/agent/articles/by-slug/{slug}/faqs": {
        put: {
          summary: "Replace only the FAQ array of an article",
          operationId: "setArticleFaqs",
          parameters: [slugParam],
          requestBody: jsonBody({ type: "object", properties: { faqs: faqArray }, required: ["faqs"] }),
          responses: { "200": ok("FAQs replaced") },
        },
      },
      "/api/agent/articles/by-slug/{slug}/publish": {
        post: { summary: "Publish article (explicit publish:true)", operationId: "publishArticle", parameters: [slugParam], requestBody: jsonBody({ type: "object", properties: { publish: { type: "boolean", const: true } }, required: ["publish"] }), responses: { "200": ok("Published") } },
      },
      "/api/agent/articles/by-slug/{slug}/unpublish": {
        post: { summary: "Unpublish article to draft (explicit unpublish:true)", operationId: "unpublishArticle", parameters: [slugParam], requestBody: jsonBody({ type: "object", properties: { unpublish: { type: "boolean", const: true } }, required: ["unpublish"] }), responses: { "200": ok("Unpublished") } },
      },
      "/api/agent/categories": {
        get: { summary: "List categories", operationId: "listCategories", responses: { "200": ok("Categories") } },
      },
      "/api/agent/categories/import": {
        post: { summary: "Idempotent category upsert by slug", operationId: "importCategory", requestBody: jsonBody({ type: "object", properties: { name: { type: "string" }, slug: { type: "string" }, description: { type: ["string", "null"] }, listingType: { type: ["string", "null"] }, sortOrder: { type: "integer" }, ...publishFlags }, required: ["name", "slug"] }), responses: { "200": ok("Updated"), "201": ok("Created") } },
      },
      "/api/agent/listings": {
        get: { summary: "List listings/tools (limit, cursor)", operationId: "listListings", responses: { "200": ok("Listings") } },
      },
      "/api/agent/tools/import": {
        post: { summary: "Idempotent tool upsert by slug, optional profile", operationId: "importTool", requestBody: jsonBody({ type: "object", properties: { name: { type: "string" }, slug: { type: "string" }, summary: { type: "string" }, description: { type: ["string", "null"] }, websiteUrl: { type: ["string", "null"] }, attributes: { type: "object" }, profile: { type: "object" }, ...publishFlags }, required: ["name", "slug", "summary"] }), responses: { "200": ok("Updated"), "201": ok("Created") } },
      },
      "/api/agent/listings/import": {
        post: { summary: "Idempotent listing upsert by slug and type", operationId: "importListing", requestBody: jsonBody({ type: "object", properties: { type: { type: "string", enum: ["business", "place", "tool"] }, name: { type: "string" }, slug: { type: "string" }, summary: { type: "string" }, ...publishFlags }, required: ["type", "name", "slug", "summary"] }), responses: { "200": ok("Updated"), "201": ok("Created") } },
      },
      "/api/agent/tools/{id}/profile": {
        get: { summary: "Get tool profile", operationId: "getToolProfile", parameters: [idParam], responses: { "200": ok("Profile") } },
        put: { summary: "Replace tool profile", operationId: "putToolProfile", parameters: [idParam], requestBody: jsonBody({ type: "object" }), responses: { "200": ok("Saved") } },
      },
      "/api/agent/tools/{id}/sources": {
        get: { summary: "List tool sources", operationId: "listToolSources", parameters: [idParam], responses: { "200": ok("Sources") } },
        post: { summary: "Add tool source", operationId: "addToolSource", parameters: [idParam], requestBody: jsonBody({ type: "object", properties: { url: { type: "string" }, title: { type: "string" }, sourceType: { type: "string" }, ...publishFlags }, required: ["url", "title", "sourceType"] }), responses: { "201": ok("Created") } },
      },
      "/api/agent/tools/{id}/alternatives": {
        get: { summary: "List tool alternatives", operationId: "listToolAlternatives", parameters: [idParam], responses: { "200": ok("Alternatives") } },
        post: { summary: "Add tool alternative", operationId: "addToolAlternative", parameters: [idParam], requestBody: jsonBody({ type: "object", properties: { alternativeToolId: { type: "string" }, reason: { type: ["string", "null"] }, ...publishFlags }, required: ["alternativeToolId"] }), responses: { "201": ok("Created") } },
      },
      "/api/agent/media": {
        get: { summary: "List media", operationId: "listMedia", responses: { "200": ok("Media") } },
        post: { summary: "Upload media image (multipart file + altText)", operationId: "uploadMedia", requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" }, altText: { type: "string" } }, required: ["file"] } } } }, responses: { "201": ok("Uploaded") } },
      },
      "/api/agent/article-comments": {
        get: { summary: "List article comments/ratings for moderation", operationId: "listComments", responses: { "200": ok("Comments") } },
      },
      "/api/agent/article-comments/{id}": {
        put: { ...moderation("Moderate article comment"), operationId: "moderateComment", parameters: [idParam] },
      },
      "/api/agent/reviews": {
        get: { summary: "List listing reviews/ratings for moderation", operationId: "listReviews", responses: { "200": ok("Reviews") } },
      },
      "/api/agent/reviews/{id}": {
        put: { ...moderation("Moderate review"), operationId: "moderateReview", parameters: [idParam] },
      },
      "/api/agent/tool-qa": {
        get: { summary: "List tool Q&A for moderation", operationId: "listToolQa", responses: { "200": ok("Tool Q&A") } },
      },
      "/api/agent/tool-qa/{id}": {
        put: { ...moderation("Moderate tool Q&A"), operationId: "moderateToolQa", parameters: [idParam] },
      },
      "/api/agent/newsletter": {
        get: { summary: "Read newsletter subscribers (read-only)", operationId: "listNewsletter", responses: { "200": ok("Subscribers") } },
      },
      "/api/agent/publish": {
        post: { summary: "Trigger site publish (explicit publish:true)", operationId: "publishSite", requestBody: jsonBody({ type: "object", properties: { publish: { type: "boolean", const: true } }, required: ["publish"] }), responses: { "202": ok("Publish requested") } },
      },
      "/api/agent/publish/history": {
        get: { summary: "Publish run history", operationId: "publishHistory", responses: { "200": ok("History") } },
      },
      "/api/agent/settings": {
        get: { summary: "Settings read: page SEO, redirects, synonyms, configured integrations (no secret values)", operationId: "getSettings", responses: { "200": ok("Settings") } },
      },
      "/api/agent/users": {
        get: { summary: "List registered users (read-only)", operationId: "listUsers", responses: { "200": ok("Users") } },
      },
      "/api/agent/export/summary": {
        get: { summary: "Backup/export summary", operationId: "exportSummary", responses: { "200": ok("Summary") } },
      },
      "/api/agent/export/public": {
        get: { summary: "Full public content snapshot export", operationId: "exportPublic", responses: { "200": ok("Snapshot") } },
      },
      "/api/agent/request": {
        post: { summary: "Generic request to any /api/agent/* endpoint (cities, redirects, synonyms, page SEO, comparisons, deletes with confirm)", operationId: "agentRequest", requestBody: jsonBody({ type: "object", properties: { method: { type: "string", enum: ["GET", "POST", "PUT", "DELETE"] }, path: { type: "string" }, body: { type: "object" }, confirm: { type: "boolean" } }, required: ["method", "path"] }), responses: { "200": ok("Result") } },
      },
    },
  };
}

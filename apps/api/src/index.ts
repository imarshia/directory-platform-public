import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import {
  articleCommentInputSchema,
  articleCommentModerationSchema,
  toolQaInputSchema,
  toolQaModerationSchema,
  toolQaPageTypeSchema,
  articleInputSchema,
  sanitizeArticleHtml,
  categorySchema,
  citySchema,
  listingInputSchema,
  paginationQuerySchema,
  redirectInputSchema,
  searchSynonymInputSchema,
  reviewInputSchema,
  slugSchema,
  uniqueSlug,
  type ListingInput,
} from "@directory/shared";
import { authConfigError, createAuth, publicSiteOrigin } from "./auth";
import {
  decodeCursor,
  encodeCursor,
  mapArticle,
  mapRedirect,
  mapSearchSynonym,
  mapCategory,
  mapCity,
  mapListing,
  mapMedia,
  mapReview,
  mapArticleComment,
  mapToolQa,
  mapToolProfile,
  mapToolSource,
  mapToolAlternative,
  mapArticleTool,
} from "./db";
import type { AppBindings, Env } from "./env";
import {
  avifSensitiveMetadata,
  detectImageType,
  stripImageMetadata,
  dimensionsWithinLimits,
  imageDimensions,
} from "./media";
import { dispatchPublish } from "./publish";
import {
  getMediaStorage,
  StorageError,
  StorageNotConfiguredError,
  type MediaStorage,
} from "./storage";
import { loadComparisons, registerToolRoutes } from "./tools";
import { loadPageSeoOverrides, registerPageSeoRoutes } from "./page-seo";
import { createMathCaptcha, verifyMathCaptcha } from "./captcha";
import { SETUP_ACCOUNT_SQL, SETUP_USER_SQL } from "./setup";
import { registerAgentRoutes, registerMcpRoutes } from "./agent";
import {
  clientIp,
  cleanupExpiredRateLimits,
  consumeRateLimit,
  type RateLimitResult,
  hasValidBearer,
  isAllowedMutationOrigin,
  isJsonContentType,
  isValidResourceId,
  newId,
  nowIso,
  securityEvent,
  timingSafeEqual,
} from "./security";

const app = new Hono<AppBindings>();

// Security headers on every Worker response. API and internal responses
// are never cacheable; admin assets get their own headers from _headers.
app.use("*", async (c, next) => {
  await next();
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (c.env.ENVIRONMENT === "production") {
    c.header("Strict-Transport-Security", "max-age=31536000");
  }
  const path = new URL(c.req.url).pathname;
  if (path.startsWith("/api/") || path.startsWith("/internal/") || path === "/mcp") {
    c.header("Cache-Control", "no-store");
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
  }
});

// CSRF and content-type guard for cookie-authenticated mutations. Admin
// mutations must come from the admin origin; review mutations may also
// come from the one pinned public origin. JSON endpoints require a JSON
// content type so simple cross-site form posts cannot reach handlers.
app.use("/api/*", async (c, next) => {
  const method = c.req.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    await next();
    return;
  }
  const path = new URL(c.req.url).pathname;
  if (path.startsWith("/api/auth/")) {
    // Better Auth enforces its own origin checks for auth routes.
    await next();
    return;
  }
  if (path.startsWith("/api/agent/")) {
    // Bearer-token auth, no cookies: CSRF origin check does not apply.
    // JSON content type is still enforced below (media upload exempt).
    const isAgentMediaUpload = path === "/api/agent/media" && method === "POST";
    if (!isAgentMediaUpload && !isJsonContentType(c.req.raw)) {
      return jsonError(c, 415, "unsupported_media_type", "Content-Type must be application/json.");
    }
    await next();
    return;
  }
  const adminOrigin = c.env.BETTER_AUTH_URL
    ? new URL(c.env.BETTER_AUTH_URL).origin
    : null;
  const allowed =
    path.startsWith("/api/public/") || path === "/api/setup/admin"
      ? [adminOrigin, publicSiteOrigin(c.env)]
      : [adminOrigin];
  const devOrigins =
    c.env.ENVIRONMENT !== "production"
      ? ["http://localhost:8787", "http://127.0.0.1:8787"]
      : [];
  if (
    !isAllowedMutationOrigin(c.req.raw, [...allowed, ...devOrigins]) &&
    c.env.ENVIRONMENT === "production"
  ) {
    securityEvent("csrf_origin_rejected", { path, method });
    return jsonError(c, 403, "forbidden", "Cross-site request rejected.");
  }
  const isMediaUpload = path === "/api/admin/media" && method === "POST";
  if (!isMediaUpload && !isJsonContentType(c.req.raw)) {
    return jsonError(
      c,
      415,
      "unsupported_media_type",
      "Content-Type must be application/json.",
    );
  }
  await next();
});
// Credentialed CORS for exactly one pinned public origin (reviews island),
// plus localhost outside production. Never wildcard: session cookies ride
// on these requests. Admin SPA is same-origin and needs no CORS.
app.use("/api/*", async (c, next) => {
  const origin = c.req.header("origin");
  const allowed =
    origin &&
    (origin === publicSiteOrigin(c.env) ||
      (c.env.ENVIRONMENT !== "production" &&
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)));
  if (allowed && c.req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "content-type",
        Vary: "Origin",
      },
    });
  }
  await next();
  if (allowed) {
    // Better Auth returns a raw Response, so headers set before next()
    // would be lost. Apply CORS to the final response instead; without
    // this the browser blocks reading the Google sign-in URL.
    c.res.headers.set("Access-Control-Allow-Origin", origin);
    c.res.headers.set("Access-Control-Allow-Credentials", "true");
    c.res.headers.set(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS",
    );
    c.res.headers.set("Access-Control-Allow-Headers", "content-type");
    c.res.headers.append("Vary", "Origin");
  }
});

function jsonError(
  c: { json: (body: unknown, status: number) => Response },
  status: number,
  error: string,
  message: string,
) {
  return c.json({ error, message }, status as 400);
}

/**
 * Fail-closed rate-limit gate: "limited" is 429, a D1 failure
 * ("unavailable") is a controlled 503 with no internal detail.
 */
function rateLimitGate(
  c: { json: (body: unknown, status: number) => Response },
  result: RateLimitResult,
  limitedMessage: string,
): Response | null {
  if (result === "allowed") return null;
  if (result === "unavailable") {
    return jsonError(
      c,
      503,
      "service_unavailable",
      "Service temporarily unavailable. Try later.",
    );
  }
  return jsonError(c, 429, "rate_limited", limitedMessage);
}

// Resolve media storage or a ready-to-return 500 response. Google Drive
// is used when its secrets are set; otherwise the R2 binding is the fallback.
function storageOrError(c: {
  env: Env;
  json: (body: unknown, status: number) => Response;
}): { storage: MediaStorage } | { response: Response } {
  try {
    return { storage: getMediaStorage(c.env) };
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return {
        response: jsonError(
          c,
          500,
          "storage_not_configured",
          "Media storage is not configured on the server.",
        ),
      };
    }
    throw error;
  }
}

function rowStorageKey(row: Record<string, unknown>): string {
  return String(row.storage_key ?? row.r2_key ?? "");
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

interface SessionUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  role: "admin" | "user";
  // null when migration 0017 has not run yet: enforcement must not
  // lock the admin out of a pre-migration database.
  twoFactorEnabled: boolean | null;
}

// Role is read from the database, never trusted from the client. The
// column default is 'user'; migration 0006 promotes pre-existing users
// (only the first admin exists pre-launch) to 'admin'.
async function sessionUser(c: {
  env: Env;
  req: { raw: Request };
}): Promise<SessionUser | null> {
  if (authConfigError(c.env)) return null;
  const session = await createAuth(c.env).api.getSession({
    headers: c.req.raw.headers,
  });
  if (!session?.user) return null;
  let twoFactorColumnMissing = false;
  const row = await c.env.DB.prepare(
    'SELECT "name", "email", "image", "role", "twoFactorEnabled" FROM "user" WHERE "id" = ?',
  )
    .bind(session.user.id)
    .first<{ name: string; email: string; image: string | null; role: string; twoFactorEnabled: number | null }>()
    .catch(async () => {
      twoFactorColumnMissing = true;
      return c.env.DB.prepare(
        'SELECT "name", "email", "image", "role" FROM "user" WHERE "id" = ?',
      )
        .bind(session.user.id)
        .first<{ name: string; email: string; image: string | null; role: string; twoFactorEnabled: number | null }>()
        .catch(() => null);
    });
  return {
    id: session.user.id,
    email: row?.email ?? session.user.email,
    name: row?.name ?? session.user.name,
    image: row?.image ?? session.user.image ?? null,
    role: row?.role === "admin" ? "admin" : "user",
    twoFactorEnabled: twoFactorColumnMissing ? null : row?.twoFactorEnabled === 1,
  };
}

// Per-user review write limit in D1 so it survives isolate recycling.
// Moderation remains the real gate against spam content.
async function reviewWriteAllowed(env: Env, userId: string): Promise<RateLimitResult> {
  return consumeRateLimit(env.DB, "review-write", userId, 10, 60 * 60);
}

// Same per-user write budget for article comments. The attempt is
// consumed before captcha verification so guessing answers is bounded
// by the same limit. Challenge fetches get a separate, larger budget.
async function articleCommentWriteAllowed(
  env: Env,
  userId: string,
): Promise<RateLimitResult> {
  return consumeRateLimit(env.DB, "article-comment-write", userId, 10, 60 * 60);
}

async function articleCommentCaptchaAllowed(
  env: Env,
  userId: string,
): Promise<RateLimitResult> {
  return consumeRateLimit(env.DB, "article-comment-captcha", userId, 30, 60 * 60);
}

// Code can deploy before migration 0012 is applied (push deploys never
// migrate), so read paths that must keep working tolerate the missing
// table instead of failing the whole page or publish export.
// Exact missing-table tolerance for pre-migration databases only. Any
// other database error must propagate (fail-closed), especially in the
// publish export, so a broken query can never publish stripped content.
function isMissingTable(error: unknown, table: string): boolean {
  return (
    error instanceof Error &&
    new RegExp(`no such table:?\\s*${table}\\b`, "i").test(error.message)
  );
}

function emptyResultsIfMissingTable(table: string) {
  return (error: unknown): { results: Record<string, unknown>[] } => {
    if (isMissingTable(error, table)) return { results: [] };
    throw error;
  };
}

function isMissingArticleCommentsTable(error: unknown): boolean {
  return isMissingTable(error, "article_comments");
}

async function toolQaWriteAllowed(
  env: Env,
  userId: string,
): Promise<RateLimitResult> {
  return consumeRateLimit(env.DB, "tool-qa-write", userId, 10, 60 * 60);
}

// Same pre-migration tolerance for tool_qa (migration 0016).
function isMissingToolQaTable(error: unknown): boolean {
  return isMissingTable(error, "tool_qa");
}

// Reject malformed resource IDs before any handler or database query.
app.use("/api/admin/*/:id", async (c, next) => {
  if (!isValidResourceId(c.req.param("id") ?? "")) {
    return jsonError(c, 400, "invalid_input", "Invalid resource ID.");
  }
  await next();
});
app.use("/api/public/listings/:id/*", async (c, next) => {
  if (!isValidResourceId(c.req.param("id") ?? "")) {
    return jsonError(c, 400, "invalid_input", "Invalid resource ID.");
  }
  await next();
});
app.use("/api/public/articles/:id/*", async (c, next) => {
  if (!isValidResourceId(c.req.param("id") ?? "")) {
    return jsonError(c, 400, "invalid_input", "Invalid resource ID.");
  }
  await next();
});
app.use("/api/public/tools/:id/*", async (c, next) => {
  if (!isValidResourceId(c.req.param("id") ?? "")) {
    return jsonError(c, 400, "invalid_input", "Invalid resource ID.");
  }
  await next();
});

app.get("/api/health", (c) =>
  c.json({ ok: true, service: "directory-admin-api", time: nowIso() }),
);

// Better Auth owns /api/auth/* (sign-in, sign-out, session). Sign-up is
// disabled in the auth config, so there is no public registration.
app.on(["GET", "POST"], "/api/auth/*", (c) => {
  if (authConfigError(c.env)) {
    return jsonError(
      c,
      500,
      "server_misconfigured",
      "Authentication is not configured on the server.",
    );
  }
  return createAuth(c.env).handler(c.req.raw);
});

const setupSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  password: z.string().min(12).max(256),
});

/**
 * One-time first-admin creation. Guarded by SETUP_TOKEN and only works while
 * no user exists. Remove the SETUP_TOKEN secret after use.
 */
app.post("/api/setup/admin", bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
  const provided = c.req.header("x-setup-token") ?? "";
  { const gate = rateLimitGate(c, await consumeRateLimit(
      c.env.DB,
      "setup",
      clientIp(c.req.raw),
      5,
      15 * 60,
    ), "Too many attempts. Try later."); if (gate) return gate; }
  if (
    !c.env.SETUP_TOKEN ||
    c.env.SETUP_TOKEN.length < 32 ||
    !(await timingSafeEqual(provided, c.env.SETUP_TOKEN))
  ) {
    return jsonError(c, 403, "forbidden", "Setup is not available.");
  }
  const parsed = setupSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) {
    return jsonError(c, 400, "invalid_input", "Invalid setup payload.");
  }
  const userId = newId("usr");
  const now = nowIso();
  const passwordHash = await hashPassword(parsed.data.password);
  // Atomic one-time creation: a single D1 batch (transactional) whose
  // user insert only lands while the user table is empty. Two concurrent
  // setup requests therefore cannot both create an admin; the loser's
  // insert affects zero rows and its account insert, keyed to its own
  // generated user ID, also affects zero rows. No separate COUNT check
  // is relied on.
  const results = await c.env.DB.batch([
    c.env.DB.prepare(SETUP_USER_SQL).bind(
      userId,
      parsed.data.name,
      parsed.data.email.toLowerCase(),
      now,
      now,
    ),
    c.env.DB.prepare(SETUP_ACCOUNT_SQL).bind(
      newId("acc"),
      userId,
      userId,
      "credential",
      passwordHash,
      now,
      now,
      userId,
    ),
  ]);
  if (!results[0]?.meta.changes) {
    return jsonError(c, 409, "already_initialized", "An admin already exists.");
  }
  return c.json({ ok: true, userId }, 201);
});

// --- Public reviews. Approved reviews are also baked into the static
// snapshot at publish time; this API is for sign-in and submission. ---
const REVIEW_SELECT = `SELECT r.*, u."name" AS author_name FROM reviews r
  JOIN "user" u ON u."id" = r.user_id`;

async function publishedListing(c: { env: Env }, id: string) {
  return c.env.DB.prepare(
    "SELECT id FROM listings WHERE id = ? AND status = 'published'",
  )
    .bind(id)
    .first<{ id: string }>();
}

app.get("/api/public/listings/:id/reviews", async (c) => {
  const listingId = c.req.param("id");
  if (!(await publishedListing(c, listingId))) {
    return jsonError(c, 404, "not_found", "Listing not found.");
  }
  const { results } = await c.env.DB.prepare(
    `${REVIEW_SELECT} WHERE r.listing_id = ? AND r.status = 'approved'
     ORDER BY r.created_at DESC LIMIT 200`,
  )
    .bind(listingId)
    .all<Record<string, unknown>>();
  const items = results.map(mapReview);
  const aggregate = items.length
    ? {
        listingId,
        averageRating:
          Math.round(
            (items.reduce((sum, r) => sum + r.rating, 0) / items.length) * 10,
          ) / 10,
        reviewCount: items.length,
      }
    : null;
  return c.json({ items, aggregate });
});

app.get("/api/public/listings/:id/reviews/me", async (c) => {
  const user = await sessionUser(c);
  if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
  const row = await c.env.DB.prepare(
    `${REVIEW_SELECT} WHERE r.listing_id = ? AND r.user_id = ?`,
  )
    .bind(c.req.param("id"), user.id)
    .first<Record<string, unknown>>();
  return c.json({
    user: { name: user.name },
    item: row ? mapReview(row) : null,
  });
});

app.post(
  "/api/public/listings/:id/reviews",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const user = await sessionUser(c);
    if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
    const listingId = c.req.param("id");
    if (!(await publishedListing(c, listingId))) {
      return jsonError(c, 404, "not_found", "Listing not found.");
    }
    const parsed = reviewInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid review.");
    }
    { const gate = rateLimitGate(c, await reviewWriteAllowed(c.env, user.id), "Too many reviews. Try later."); if (gate) return gate; }
    const id = newId("rev");
    const now = nowIso();
    try {
      await c.env.DB.prepare(
        `INSERT INTO reviews (id, listing_id, user_id, rating, body, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
        .bind(
          id,
          listingId,
          user.id,
          parsed.data.rating,
          parsed.data.body,
          now,
          now,
        )
        .run();
    } catch (error) {
      if (error instanceof Error && /unique|constraint/i.test(error.message)) {
        return jsonError(
          c,
          409,
          "already_reviewed",
          "You already reviewed this listing. Edit your review instead.",
        );
      }
      throw error;
    }
    return c.json(
      {
        item: {
          id,
          listingId,
          authorName: user.name,
          rating: parsed.data.rating,
          body: parsed.data.body,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        },
      },
      201,
    );
  },
);

app.put(
  "/api/public/listings/:id/reviews",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const user = await sessionUser(c);
    if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
    const parsed = reviewInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid review.");
    }
    { const gate = rateLimitGate(c, await reviewWriteAllowed(c.env, user.id), "Too many reviews. Try later."); if (gate) return gate; }
    // Editing sends the review back to moderation.
    const result = await c.env.DB.prepare(
      `UPDATE reviews SET rating = ?, body = ?, status = 'pending', updated_at = ?
       WHERE listing_id = ? AND user_id = ?`,
    )
      .bind(
        parsed.data.rating,
        parsed.data.body,
        nowIso(),
        c.req.param("id"),
        user.id,
      )
      .run();
    if (!result.meta.changes) {
      return jsonError(c, 404, "not_found", "Your review was not found.");
    }
    return c.json({ ok: true, status: "pending" });
  },
);

app.delete("/api/public/listings/:id/reviews", async (c) => {
  const user = await sessionUser(c);
  if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
  const result = await c.env.DB.prepare(
    "DELETE FROM reviews WHERE listing_id = ? AND user_id = ?",
  )
    .bind(c.req.param("id"), user.id)
    .run();
  if (!result.meta.changes) {
    return jsonError(c, 404, "not_found", "Your review was not found.");
  }
  return c.json({ ok: true });
});

// --- Public article comments. Approved comments are also baked into
// the static snapshot at publish time; this API is for sign-in,
// submission (with a signed math captcha) and the live approved list. ---
const ARTICLE_COMMENT_SELECT = `SELECT c.*, u."image" AS author_image
  FROM article_comments c JOIN "user" u ON u."id" = c.user_id`;

async function publishedArticle(c: { env: Env }, id: string) {
  return c.env.DB.prepare(
    "SELECT id FROM articles WHERE id = ? AND status = 'published'",
  )
    .bind(id)
    .first<{ id: string }>();
}

app.get("/api/public/articles/:id/comments", async (c) => {
  const articleId = c.req.param("id");
  if (!(await publishedArticle(c, articleId))) {
    return jsonError(c, 404, "not_found", "Article not found.");
  }
  try {
    const [{ results }, aggregateRow] = await Promise.all([
      c.env.DB.prepare(
        `${ARTICLE_COMMENT_SELECT} WHERE c.article_id = ? AND c.status = 'approved'
         ORDER BY c.created_at DESC LIMIT 200`,
      )
        .bind(articleId)
        .all<Record<string, unknown>>(),
      c.env.DB.prepare(
        `SELECT AVG(rating) AS average_rating, COUNT(*) AS comment_count
         FROM article_comments WHERE article_id = ? AND status = 'approved'`,
      )
        .bind(articleId)
        .first<{ average_rating: number | null; comment_count: number }>(),
    ]);
    const commentCount = Number(aggregateRow?.comment_count ?? 0);
    return c.json({
      items: results.map(mapArticleComment),
      aggregate: commentCount
        ? {
            articleId,
            averageRating:
              Math.round(Number(aggregateRow?.average_rating ?? 0) * 10) / 10,
            commentCount,
            reviewCount: commentCount,
          }
        : null,
    });
  } catch (error) {
    if (isMissingArticleCommentsTable(error)) {
      return c.json({ items: [], aggregate: null });
    }
    throw error;
  }
});

app.get("/api/public/articles/:id/comments/me", async (c) => {
  const user = await sessionUser(c);
  if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
  let item = null;
  try {
    const row = await c.env.DB.prepare(
      `${ARTICLE_COMMENT_SELECT} WHERE c.article_id = ? AND c.user_id = ?`,
    )
      .bind(c.req.param("id"), user.id)
      .first<Record<string, unknown>>();
    item = row ? mapArticleComment(row) : null;
  } catch (error) {
    if (!isMissingArticleCommentsTable(error)) throw error;
  }
  return c.json({
    user: { name: user.name, email: user.email, image: user.image },
    item,
  });
});

app.get("/api/public/articles/:id/comments/captcha", async (c) => {
  const user = await sessionUser(c);
  if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
  const articleId = c.req.param("id");
  if (!(await publishedArticle(c, articleId))) {
    return jsonError(c, 404, "not_found", "Article not found.");
  }
  { const gate = rateLimitGate(c, await articleCommentCaptchaAllowed(c.env, user.id), "Too many attempts. Try later."); if (gate) return gate; }
  // sessionUser only succeeds with a valid auth secret, which keys the HMAC.
  const challenge = await createMathCaptcha(
    c.env.BETTER_AUTH_SECRET,
    `${articleId}:${user.id}`,
  );
  return c.json(challenge);
});

// Generic captcha for the article form, which loads the question before
// sign-in. Tokens from here are bound to the "public" subject instead of
// article+user; submission still requires auth, moderation and the
// per-user write rate limit. Rate limited per IP against harvesting.
app.get("/api/public/captcha", async (c) => {
  if (authConfigError(c.env)) {
    return jsonError(
      c,
      500,
      "server_misconfigured",
      "Authentication is not configured on the server.",
    );
  }
  { const gate = rateLimitGate(c, await consumeRateLimit(
      c.env.DB,
      "article-comment-captcha-ip",
      clientIp(c.req.raw),
      60,
      60 * 60,
    ), "Too many attempts. Try later."); if (gate) return gate; }
  return c.json(await createMathCaptcha(c.env.BETTER_AUTH_SECRET, "public"));
});

async function parseArticleCommentWrite(
  c: { env: Env; req: { raw: Request; param: (name: string) => string } },
  user: SessionUser,
) {
  const parsed = articleCommentInputSchema.safeParse(
    await readJson(c.req.raw),
  );
  if (!parsed.success) return { error: "invalid_input" as const };
  const commentGate = await articleCommentWriteAllowed(c.env, user.id);
  if (commentGate !== "allowed") {
    return {
      error:
        commentGate === "unavailable"
          ? ("service_unavailable" as const)
          : ("rate_limited" as const),
    };
  }
  // Accept the article+user-bound token and the generic public token.
  const captchaOk =
    (await verifyMathCaptcha(
      c.env.BETTER_AUTH_SECRET,
      `${c.req.param("id")}:${user.id}`,
      parsed.data.captchaToken,
      parsed.data.captchaAnswer,
    )) ||
    (await verifyMathCaptcha(
      c.env.BETTER_AUTH_SECRET,
      "public",
      parsed.data.captchaToken,
      parsed.data.captchaAnswer,
    ));
  if (!captchaOk) return { error: "captcha_invalid" as const };
  return { data: parsed.data };
}

function articleCommentWriteError(
  c: { json: (body: unknown, status: number) => Response },
  error: "invalid_input" | "rate_limited" | "captcha_invalid" | "service_unavailable",
) {
  if (error === "service_unavailable") {
    return jsonError(c, 503, error, "Service temporarily unavailable. Try later.");
  }
  if (error === "rate_limited") {
    return jsonError(c, 429, error, "Too many comments. Try later.");
  }
  if (error === "captcha_invalid") {
    return jsonError(
      c,
      400,
      error,
      "Captcha answer is incorrect or expired. Fetch a new question.",
    );
  }
  return jsonError(c, 400, error, "Invalid comment.");
}

app.post(
  "/api/public/articles/:id/comments",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const user = await sessionUser(c);
    if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
    const articleId = c.req.param("id");
    if (!(await publishedArticle(c, articleId))) {
      return jsonError(c, 404, "not_found", "Article not found.");
    }
    const parsed = await parseArticleCommentWrite(c, user);
    if ("error" in parsed) return articleCommentWriteError(c, parsed.error);
    const id = newId("cmt");
    const now = nowIso();
    try {
      await c.env.DB.prepare(
        `INSERT INTO article_comments
           (id, article_id, user_id, display_name, rating, body, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
        .bind(
          id,
          articleId,
          user.id,
          parsed.data.displayName,
          parsed.data.rating,
          parsed.data.body,
          now,
          now,
        )
        .run();
    } catch (error) {
      if (error instanceof Error && /unique|constraint/i.test(error.message)) {
        return jsonError(
          c,
          409,
          "already_commented",
          "You already commented on this article. Edit your comment instead.",
        );
      }
      throw error;
    }
    return c.json(
      {
        item: {
          id,
          articleId,
          displayName: parsed.data.displayName,
          authorImage: user.image,
          rating: parsed.data.rating,
          body: parsed.data.body,
          status: "pending",
          adminReply: null,
          replyAt: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      201,
    );
  },
);

app.put(
  "/api/public/articles/:id/comments",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const user = await sessionUser(c);
    if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
    const parsed = await parseArticleCommentWrite(c, user);
    if ("error" in parsed) return articleCommentWriteError(c, parsed.error);
    // Editing sends the comment back to moderation and clears any admin
    // reply, which referred to the previous text.
    const result = await c.env.DB.prepare(
      `UPDATE article_comments
       SET display_name = ?, rating = ?, body = ?, status = 'pending',
           admin_reply = NULL, reply_at = NULL, updated_at = ?
       WHERE article_id = ? AND user_id = ?`,
    )
      .bind(
        parsed.data.displayName,
        parsed.data.rating,
        parsed.data.body,
        nowIso(),
        c.req.param("id"),
        user.id,
      )
      .run();
    if (!result.meta.changes) {
      return jsonError(c, 404, "not_found", "Your comment was not found.");
    }
    const row = await c.env.DB.prepare(
      `${ARTICLE_COMMENT_SELECT} WHERE c.article_id = ? AND c.user_id = ?`,
    )
      .bind(c.req.param("id"), user.id)
      .first<Record<string, unknown>>();
    return c.json({
      ok: true,
      status: "pending",
      item: row ? mapArticleComment(row) : null,
    });
  },
);

app.delete("/api/public/articles/:id/comments", async (c) => {
  const user = await sessionUser(c);
  if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
  const result = await c.env.DB.prepare(
    "DELETE FROM article_comments WHERE article_id = ? AND user_id = ?",
  )
    .bind(c.req.param("id"), user.id)
    .run();
  if (!result.meta.changes) {
    return jsonError(c, 404, "not_found", "Your comment was not found.");
  }
  return c.json({ ok: true });
});

// --- Public tool Q&A. Threaded questions/replies on tool and
// alternatives pages; signed-in users reply to each other and every
// message stays pending until admin approval. Approved rows are also
// baked into the static snapshot at publish time. ---
const TOOL_QA_SELECT = `SELECT q.*, u."image" AS author_image
  FROM tool_qa q JOIN "user" u ON u."id" = q.user_id`;

async function publishedTool(c: { env: Env }, id: string) {
  return c.env.DB.prepare(
    "SELECT id FROM listings WHERE id = ? AND type = 'tool' AND status = 'published'",
  )
    .bind(id)
    .first<{ id: string }>();
}

app.get("/api/public/tools/:id/qa", async (c) => {
  const listingId = c.req.param("id");
  const pageType = toolQaPageTypeSchema.safeParse(c.req.query("page"));
  if (!pageType.success) {
    return jsonError(c, 400, "invalid_input", "Invalid page type.");
  }
  if (!(await publishedTool(c, listingId))) {
    return jsonError(c, 404, "not_found", "Tool not found.");
  }
  try {
    const { results } = await c.env.DB.prepare(
      `${TOOL_QA_SELECT}
       WHERE q.listing_id = ? AND q.page_type = ? AND q.status = 'approved'
       ORDER BY q.created_at ASC LIMIT 500`,
    )
      .bind(listingId, pageType.data)
      .all<Record<string, unknown>>();
    return c.json({ items: results.map(mapToolQa) });
  } catch (error) {
    if (isMissingToolQaTable(error)) return c.json({ items: [] });
    throw error;
  }
});

app.get("/api/public/tools/:id/qa/me", async (c) => {
  const user = await sessionUser(c);
  if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
  let items: ReturnType<typeof mapToolQa>[] = [];
  try {
    const { results } = await c.env.DB.prepare(
      `${TOOL_QA_SELECT} WHERE q.listing_id = ? AND q.user_id = ?
       ORDER BY q.created_at DESC LIMIT 100`,
    )
      .bind(c.req.param("id"), user.id)
      .all<Record<string, unknown>>();
    items = results.map(mapToolQa);
  } catch (error) {
    if (!isMissingToolQaTable(error)) throw error;
  }
  return c.json({
    user: { name: user.name, email: user.email, image: user.image },
    items,
  });
});

app.post(
  "/api/public/tools/:id/qa",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const user = await sessionUser(c);
    if (!user) return jsonError(c, 401, "unauthorized", "Sign in required.");
    const listingId = c.req.param("id");
    if (!(await publishedTool(c, listingId))) {
      return jsonError(c, 404, "not_found", "Tool not found.");
    }
    const parsed = toolQaInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid message.");
    }
    // Honeypot filled = bot. Pretend success, store nothing.
    if (parsed.data.website.trim()) {
      return c.json({ ok: true, status: "pending", item: null }, 201);
    }
    const gate = await toolQaWriteAllowed(c.env, user.id);
    if (gate !== "allowed") {
      return gate === "unavailable"
        ? jsonError(c, 503, "service_unavailable", "Service temporarily unavailable. Try later.")
        : jsonError(c, 429, "rate_limited", "Too many messages. Try later.");
    }
    const captchaOk = await verifyMathCaptcha(
      c.env.BETTER_AUTH_SECRET,
      "public",
      parsed.data.captchaToken,
      parsed.data.captchaAnswer,
    );
    if (!captchaOk) {
      return jsonError(
        c,
        400,
        "captcha_invalid",
        "Captcha answer is incorrect or expired. Fetch a new question.",
      );
    }
    if (parsed.data.parentId) {
      // Replies attach only to an approved message on the same page, so
      // threads never point at pending/rejected or foreign content.
      let parent: { id: string } | null = null;
      try {
        parent = await c.env.DB.prepare(
          `SELECT id FROM tool_qa
           WHERE id = ? AND listing_id = ? AND page_type = ? AND status = 'approved'`,
        )
          .bind(parsed.data.parentId, listingId, parsed.data.pageType)
          .first<{ id: string }>();
      } catch (error) {
        if (!isMissingToolQaTable(error)) throw error;
      }
      if (!parent) {
        return jsonError(c, 400, "invalid_parent", "Parent message not found.");
      }
    }
    const id = newId("qa");
    const now = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO tool_qa
         (id, listing_id, page_type, parent_id, user_id, display_name, body, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
      .bind(
        id,
        listingId,
        parsed.data.pageType,
        parsed.data.parentId,
        user.id,
        parsed.data.displayName,
        parsed.data.body,
        now,
        now,
      )
      .run();
    return c.json(
      {
        item: {
          id,
          listingId,
          pageType: parsed.data.pageType,
          parentId: parsed.data.parentId,
          displayName: parsed.data.displayName,
          authorImage: user.image,
          body: parsed.data.body,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        },
      },
      201,
    );
  },
);

// Every admin operation is authorized server-side from the session cookie.
app.use("/api/admin/*", async (c, next) => {
  // Internal dispatch from the agent API layer (same Worker, bearer token
  // already verified there). The header must equal AGENT_API_TOKEN, so a
  // direct external call gains nothing beyond holding the agent token.
  const agentToken = c.env.AGENT_API_TOKEN;
  if (
    agentToken &&
    agentToken.length >= 32 &&
    c.req.header("x-agent-dispatch") &&
    (await timingSafeEqual(c.req.header("x-agent-dispatch") as string, agentToken))
  ) {
    c.set("adminUser", { id: "agent", email: "agent@internal", name: "Agent API", role: "admin" });
    await next();
    return;
  }
  if (authConfigError(c.env)) {
    return jsonError(
      c,
      500,
      "server_misconfigured",
      "Authentication is not configured on the server.",
    );
  }
  const user = await sessionUser(c);
  if (!user) {
    return jsonError(c, 401, "unauthorized", "Sign in required.");
  }
  // Public review accounts must never reach admin operations.
  if (user.role !== "admin") {
    return jsonError(c, 403, "forbidden", "Admin access required.");
  }
  // MFA enforcement: an admin who has not enrolled in TOTP can only read
  // their session (/api/admin/me, so the panel can show the enrollment
  // screen). Enrollment itself lives under /api/auth/two-factor/* and is
  // not gated here. twoFactorEnabled === null means migration 0017 has
  // not run yet; never lock the admin out of a pre-migration database.
  if (
    user.twoFactorEnabled === false &&
    new URL(c.req.url).pathname !== "/api/admin/me"
  ) {
    return jsonError(
      c,
      403,
      "mfa_enrollment_required",
      "Two-factor authentication enrollment is required for admin access.",
    );
  }
  c.set("adminUser", user);
  await next();
  if (c.req.method !== "GET") {
    securityEvent("admin_mutation", {
      path: new URL(c.req.url).pathname,
      method: c.req.method,
      status: c.res.status,
      userId: user.id,
    });
  }
});

registerToolRoutes(app);
registerPageSeoRoutes(app);
app.get("/api/admin/me", (c) => c.json({ user: c.get("adminUser") }));
// Public newsletter subscribe from the footer form. Explicit consent,
// stored separately from registered users.
const newsletterSchema = z.object({
  email: z.email().max(254),
  website: z.string().max(200).optional(),
});

app.post("/api/public/newsletter/subscribe", bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
  { const gate = rateLimitGate(c, await consumeRateLimit(c.env.DB, "newsletter", clientIp(c.req.raw), 5, 60 * 60), "Too many attempts. Try later."); if (gate) return gate; }
  const parsed = newsletterSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) {
    return jsonError(c, 400, "invalid_input", "Invalid email.");
  }
  // Honeypot: bots fill the hidden field, humans never see it.
  if (parsed.data.website) return c.json({ ok: true });
  const email = parsed.data.email.trim().toLowerCase();
  const now = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO newsletter_subscribers (id, email, source, status, created_at, updated_at)
     VALUES (?, ?, 'footer', 'subscribed', ?, ?)
     ON CONFLICT(email) DO UPDATE SET status = 'subscribed', updated_at = excluded.updated_at`,
  ).bind(newId("nws"), email, now, now).run();
  return c.json({ ok: true });
});

app.get("/api/admin/newsletter", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, email, source, status, created_at AS createdAt
     FROM newsletter_subscribers ORDER BY created_at DESC`,
  ).all().catch(() => ({ results: [] }));
  return c.json({ subscribers: results });
});


app.get("/api/admin/users", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u."id" AS id, u."name" AS name, u."email" AS email,
            u."image" AS image, u."role" AS role, u."createdAt" AS createdAt,
            (SELECT COUNT(*) FROM article_comments ac WHERE ac.user_id = u."id") AS comments
     FROM "user" u ORDER BY u."createdAt" DESC`,
  ).all();
  return c.json({ users: results });
});


// A lost status callback must not leave a run in_progress forever (and
// block every later publish through the partial unique index). Expire
// stale active runs on read as well as on the next publish attempt.
async function expireStalePublishRuns(db: Env["DB"]) {
  await db
    .prepare(
      "UPDATE publish_runs SET status='failed', finished_at=?, detail='Stale publish run expired' WHERE status IN ('requested','in_progress') AND requested_at < ?",
    )
    .bind(nowIso(), new Date(Date.now() - 30 * 60 * 1000).toISOString())
    .run();
}

app.get("/api/admin/overview", async (c) => {
  await expireStalePublishRuns(c.env.DB);
  const counts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM listings) AS listings,
       (SELECT COUNT(*) FROM listings WHERE status = 'published') AS published_listings,
       (SELECT COUNT(*) FROM articles) AS articles,
       (SELECT COUNT(*) FROM categories) AS categories,
       (SELECT COUNT(*) FROM cities) AS cities,
       (SELECT COUNT(*) FROM reviews WHERE status = 'pending') AS pending_reviews`,
  ).first<Record<string, number>>();
  // Separate tolerant query: overview must keep working before
  // migration 0012 (article_comments) is applied.
  const pendingComments = await c.env.DB.prepare(
    "SELECT COUNT(*) AS pending FROM article_comments WHERE status = 'pending'",
  )
    .first<{ pending: number }>()
    .catch(() => null);
  const pendingToolQa = await c.env.DB.prepare(
    "SELECT COUNT(*) AS pending FROM tool_qa WHERE status = 'pending'",
  )
    .first<{ pending: number }>()
    .catch(() => null);
  const last = await c.env.DB.prepare(
    "SELECT id, status, requested_at, finished_at, detail FROM publish_runs ORDER BY requested_at DESC LIMIT 1",
  ).first<Record<string, unknown>>();
  return c.json({
    listings: counts?.listings ?? 0,
    publishedListings: counts?.published_listings ?? 0,
    articles: counts?.articles ?? 0,
    categories: counts?.categories ?? 0,
    cities: counts?.cities ?? 0,
    pendingReviews: counts?.pending_reviews ?? 0,
    pendingArticleComments: pendingComments?.pending ?? 0,
    pendingToolQa: pendingToolQa?.pending ?? 0,
    lastPublish: last
      ? {
          id: String(last.id),
          status: String(last.status),
          requestedAt: String(last.requested_at),
          finishedAt: last.finished_at ? String(last.finished_at) : null,
          detail: last.detail ? String(last.detail) : null,
        }
      : null,
  });
});

function listingValues(input: ListingInput) {
  return [
    input.type,
    input.name,
    input.slug,
    input.summary,
    input.description ?? null,
    input.categoryId ?? null,
    input.type === "tool" ? null : (input.cityId ?? null),
    input.status,
    input.coverMediaId ?? null,
    input.websiteUrl ?? null,
    input.phone ?? null,
    input.address ?? null,
    JSON.stringify(input.attributes ?? {}),
    input.metaTitle ?? null,
    input.metaDescription ?? null,
    input.canonicalUrl ?? null,
    input.noindex ? 1 : 0,
    input.sourceType,
    input.sourceUrl ?? null,
    input.verificationStatus,
    input.lastCheckedAt ?? null,
  ];
}

const LISTING_COLUMNS = `type, name, slug, summary, description, category_id,
  city_id, status, cover_media_id, website_url, phone, address,
  attributes_json, meta_title, meta_description, canonical_url, noindex, source_type, source_url,
  verification_status, last_checked_at`;

app.get("/api/admin/listings", async (c) => {
  const query = paginationQuerySchema.safeParse({
    limit: c.req.query("limit"),
    cursor: c.req.query("cursor"),
  });
  if (!query.success) {
    return jsonError(c, 400, "invalid_input", "Invalid pagination.");
  }
  const cursor = decodeCursor(query.data.cursor);
  const statement = cursor
    ? c.env.DB.prepare(
        `SELECT * FROM listings
         WHERE (updated_at < ? OR (updated_at = ? AND id < ?))
         ORDER BY updated_at DESC, id DESC LIMIT ?`,
      ).bind(
        cursor.updatedAt,
        cursor.updatedAt,
        cursor.id,
        query.data.limit + 1,
      )
    : c.env.DB.prepare(
        "SELECT * FROM listings ORDER BY updated_at DESC, id DESC LIMIT ?",
      ).bind(query.data.limit + 1);
  const { results } = await statement.all<Record<string, unknown>>();
  const page = results.slice(0, query.data.limit);
  const lastRow = page[page.length - 1];
  return c.json({
    items: page.map(mapListing),
    nextCursor:
      results.length > query.data.limit && lastRow
        ? encodeCursor({
            updatedAt: String(lastRow.updated_at),
            id: String(lastRow.id),
          })
        : null,
  });
});

app.post(
  "/api/admin/listings",
  bodyLimit({ maxSize: 256 * 1024 }),
  async (c) => {
    const parsed = listingInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    const id = newId("lst");
    const now = nowIso();
    try {
      await c.env.DB.prepare(
        `INSERT INTO listings (id, ${LISTING_COLUMNS}, created_at, updated_at, published_at)
         VALUES (?, ${LISTING_COLUMNS.split(",")
           .map(() => "?")
           .join(", ")}, ?, ?, ?)`,
      )
        .bind(
          id,
          ...listingValues(parsed.data),
          now,
          now,
          parsed.data.status === "published" ? now : null,
        )
        .run();
    } catch {
      return jsonError(
        c,
        409,
        "conflict",
        "Slug already exists for this type.",
      );
    }
    const row = await c.env.DB.prepare("SELECT * FROM listings WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    return c.json({ item: row ? mapListing(row) : null }, 201);
  },
);

app.put(
  "/api/admin/listings/:id",
  bodyLimit({ maxSize: 256 * 1024 }),
  async (c) => {
    const parsed = listingInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    const id = c.req.param("id");
    const existing = await c.env.DB.prepare(
      "SELECT published_at FROM listings WHERE id = ?",
    )
      .bind(id)
      .first<{ published_at: string | null }>();
    if (!existing) return jsonError(c, 404, "not_found", "Listing not found.");
    const now = nowIso();
    const assignments = LISTING_COLUMNS.split(",")
      .map((column) => `${column.trim()} = ?`)
      .join(", ");
    try {
      await c.env.DB.prepare(
        `UPDATE listings SET ${assignments}, updated_at = ?, published_at = ? WHERE id = ?`,
      )
        .bind(
          ...listingValues(parsed.data),
          now,
          parsed.data.status === "published"
            ? (existing.published_at ?? now)
            : existing.published_at,
          id,
        )
        .run();
    } catch {
      return jsonError(
        c,
        409,
        "conflict",
        "Slug already exists for this type.",
      );
    }
    const row = await c.env.DB.prepare("SELECT * FROM listings WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    return c.json({ item: row ? mapListing(row) : null });
  },
);

const categoryInputSchema = categorySchema.omit({ id: true }).strict();
const cityInputSchema = citySchema.omit({ id: true }).strict();

app.get("/api/admin/categories", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM categories ORDER BY sort_order ASC, name ASC LIMIT 500",
  ).all<Record<string, unknown>>();
  return c.json({ items: results.map(mapCategory) });
});

app.post(
  "/api/admin/categories",
  bodyLimit({ maxSize: 64 * 1024 }),
  async (c) => {
    const parsed = categoryInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    const id = newId("cat");
    const now = nowIso();
    const d = parsed.data;
    try {
      await c.env.DB.prepare(
        `INSERT INTO categories (id, parent_id, listing_type, name, slug, description,
           sort_order, status, meta_title, meta_description, canonical_url, noindex, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          d.parentId ?? null,
          d.listingType ?? null,
          d.name,
          d.slug,
          d.description ?? null,
          d.sortOrder,
          d.status,
          d.metaTitle ?? null,
          d.metaDescription ?? null,
          d.canonicalUrl ?? null,
          d.noindex ? 1 : 0,
          now,
          now,
        )
        .run();
    } catch {
      return jsonError(c, 409, "conflict", "Category slug already exists.");
    }
    return c.json({ id }, 201);
  },
);

app.get("/api/admin/cities", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM cities ORDER BY province ASC, name ASC LIMIT 500",
  ).all<Record<string, unknown>>();
  return c.json({ items: results.map(mapCity) });
});

app.post("/api/admin/cities", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
  const parsed = cityInputSchema.safeParse(await readJson(c.req.raw));
  if (!parsed.success) {
    return c.json({ error: "invalid_input", issues: parsed.error.issues }, 400);
  }
  const id = newId("cty");
  const now = nowIso();
  const d = parsed.data;
  try {
    await c.env.DB.prepare(
      `INSERT INTO cities (id, province, name, slug, description, status,
         meta_title, meta_description, canonical_url, noindex, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        d.province,
        d.name,
        d.slug,
        d.description ?? null,
        d.status,
        d.metaTitle ?? null,
        d.metaDescription ?? null,
        d.canonicalUrl ?? null,
        d.noindex ? 1 : 0,
        now,
        now,
      )
      .run();
  } catch {
    return jsonError(c, 409, "conflict", "City slug already exists.");
  }
  return c.json({ id }, 201);
});


async function articleSlugState(
  db: Env["DB"],
  slug: string,
  excludeId?: string,
): Promise<{ available: boolean; suggestion: string }> {
  const { results } = await db
    .prepare(
      "SELECT slug FROM articles WHERE (slug = ? OR slug LIKE ?) AND (? IS NULL OR id <> ?)",
    )
    .bind(slug, `${slug}-%`, excludeId ?? null, excludeId ?? null)
    .all<{ slug: string }>();
  const taken = results.map((r) => r.slug);
  return { available: !taken.includes(slug), suggestion: uniqueSlug(slug, taken) };
}

function articleSlugConflict(c: { json: (b: unknown, s: number) => Response }, suggestion: string) {
  return c.json(
    {
      error: "slug_conflict",
      message: `این اسلاگ قبلاً برای مقاله دیگری استفاده شده است. اسلاگ آزاد پیشنهادی: ${suggestion}`,
      suggestion,
    },
    409,
  );
}

app.get("/api/admin/articles/slug-check", async (c) => {
  const parsed = slugSchema.safeParse(c.req.query("slug") ?? "");
  if (!parsed.success)
    return jsonError(c, 400, "invalid_input", "اسلاگ باید فقط حروف کوچک انگلیسی، عدد و خط تیره داشته باشد.");
  const state = await articleSlugState(c.env.DB, parsed.data, c.req.query("excludeId") || undefined);
  return c.json({ slug: parsed.data, ...state });
});


function normalizedArticleCategoryIds(d: { categoryId?: string | null | undefined; categoryIds?: string[] | undefined }): string[] {
  return [...new Set([...(d.categoryIds ?? []), ...(d.categoryId ? [d.categoryId] : [])])].slice(0, 20);
}

async function articleCategoriesExist(db: Env["DB"], ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const marks = ids.map(() => "?").join(", ");
  const row = await db.prepare(`SELECT COUNT(*) AS count FROM categories WHERE id IN (${marks})`).bind(...ids).first<{count:number}>();
  return Number(row?.count ?? 0) === ids.length;
}

async function attachArticleCategories(db: Env["DB"], articles: ReturnType<typeof mapArticle>[]) {
  if (!articles.length) return articles;
  try {
    const { results } = await db.prepare(
      "SELECT article_id, category_id FROM article_categories ORDER BY sort_order ASC, category_id ASC",
    ).all<Record<string, unknown>>();
    const by = new Map<string, string[]>();
    for (const r of results) {
      const articleId = String(r.article_id);
      const list = by.get(articleId) ?? [];
      list.push(String(r.category_id));
      by.set(articleId, list);
    }
    return articles.map((a) => {
      const categoryIds = by.get(a.id) ?? a.categoryIds ?? [];
      return { ...a, categoryIds, categoryId: categoryIds[0] ?? a.categoryId ?? null };
    });
  } catch (error) {
    if (isMissingTable(error, "article_categories")) return articles;
    throw error;
  }
}

async function replaceArticleCategories(db: Env["DB"], articleId: string, categoryIds: string[]) {
  try {
    const now = nowIso();
    await db.batch([
      db.prepare("DELETE FROM article_categories WHERE article_id=?").bind(articleId),
      ...categoryIds.map((categoryId, i) =>
        db.prepare(
          "INSERT INTO article_categories (article_id, category_id, sort_order, created_at) VALUES (?,?,?,?)",
        ).bind(articleId, categoryId, i, now),
      ),
    ]);
  } catch (error) {
    // Before migration 0013 the legacy category_id column still carries the
    // first category, so article saving must not break during rollout.
    if (!String(error).includes("article_categories")) throw error;
  }
}

async function attachArticleFaqs(db: Env["DB"], articles: ReturnType<typeof mapArticle>[]) {
  if (!articles.length) return articles;
  try {
    const { results } = await db.prepare("SELECT * FROM article_faqs ORDER BY sort_order ASC, id ASC").all<Record<string, unknown>>();
    const by = new Map<string, typeof articles[number]["faqs"]>();
    for (const r of results) { const k=String(r.article_id); const a=by.get(k)??[]; a.push({id:String(r.id),question:String(r.question),answer:String(r.answer),sortOrder:Number(r.sort_order)}); by.set(k,a); }
    return articles.map(a=>({...a,faqs:by.get(a.id)??[]}));
  } catch (error) {
    if (isMissingTable(error, "article_faqs")) return articles;
    throw error;
  }
}
async function replaceArticleFaqs(db: Env["DB"], articleId: string, faqs: {question:string;answer:string}[]) {
  const now=nowIso(); const stmts=[db.prepare("DELETE FROM article_faqs WHERE article_id=?").bind(articleId),
    ...faqs.map((f,i)=>db.prepare("INSERT INTO article_faqs (id,article_id,question,answer,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(newId("faq"),articleId,f.question,f.answer,i,now,now))];
  await db.batch(stmts);
}
app.get("/api/admin/articles", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM articles ORDER BY updated_at DESC, id DESC LIMIT 100",
  ).all<Record<string, unknown>>();
  return c.json({ items: await attachArticleCategories(c.env.DB, await attachArticleFaqs(c.env.DB, results.map(mapArticle))) });
});

app.post(
  "/api/admin/articles",
  bodyLimit({ maxSize: 512 * 1024 }),
  async (c) => {
    const parsed = articleInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    const id = newId("art");
    const now = nowIso();
    const d = parsed.data;
    const categoryIds = normalizedArticleCategoryIds(d);
    if (!(await articleCategoriesExist(c.env.DB, categoryIds))) {
      return jsonError(c, 400, "invalid_input", "یکی از دسته‌بندی‌های انتخاب‌شده وجود ندارد.");
    }
    try {
      await c.env.DB.prepare(
        `INSERT INTO articles (id, title, slug, excerpt, body, body_format, cover_media_id,
           category_id, author, status, meta_title, meta_description, canonical_url, noindex, source_type,
           source_url, created_at, updated_at, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          d.title,
          d.slug,
          d.excerpt,
          d.bodyFormat === "html" ? sanitizeArticleHtml(d.body) : d.body,
          d.bodyFormat,
          d.coverMediaId ?? null,
          categoryIds[0] ?? null,
          d.author,
          d.status,
          d.metaTitle ?? null,
          d.metaDescription ?? null,
          d.canonicalUrl ?? null,
          d.noindex ? 1 : 0,
          d.sourceType,
          d.sourceUrl ?? null,
          now,
          now,
          d.status === "published" ? now : null,
        )
        .run();
    } catch (error) {
      const state = await articleSlugState(c.env.DB, d.slug);
      if (!state.available) return articleSlugConflict(c, state.suggestion);
      console.error(JSON.stringify({event:"article_create_failed",errorName:error instanceof Error?error.name:"UnknownError"}));
      return jsonError(c,500,"server_error","ذخیره مقاله انجام نشد. دوباره تلاش کنید.");
    }
    await replaceArticleCategories(c.env.DB, id, categoryIds);
    await replaceArticleFaqs(c.env.DB, id, d.faqs);
    return c.json({ id }, 201);
  },
);

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

app.post(
  "/api/admin/media",
  bodyLimit({ maxSize: MAX_MEDIA_BYTES + 1024 }),
  async (c) => {
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) {
      return jsonError(c, 400, "invalid_input", "A file field is required.");
    }
    if (file.size === 0 || file.size > MAX_MEDIA_BYTES) {
      return jsonError(
        c,
        413,
        "too_large",
        "Image must be between 1 byte and 8 MB.",
      );
    }
    // Validate the actual file signature, not just the browser-provided
    // MIME type, and require the two to agree. The detected type decides
    // the stored extension and content type; the original filename is
    // never used as a storage key.
    // 64 bytes covers the ftyp box including compatible brands.
    const header = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    const detected = detectImageType(header);
    if (!detected || detected.mimeType !== file.type) {
      return jsonError(
        c,
        415,
        "unsupported_media",
        "Only JPEG, PNG, WebP and AVIF images are allowed.",
      );
    }
    const headerBytes = new Uint8Array(
      await file.slice(0, 64 * 1024).arrayBuffer(),
    );
    if (
      !dimensionsWithinLimits(imageDimensions(headerBytes, detected.mimeType))
    ) {
      return jsonError(
        c,
        415,
        "unsupported_media",
        "Image dimensions are missing or exceed the allowed limits.",
      );
    }
    { const gate = rateLimitGate(c, await consumeRateLimit(
        c.env.DB,
        "media-upload",
        c.get("adminUser").id,
        60,
        60 * 60,
      ), "Too many uploads. Try later."); if (gate) return gate; }
    const altTextRaw = form?.get("altText");
    const altText =
      typeof altTextRaw === "string" ? altTextRaw.trim().slice(0, 300) : null;
    const resolved = storageOrError(c);
    if ("response" in resolved) return resolved.response;
    const storage = resolved.storage;
    const id = newId("med");
    const storageKey = `media/${id}.${detected.extension}`;
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    // AVIF structure is never rewritten, so EXIF/XMP-bearing AVIF is
    // rejected instead of stripped; unparseable AVIF fails closed.
    if (detected.mimeType === "image/avif") {
      const finding = avifSensitiveMetadata(fileBytes);
      if (finding === "exif" || finding === "xmp") {
        return jsonError(
          c,
          415,
          "unsupported_media",
          "AVIF images with EXIF/XMP metadata are not accepted. Re-export the image without metadata or upload it as WebP.",
        );
      }
      if (finding === "malformed") {
        return jsonError(
          c,
          415,
          "unsupported_media",
          "AVIF file structure could not be verified. Re-export the image or upload it as WebP.",
        );
      }
    }
    const cleanBytes = stripImageMetadata(fileBytes, detected.mimeType);
    try {
      await storage.put(
        storageKey,
        new Blob([cleanBytes as BlobPart]).stream(),
        detected.mimeType,
      );
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "media_upload_storage_failed",
          provider: storage.provider,
          errorName: error instanceof Error ? error.name : "UnknownError",
          storageStatus:
            error instanceof StorageError ? error.status : undefined,
        }),
      );
      return jsonError(
        c,
        502,
        "storage_error",
        "Image storage failed. Nothing was saved.",
      );
    }
    const now = nowIso();
    try {
      await c.env.DB.prepare(
        `INSERT INTO media (id, storage_key, filename, mime_type, size_bytes, alt_text, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          storageKey,
          `${id}.${detected.extension}`,
          detected.mimeType,
          cleanBytes.length,
          altText,
          c.get("adminUser").id,
          now,
        )
        .run();
    } catch {
      // Metadata failed after the object was stored: remove the object so
      // no orphaned file is left behind in storage.
      await storage.delete(storageKey).catch(() => undefined);
      return jsonError(
        c,
        500,
        "metadata_error",
        "Image metadata could not be saved. The uploaded file was removed.",
      );
    }
    return c.json(
      {
        item: {
          id,
          storageKey,
          filename: `${id}.${detected.extension}`,
          mimeType: detected.mimeType,
          sizeBytes: file.size,
          altText,
          createdAt: now,
        },
      },
      201,
    );
  },
);

app.get("/api/admin/redirects", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM redirects ORDER BY from_path ASC LIMIT 1000",
  ).all<Record<string, unknown>>();
  return c.json({ items: results.map(mapRedirect) });
});

app.post(
  "/api/admin/redirects",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = redirectInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    const id = newId("red");
    try {
      await c.env.DB.prepare(
        "INSERT INTO redirects (id, from_path, to_path, status_code, created_at) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(
          id,
          parsed.data.fromPath,
          parsed.data.toPath,
          parsed.data.statusCode,
          nowIso(),
        )
        .run();
    } catch {
      return jsonError(c, 409, "conflict", "Redirect source already exists.");
    }
    return c.json({ id }, 201);
  },
);

// --- CMS update/delete endpoints (session-protected by /api/admin/*) ---

async function updateRow(
  c: { env: Env; req: { param: (n: string) => string } },
  table: string,
  assignments: string,
  values: unknown[],
): Promise<boolean> {
  const result = await c.env.DB.prepare(
    `UPDATE ${table} SET ${assignments}, updated_at = ? WHERE id = ?`,
  )
    .bind(...values, nowIso(), c.req.param("id"))
    .run();
  return (result.meta.changes ?? 0) > 0;
}

app.get("/api/admin/search-synonyms", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM search_synonyms ORDER BY term ASC LIMIT 1000",
  ).all<Record<string, unknown>>();
  return c.json({ items: results.map(mapSearchSynonym) });
});

app.post(
  "/api/admin/search-synonyms",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = searchSynonymInputSchema.safeParse(
      await readJson(c.req.raw),
    );
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    const id = newId("syn");
    try {
      await c.env.DB.prepare(
        "INSERT INTO search_synonyms (id, term, synonyms_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(
          id,
          parsed.data.term,
          JSON.stringify(parsed.data.synonyms),
          nowIso(),
          nowIso(),
        )
        .run();
    } catch {
      return jsonError(c, 409, "conflict", "Synonym term already exists.");
    }
    return c.json({ id }, 201);
  },
);

app.put(
  "/api/admin/search-synonyms/:id",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = searchSynonymInputSchema.safeParse(
      await readJson(c.req.raw),
    );
    if (!parsed.success) {
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    }
    try {
      const ok = await updateRow(
        c,
        "search_synonyms",
        "term = ?, synonyms_json = ?",
        [parsed.data.term, JSON.stringify(parsed.data.synonyms)],
      );
      if (!ok) return jsonError(c, 404, "not_found", "Synonym not found.");
    } catch {
      return jsonError(c, 409, "conflict", "Synonym term already exists.");
    }
    return c.json({ ok: true });
  },
);

app.delete("/api/admin/search-synonyms/:id", async (c) => {
  const result = await c.env.DB.prepare(
    "DELETE FROM search_synonyms WHERE id = ?",
  )
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes)
    return jsonError(c, 404, "not_found", "Synonym not found.");
  return c.json({ ok: true });
});

app.put(
  "/api/admin/categories/:id",
  bodyLimit({ maxSize: 64 * 1024 }),
  async (c) => {
    const parsed = categoryInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success)
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    const d = parsed.data;
    try {
      const ok = await updateRow(
        c,
        "categories",
        "parent_id = ?, listing_type = ?, name = ?, slug = ?, description = ?, sort_order = ?, status = ?, meta_title = ?, meta_description = ?, canonical_url = ?, noindex = ?",
        [
          d.parentId ?? null,
          d.listingType ?? null,
          d.name,
          d.slug,
          d.description ?? null,
          d.sortOrder,
          d.status,
          d.metaTitle ?? null,
          d.metaDescription ?? null,
          d.canonicalUrl ?? null,
          d.noindex ? 1 : 0,
        ],
      );
      if (!ok) return jsonError(c, 404, "not_found", "Category not found.");
    } catch {
      return jsonError(c, 409, "conflict", "Category slug already exists.");
    }
    return c.json({ ok: true });
  },
);

app.delete("/api/admin/categories/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM categories WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes)
    return jsonError(c, 404, "not_found", "Category not found.");
  return c.json({ ok: true });
});

app.put(
  "/api/admin/cities/:id",
  bodyLimit({ maxSize: 64 * 1024 }),
  async (c) => {
    const parsed = cityInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success)
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    const d = parsed.data;
    try {
      const ok = await updateRow(
        c,
        "cities",
        "province = ?, name = ?, slug = ?, description = ?, status = ?, meta_title = ?, meta_description = ?, canonical_url = ?, noindex = ?",
        [
          d.province,
          d.name,
          d.slug,
          d.description ?? null,
          d.status,
          d.metaTitle ?? null,
          d.metaDescription ?? null,
          d.canonicalUrl ?? null,
          d.noindex ? 1 : 0,
        ],
      );
      if (!ok) return jsonError(c, 404, "not_found", "City not found.");
    } catch {
      return jsonError(c, 409, "conflict", "City slug already exists.");
    }
    return c.json({ ok: true });
  },
);

app.delete("/api/admin/cities/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM cities WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes)
    return jsonError(c, 404, "not_found", "City not found.");
  return c.json({ ok: true });
});

app.put(
  "/api/admin/articles/:id",
  bodyLimit({ maxSize: 512 * 1024 }),
  async (c) => {
    const parsed = articleInputSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success)
      return c.json(
        { error: "invalid_input", issues: parsed.error.issues },
        400,
      );
    const d = parsed.data;
    const categoryIds = normalizedArticleCategoryIds(d);
    if (!(await articleCategoriesExist(c.env.DB, categoryIds))) {
      return jsonError(c, 400, "invalid_input", "یکی از دسته‌بندی‌های انتخاب‌شده وجود ندارد.");
    }
    try {
      const ok = await updateRow(
        c,
        "articles",
        "title = ?, slug = ?, excerpt = ?, body = ?, body_format = ?, cover_media_id = ?, category_id = ?, author = ?, status = ?, published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN ? ELSE published_at END, meta_title = ?, meta_description = ?, canonical_url = ?, noindex = ?, source_type = ?, source_url = ?",
        [
          d.title,
          d.slug,
          d.excerpt,
          d.bodyFormat === "html" ? sanitizeArticleHtml(d.body) : d.body,
          d.bodyFormat,
          d.coverMediaId ?? null,
          categoryIds[0] ?? null,
          d.author,
          d.status,
          d.status,
          nowIso(),
          d.metaTitle ?? null,
          d.metaDescription ?? null,
          d.canonicalUrl ?? null,
          d.noindex ? 1 : 0,
          d.sourceType,
          d.sourceUrl ?? null,
        ],
      );
      if (!ok) return jsonError(c, 404, "not_found", "Article not found.");
      await replaceArticleCategories(c.env.DB, c.req.param("id"), categoryIds);
      await replaceArticleFaqs(c.env.DB, c.req.param("id"), d.faqs);
    } catch (error) {
      const state = await articleSlugState(c.env.DB, d.slug, c.req.param("id"));
      if (!state.available) return articleSlugConflict(c, state.suggestion);
      console.error(JSON.stringify({event:"article_update_failed",errorName:error instanceof Error?error.name:"UnknownError"}));
      return jsonError(c,500,"server_error","ذخیره مقاله انجام نشد. دوباره تلاش کنید.");
    }
    return c.json({ ok: true });
  },
);

app.delete("/api/admin/articles/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM articles WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes)
    return jsonError(c, 404, "not_found", "Article not found.");
  return c.json({ ok: true });
});

app.delete("/api/admin/listings/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM listings WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes)
    return jsonError(c, 404, "not_found", "Listing not found.");
  return c.json({ ok: true });
});

app.delete("/api/admin/redirects/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM redirects WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes)
    return jsonError(c, 404, "not_found", "Redirect not found.");
  return c.json({ ok: true });
});

app.get("/api/admin/media", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM media ORDER BY created_at DESC LIMIT 500",
  ).all<Record<string, unknown>>();
  return c.json({ items: results.map(mapMedia) });
});

app.get("/api/admin/media/:id/file", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM media WHERE id = ?")
    .bind(c.req.param("id"))
    .first<Record<string, unknown>>();
  if (!row) return jsonError(c, 404, "not_found", "Media not found.");
  const resolved = storageOrError(c);
  if ("response" in resolved) return resolved.response;
  const object = await resolved.storage
    .get(rowStorageKey(row))
    .catch(() => null);
  if (!object) return jsonError(c, 404, "not_found", "Media file not found.");
  return new Response(object.body as BodyInit, {
    headers: {
      "content-type": [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/avif",
      ].includes(String(row.mime_type))
        ? String(row.mime_type)
        : "application/octet-stream",
      "cache-control": "private, no-store",
      "content-disposition": "inline",
    },
  });
});

const mediaAltSchema = z.strictObject({
  altText: z.string().trim().max(300).nullable(),
});

app.put(
  "/api/admin/media/:id",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = mediaAltSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid alt text.");
    }
    const result = await c.env.DB.prepare(
      "UPDATE media SET alt_text = ? WHERE id = ?",
    )
      .bind(parsed.data.altText, c.req.param("id"))
      .run();
    if (!result.meta.changes)
      return jsonError(c, 404, "not_found", "Media not found.");
    return c.json({ ok: true });
  },
);

app.delete("/api/admin/media/:id", async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT * FROM media WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) return jsonError(c, 404, "not_found", "Media not found.");
  // Never delete media still referenced by any listing or article,
  // published or draft.
  const refs = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM listings WHERE cover_media_id = ?) AS listings,
       (SELECT COUNT(*) FROM listings
         WHERE json_extract(attributes_json, '$.screenshotMediaId') = ?) AS screenshots,
       (SELECT COUNT(*) FROM articles WHERE cover_media_id = ?) AS articles`,
  )
    .bind(id, id, id)
    .first<{ listings: number; screenshots: number; articles: number }>();
  if (
    (refs?.listings ?? 0) > 0 ||
    (refs?.screenshots ?? 0) > 0 ||
    (refs?.articles ?? 0) > 0
  ) {
    return jsonError(
      c,
      409,
      "media_in_use",
      "This image is still used as a cover. Remove it from the content first.",
    );
  }
  const resolved = storageOrError(c);
  if ("response" in resolved) return resolved.response;
  try {
    await resolved.storage.delete(rowStorageKey(row));
  } catch {
    return jsonError(
      c,
      502,
      "storage_error",
      "Image storage delete failed. Nothing was removed.",
    );
  }
  await c.env.DB.prepare("DELETE FROM media WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

app.get("/api/admin/reviews", async (c) => {
  const status = c.req.query("status");
  if (status && !["pending", "approved", "rejected"].includes(status)) {
    return jsonError(c, 400, "invalid_input", "Invalid status filter.");
  }
  const statement = status
    ? c.env.DB.prepare(
        `SELECT r.*, u."name" AS author_name, u."email" AS author_email, l.name AS listing_name FROM reviews r JOIN "user" u ON u."id" = r.user_id
         JOIN listings l ON l.id = r.listing_id
         WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 200`,
      ).bind(status)
    : c.env.DB.prepare(
        `SELECT r.*, u."name" AS author_name, u."email" AS author_email, l.name AS listing_name FROM reviews r JOIN "user" u ON u."id" = r.user_id
         JOIN listings l ON l.id = r.listing_id
         ORDER BY r.created_at DESC LIMIT 200`,
      );
  const { results } = await statement.all<Record<string, unknown>>();
  return c.json({
    items: results.map((row) => ({
      ...mapReview(row),
      authorEmail: String(row.author_email ?? ""),
      listingName: String(row.listing_name ?? ""),
    })),
  });
});

const reviewModerationSchema = z.strictObject({
  status: z.enum(["pending", "approved", "rejected"]),
});

app.put(
  "/api/admin/reviews/:id",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = reviewModerationSchema.safeParse(await readJson(c.req.raw));
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid moderation status.");
    }
    const result = await c.env.DB.prepare(
      "UPDATE reviews SET status = ?, updated_at = ? WHERE id = ?",
    )
      .bind(parsed.data.status, nowIso(), c.req.param("id"))
      .run();
    if (!result.meta.changes) {
      return jsonError(c, 404, "not_found", "Review not found.");
    }
    return c.json({ ok: true, status: parsed.data.status });
  },
);

app.delete("/api/admin/reviews/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM reviews WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes) {
    return jsonError(c, 404, "not_found", "Review not found.");
  }
  return c.json({ ok: true });
});

const ARTICLE_COMMENT_ADMIN_SELECT = `SELECT c.*, u."name" AS author_name,
  u."email" AS author_email, u."image" AS author_image,
  a.title AS article_title, a.slug AS article_slug
  FROM article_comments c
  JOIN "user" u ON u."id" = c.user_id
  JOIN articles a ON a.id = c.article_id`;

function mapAdminArticleComment(row: Record<string, unknown>) {
  return {
    ...mapArticleComment(row),
    authorName: String(row.author_name ?? ""),
    authorEmail: String(row.author_email ?? ""),
    articleTitle: String(row.article_title ?? ""),
    articleSlug: String(row.article_slug ?? ""),
  };
}

app.get("/api/admin/article-comments", async (c) => {
  const status = c.req.query("status");
  if (status && !["pending", "approved", "rejected"].includes(status)) {
    return jsonError(c, 400, "invalid_input", "Invalid status filter.");
  }
  try {
    const statement = status
      ? c.env.DB.prepare(
          `${ARTICLE_COMMENT_ADMIN_SELECT}
           WHERE c.status = ? ORDER BY c.created_at DESC LIMIT 200`,
        ).bind(status)
      : c.env.DB.prepare(
          `${ARTICLE_COMMENT_ADMIN_SELECT}
           ORDER BY c.created_at DESC LIMIT 200`,
        );
    const { results } = await statement.all<Record<string, unknown>>();
    return c.json({ items: results.map(mapAdminArticleComment) });
  } catch (error) {
    // Pre-migration deploy: show an empty moderation list, not an error.
    if (isMissingArticleCommentsTable(error)) return c.json({ items: [] });
    throw error;
  }
});

app.put(
  "/api/admin/article-comments/:id",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = articleCommentModerationSchema.safeParse(
      await readJson(c.req.raw),
    );
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid moderation payload.");
    }
    const assignments: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.status !== undefined) {
      assignments.push("status = ?");
      values.push(parsed.data.status);
    }
    if (parsed.data.adminReply !== undefined) {
      const reply = parsed.data.adminReply?.trim() || null;
      assignments.push("admin_reply = ?", "reply_at = ?");
      values.push(reply, reply ? nowIso() : null);
    }
    const result = await c.env.DB.prepare(
      `UPDATE article_comments SET ${assignments.join(", ")}, updated_at = ?
       WHERE id = ?`,
    )
      .bind(...values, nowIso(), c.req.param("id"))
      .run();
    if (!result.meta.changes) {
      return jsonError(c, 404, "not_found", "Comment not found.");
    }
    const row = await c.env.DB.prepare(
      `${ARTICLE_COMMENT_ADMIN_SELECT} WHERE c.id = ?`,
    )
      .bind(c.req.param("id"))
      .first<Record<string, unknown>>();
    return c.json({
      ok: true,
      item: row ? mapAdminArticleComment(row) : null,
    });
  },
);

app.delete("/api/admin/article-comments/:id", async (c) => {
  const result = await c.env.DB.prepare(
    "DELETE FROM article_comments WHERE id = ?",
  )
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes) {
    return jsonError(c, 404, "not_found", "Comment not found.");
  }
  return c.json({ ok: true });
});

// Tool Q&A moderation: same queue as article comments in the panel,
// with the source page (tool detail vs alternatives) on every row.
const TOOL_QA_ADMIN_SELECT = `SELECT q.*, u."name" AS author_name,
  u."email" AS author_email, u."image" AS author_image,
  l.name AS listing_name, l.slug AS listing_slug,
  p.body AS parent_body, p.display_name AS parent_display_name
  FROM tool_qa q
  JOIN "user" u ON u."id" = q.user_id
  JOIN listings l ON l.id = q.listing_id
  LEFT JOIN tool_qa p ON p.id = q.parent_id`;

function mapAdminToolQa(row: Record<string, unknown>) {
  return {
    ...mapToolQa(row),
    authorName: String(row.author_name ?? ""),
    authorEmail: String(row.author_email ?? ""),
    listingName: String(row.listing_name ?? ""),
    listingSlug: String(row.listing_slug ?? ""),
    parentBody: row.parent_body ? String(row.parent_body) : null,
    parentDisplayName: row.parent_display_name
      ? String(row.parent_display_name)
      : null,
  };
}

app.get("/api/admin/tool-qa", async (c) => {
  const status = c.req.query("status");
  if (status && !["pending", "approved", "rejected"].includes(status)) {
    return jsonError(c, 400, "invalid_input", "Invalid status filter.");
  }
  try {
    const statement = status
      ? c.env.DB.prepare(
          `${TOOL_QA_ADMIN_SELECT}
           WHERE q.status = ? ORDER BY q.created_at DESC LIMIT 200`,
        ).bind(status)
      : c.env.DB.prepare(
          `${TOOL_QA_ADMIN_SELECT} ORDER BY q.created_at DESC LIMIT 200`,
        );
    const { results } = await statement.all<Record<string, unknown>>();
    return c.json({ items: results.map(mapAdminToolQa) });
  } catch (error) {
    if (isMissingToolQaTable(error)) return c.json({ items: [] });
    throw error;
  }
});

app.put(
  "/api/admin/tool-qa/:id",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const parsed = toolQaModerationSchema.safeParse(
      await readJson(c.req.raw),
    );
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid moderation payload.");
    }
    const assignments: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.status !== undefined) {
      assignments.push("status = ?");
      values.push(parsed.data.status);
    }
    if (parsed.data.adminReply !== undefined) {
      assignments.push("admin_reply = ?", "admin_replied_at = ?");
      const reply = parsed.data.adminReply?.trim() || null;
      values.push(reply, reply ? nowIso() : null);
    }
    assignments.push("updated_at = ?");
    values.push(nowIso(), c.req.param("id"));
    let result;
    try {
      result = await c.env.DB.prepare(
        `UPDATE tool_qa SET ${assignments.join(", ")} WHERE id = ?`,
      )
        .bind(...values)
        .run();
    } catch (error) {
      // Pre-migration-0018 database: status-only moderation still works.
      if (!String(error).includes("admin_reply")) throw error;
      if (parsed.data.status === undefined) {
        return jsonError(c, 503, "migration_required", "Q&A replies need migration 0018.");
      }
      result = await c.env.DB.prepare(
        "UPDATE tool_qa SET status = ?, updated_at = ? WHERE id = ?",
      )
        .bind(parsed.data.status, nowIso(), c.req.param("id"))
        .run();
    }
    if (!result.meta.changes) {
      return jsonError(c, 404, "not_found", "Message not found.");
    }
    const row = await c.env.DB.prepare(
      `${TOOL_QA_ADMIN_SELECT} WHERE q.id = ?`,
    )
      .bind(c.req.param("id"))
      .first<Record<string, unknown>>();
    return c.json({ ok: true, item: row ? mapAdminToolQa(row) : null });
  },
);

app.delete("/api/admin/tool-qa/:id", async (c) => {
  const result = await c.env.DB.prepare("DELETE FROM tool_qa WHERE id = ?")
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes) {
    return jsonError(c, 404, "not_found", "Message not found.");
  }
  return c.json({ ok: true });
});

app.get("/api/admin/publish/history", async (c) => {
  await expireStalePublishRuns(c.env.DB);
  const { results } = await c.env.DB.prepare(
    "SELECT id, status, requested_at, finished_at, detail FROM publish_runs ORDER BY requested_at DESC LIMIT 50",
  ).all<Record<string, unknown>>();
  return c.json({
    items: results.map((row) => ({
      id: String(row.id),
      status: String(row.status),
      requestedAt: String(row.requested_at),
      finishedAt: row.finished_at ? String(row.finished_at) : null,
      detail: row.detail ? String(row.detail) : null,
    })),
  });
});

app.post("/api/admin/publish", async (c) => {
  { const gate = rateLimitGate(c, await consumeRateLimit(
      c.env.DB,
      "publish",
      c.get("adminUser").id,
      10,
      60 * 60,
    ), "Too many publish requests."); if (gate) return gate; }
  await expireStalePublishRuns(c.env.DB);
  const runId = newId("pub");
  const now = nowIso();
  // Atomic guard: migration 0004 adds a partial unique index allowing at
  // most one requested/in_progress run, so concurrent requests cannot both
  // insert. The loser gets a unique-constraint failure mapped to 409.
  try {
    await c.env.DB.prepare(
      "INSERT INTO publish_runs (id, status, requested_by, requested_at) VALUES (?, 'requested', ?, ?)",
    )
      .bind(runId, c.get("adminUser").id, now)
      .run();
  } catch (error) {
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      return jsonError(
        c,
        409,
        "publish_in_progress",
        "A publish run is already in progress.",
      );
    }
    throw error;
  }
  const dispatch = await dispatchPublish(c.env, runId);
  if (dispatch === "triggered") {
    await c.env.DB.prepare(
      "UPDATE publish_runs SET status = 'in_progress' WHERE id = ?",
    )
      .bind(runId)
      .run();
  } else {
    await c.env.DB.prepare(
      "UPDATE publish_runs SET status = 'failed', finished_at = ?, detail = ? WHERE id = ?",
    )
      .bind(
        nowIso(),
        dispatch === "failed"
          ? "GitHub dispatch failed"
          : "GitHub dispatch not configured: set GITHUB_ACTIONS_TOKEN secret",
        runId,
      )
      .run();
  }
  return c.json(
    {
      run: {
        id: runId,
        status:
          dispatch === "triggered" ? "in_progress" : "failed",
        requestedAt: now,
        finishedAt: null,
        detail: null,
      },
      dispatch,
    },
    202,
  );
});

// --- Internal, server-to-server only. Never anonymous. ---

app.use("/internal/*", async (c, next) => {
  const token = c.env.CONTENT_EXPORT_TOKEN;
  if (
    !token ||
    token.length < 32 ||
    !(await hasValidBearer(c.req.raw, token))
  ) {
    const withinLimit = await consumeRateLimit(
      c.env.DB,
      "internal-auth-failure",
      clientIp(c.req.raw),
      20,
      15 * 60,
    );
    securityEvent("internal_auth_rejected", {
      path: new URL(c.req.url).pathname,
    });
    if (withinLimit === "unavailable") {
      return jsonError(c, 503, "service_unavailable", "Service temporarily unavailable. Try later.");
    }
    if (withinLimit === "limited") {
      return jsonError(c, 429, "rate_limited", "Too many attempts. Try later.");
    }
    return jsonError(c, 401, "unauthorized", "Valid export token required.");
  }
  await next();
});

app.get("/internal/export/public", async (c) => {
  const limitRaw = Number(c.req.query("limit") ?? "500");
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.trunc(limitRaw), 1), 1000)
    : 500;
  const cursor = decodeCursor(c.req.query("cursor"));

  const listingsStatement = cursor
    ? c.env.DB.prepare(
        `SELECT * FROM listings WHERE status = 'published'
         AND (updated_at < ? OR (updated_at = ? AND id < ?))
         ORDER BY updated_at DESC, id DESC LIMIT ?`,
      ).bind(cursor.updatedAt, cursor.updatedAt, cursor.id, limit + 1)
    : c.env.DB.prepare(
        `SELECT * FROM listings WHERE status = 'published'
         ORDER BY updated_at DESC, id DESC LIMIT ?`,
      ).bind(limit + 1);

  const [categories, cities, articles, media, listings, redirects] =
    await Promise.all([
      c.env.DB.prepare(
        "SELECT * FROM categories WHERE status = 'published' ORDER BY sort_order ASC, name ASC",
      ).all<Record<string, unknown>>(),
      c.env.DB.prepare(
        "SELECT * FROM cities WHERE status = 'published' ORDER BY province ASC, name ASC",
      ).all<Record<string, unknown>>(),
      c.env.DB.prepare(
        "SELECT * FROM articles WHERE status = 'published' ORDER BY published_at DESC, id DESC",
      ).all<Record<string, unknown>>(),
      c.env.DB.prepare(
        `SELECT m.* FROM media m
       WHERE m.id IN (SELECT cover_media_id FROM listings WHERE status = 'published' AND cover_media_id IS NOT NULL)
          OR EXISTS (SELECT 1 FROM listings l WHERE l.status = 'published'
                     AND json_extract(l.attributes_json, '$.screenshotMediaId') = m.id)
          OR m.id IN (SELECT cover_media_id FROM articles WHERE status = 'published' AND cover_media_id IS NOT NULL)
          OR EXISTS (SELECT 1 FROM articles a WHERE a.status = 'published'
                     AND a.body LIKE '%/media/' || m.filename || '%')`,
      ).all<Record<string, unknown>>(),
      listingsStatement.all<Record<string, unknown>>(),
      c.env.DB.prepare("SELECT * FROM redirects ORDER BY from_path ASC").all<
        Record<string, unknown>
      >(),
    ]);

  const page = listings.results.slice(0, limit);
  const lastRow = page[page.length - 1];
  // Approved reviews for this page of listings only, so paginated exports
  // merge cleanly. Pending and rejected reviews never leave the API.
  const pageIds = page.map((row) => String(row.id));
  let reviewRows: Record<string, unknown>[] = [];
  let aggregateRows: Record<string, unknown>[] = [];
  if (pageIds.length > 0) {
    const marks = pageIds.map(() => "?").join(", ");
    const [reviewsResult, aggregatesResult] = await Promise.all([
      c.env.DB.prepare(
        `${REVIEW_SELECT} WHERE r.status = 'approved' AND r.listing_id IN (${marks})
         ORDER BY r.created_at DESC`,
      )
        .bind(...pageIds)
        .all<Record<string, unknown>>(),
      c.env.DB.prepare(
        `SELECT listing_id, AVG(rating) AS average_rating, COUNT(*) AS review_count
         FROM reviews WHERE status = 'approved' AND listing_id IN (${marks})
         GROUP BY listing_id`,
      )
        .bind(...pageIds)
        .all<Record<string, unknown>>(),
    ]);
    reviewRows = reviewsResult.results;
    aggregateRows = aggregatesResult.results;
  }
  const [
    toolProfiles,
    toolSources,
    toolAlternatives,
    articleTools,
    toolComparisons,
  ] = await Promise.all([
    c.env.DB.prepare(
      "SELECT p.* FROM tool_profiles p JOIN listings l ON l.id=p.listing_id WHERE l.status='published' AND l.type='tool'",
    )
      .all<Record<string, unknown>>()
      .catch(emptyResultsIfMissingTable("tool_profiles")),
    c.env.DB.prepare(
      "SELECT s.* FROM tool_sources s JOIN listings l ON l.id=s.listing_id WHERE s.status='published' AND l.status='published' AND l.type='tool'",
    )
      .all<Record<string, unknown>>()
      .catch(emptyResultsIfMissingTable("tool_sources")),
    c.env.DB.prepare(
      "SELECT a.* FROM tool_alternatives a JOIN listings t ON t.id=a.tool_id JOIN listings x ON x.id=a.alternative_tool_id WHERE a.status='published' AND t.status='published' AND x.status='published' AND t.type='tool' AND x.type='tool' ORDER BY a.sort_order",
    )
      .all<Record<string, unknown>>()
      .catch(emptyResultsIfMissingTable("tool_alternatives")),
    c.env.DB.prepare(
      "SELECT at.* FROM article_tools at JOIN articles ar ON ar.id=at.article_id JOIN listings l ON l.id=at.tool_id WHERE ar.status='published' AND l.status='published' AND l.type='tool' ORDER BY at.sort_order",
    )
      .all<Record<string, unknown>>()
      .catch(emptyResultsIfMissingTable("article_tools")),
    loadComparisons(c.env, true).catch((error: unknown) => {
      // Tolerate only a pre-migration comparisons schema.
      if (
        ["tool_comparisons", "tool_comparison_tools", "tool_comparison_criteria", "tool_comparison_values"].some(
          (table) => isMissingTable(error, table),
        )
      )
        return [];
      throw error;
    }),
  ]);
  const searchSynonyms = await c.env.DB.prepare(
    "SELECT * FROM search_synonyms ORDER BY term ASC",
  )
    .all<Record<string, unknown>>()
    .catch(emptyResultsIfMissingTable("search_synonyms"));
  // Approved article comments for published articles. Articles are
  // exported in full on every page (only listings paginate), so the
  // comments and aggregates are included in full on every page too;
  // the export script keeps the first page's copy. Pending and rejected
  // comments never leave the API. Tolerates a pre-0012 database so a
  // publish cannot break before the migration is applied.
  let articleCommentRows: Record<string, unknown>[] = [];
  let articleCommentAggregateRows: Record<string, unknown>[] = [];
  try {
    const [commentsResult, commentAggregatesResult] = await Promise.all([
      c.env.DB.prepare(
        `${ARTICLE_COMMENT_SELECT}
         JOIN articles a ON a.id = c.article_id
         WHERE c.status = 'approved' AND a.status = 'published'
         ORDER BY c.created_at DESC`,
      ).all<Record<string, unknown>>(),
      c.env.DB.prepare(
        `SELECT c.article_id, AVG(c.rating) AS average_rating,
                COUNT(*) AS comment_count
         FROM article_comments c
         JOIN articles a ON a.id = c.article_id
         WHERE c.status = 'approved' AND a.status = 'published'
         GROUP BY c.article_id`,
      ).all<Record<string, unknown>>(),
    ]);
    articleCommentRows = commentsResult.results;
    articleCommentAggregateRows = commentAggregatesResult.results;
  } catch (error) {
    if (!isMissingArticleCommentsTable(error)) throw error;
  }
  // Approved tool Q&A for published tools, same pre-migration tolerance.
  let toolQaRows: Record<string, unknown>[] = [];
  try {
    const { results } = await c.env.DB.prepare(
      `${TOOL_QA_SELECT}
       JOIN listings l ON l.id = q.listing_id
       WHERE q.status = 'approved' AND l.status = 'published' AND l.type = 'tool'
       ORDER BY q.created_at ASC`,
    ).all<Record<string, unknown>>();
    toolQaRows = results;
  } catch (error) {
    if (!isMissingToolQaTable(error)) throw error;
  }
  return c.json({
    schemaVersion: 1,
    generatedAt: nowIso(),
    categories: categories.results.map(mapCategory),
    cities: cities.results.map(mapCity),
    listings: page.map(mapListing),
    articles: await attachArticleCategories(c.env.DB, await attachArticleFaqs(c.env.DB, articles.results.map(mapArticle))),
    media: media.results.map(mapMedia),
    redirects: redirects.results.map(mapRedirect),
    reviews: reviewRows.map(mapReview),
    reviewAggregates: aggregateRows.map((row) => ({
      listingId: String(row.listing_id),
      averageRating: Math.round(Number(row.average_rating) * 10) / 10,
      reviewCount: Number(row.review_count),
    })),
    articleComments: articleCommentRows.map(mapArticleComment),
    articleCommentAggregates: articleCommentAggregateRows.map((row) => ({
      articleId: String(row.article_id),
      averageRating: Math.round(Number(row.average_rating) * 10) / 10,
      commentCount: Number(row.comment_count),
      reviewCount: Number(row.comment_count),
    })),
    toolQa: toolQaRows.map(mapToolQa),
    toolProfiles: toolProfiles.results.map(mapToolProfile),
    toolSources: toolSources.results.map(mapToolSource),
    toolAlternatives: toolAlternatives.results.map(mapToolAlternative),
    articleTools: articleTools.results.map(mapArticleTool),
    toolComparisons,
    searchSynonyms: searchSynonyms.results.map(mapSearchSynonym),
    pageSeoOverrides: await loadPageSeoOverrides(c.env),
    nextCursor:
      listings.results.length > limit && lastRow
        ? encodeCursor({
            updatedAt: String(lastRow.updated_at),
            id: String(lastRow.id),
          })
        : null,
  });
});

app.get("/internal/export/media/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM media WHERE id = ?")
    .bind(c.req.param("id"))
    .first<Record<string, unknown>>();
  if (!row) return jsonError(c, 404, "not_found", "Media not found.");
  const resolved = storageOrError(c);
  if ("response" in resolved) return resolved.response;
  const object = await resolved.storage
    .get(rowStorageKey(row))
    .catch(() => null);
  if (!object) return jsonError(c, 404, "not_found", "Media file not found.");
  return new Response(object.body as BodyInit, {
    headers: {
      "content-type": [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/avif",
      ].includes(String(row.mime_type))
        ? String(row.mime_type)
        : "application/octet-stream",
      "cache-control": "private, no-store",
    },
  });
});

const publishStatusSchema = z.strictObject({
  runId: z.string().min(1),
  status: z.enum(["succeeded", "failed"]),
  detail: z.string().max(500).optional(),
});

app.post(
  "/internal/publish-status",
  bodyLimit({ maxSize: 16 * 1024 }),
  async (c) => {
    const body = (await readJson(c.req.raw)) as Record<string, unknown> | null;
    if (!body || typeof body.runId !== "string" || body.runId.length === 0) {
      return jsonError(
        c,
        400,
        "run_id_required",
        "A publish runId is required; status updates are strictly ID-based.",
      );
    }
    const parsed = publishStatusSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, "invalid_input", "Invalid publish status.");
    }
    // Exact run tracking only: update this record and no other. There is
    // deliberately no fallback to the most recent unfinished run, which
    // would misattribute results when publishes are queued. Manual and
    // push-triggered workflow runs send no callback at all.
    const result = await c.env.DB.prepare(
      "UPDATE publish_runs SET status = ?, finished_at = ?, detail = ? WHERE id = ?",
    )
      .bind(
        parsed.data.status,
        nowIso(),
        parsed.data.detail ?? null,
        parsed.data.runId,
      )
      .run();
    if (!result.meta.changes) {
      return jsonError(
        c,
        404,
        "publish_run_not_found",
        "No publish run exists with that ID.",
      );
    }
    return c.json({ ok: true, runId: parsed.data.runId, updated: 1 });
  },
);

registerAgentRoutes(app);
registerMcpRoutes(app);

app.notFound((c) => {
  // Unknown API/internal paths return JSON, never the admin SPA HTML.
  return jsonError(c, 404, "not_found", "Endpoint not found.");
});

app.onError((error, c) => {
  securityEvent("api_error", {
    errorName: error instanceof Error ? error.name : "UnknownError",
    path: new URL(c.req.url).pathname,
  });
  return jsonError(c, 500, "internal_error", "Unexpected server error.");
});

export { app };
export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
    app.fetch(request, env, ctx),
  // Daily cron (wrangler triggers): bounded cleanup of expired
  // rate-limit rows only; active windows are never deleted.
  scheduled: async (_event: ScheduledEvent, env: Env) => {
    let deleted = 0;
    for (let batch = 0; batch < 20; batch += 1) {
      const changes = await cleanupExpiredRateLimits(env.DB);
      deleted += changes;
      if (changes < 500) break;
    }
    securityEvent("rate_limit_cleanup", { deleted });
  },
};

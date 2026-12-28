/** Constant-time string comparison via SHA-256 digests. */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length > 0 ? token : null;
}

export async function hasValidBearer(
  request: Request,
  expected: string | undefined,
): Promise<boolean> {
  if (!expected) return false;
  const provided = bearerToken(request);
  if (!provided) return false;
  return timingSafeEqual(provided, expected);
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Resource IDs are server-generated; reject anything else early. */
export function isValidResourceId(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function isJsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return /^application\/json(?:\s*;.*)?$/i.test(type.trim());
}

/**
 * CSRF defense for cookie-authenticated mutations. Browsers always send
 * Origin on cross-origin and same-origin POST/PUT/DELETE fetches; when it
 * is present it must be an explicitly allowed origin. Sec-Fetch-Site is a
 * second signal. Requests without Origin (non-browser clients, tests)
 * still need a valid session or bearer token, so they are not blocked here.
 */
export function isAllowedMutationOrigin(
  request: Request,
  allowedOrigins: (string | null)[],
): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    const origin = request.headers.get("origin");
    if (!origin || !allowedOrigins.includes(origin)) return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return allowedOrigins.includes(origin);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export type RateLimitResult = "allowed" | "limited" | "unavailable";

/**
 * Fixed-window rate limit in D1 (migration 0007). Keys are hashed before
 * storage so IPs and user IDs are not kept in plain text. Fail-closed:
 * a D1 failure returns "unavailable" and callers answer 503, never
 * permission to proceed.
 */
export async function consumeRateLimit(
  db: D1Database,
  bucket: string,
  subject: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(nowSeconds / windowSeconds) * windowSeconds;
  const key = await sha256Hex(`${bucket}:${subject}:${windowStart}`);
  try {
    const row = await db
      .prepare(
        `INSERT INTO security_rate_limits (key, count, window_start, expires_at)
         VALUES (?, 1, ?, ?)
         ON CONFLICT(key) DO UPDATE SET count = count + 1
         RETURNING count`,
      )
      .bind(key, windowStart, windowStart + windowSeconds)
      .first<{ count: number }>();
    if (!row) {
      securityEvent("rate_limit_unavailable", { bucket });
      return "unavailable";
    }
    return row.count <= limit ? "allowed" : "limited";
  } catch {
    securityEvent("rate_limit_unavailable", { bucket });
    return "unavailable";
  }
}

/**
 * Delete expired rate-limit rows in bounded batches. Active rows
 * (expires_at in the future) are never touched. Run from the daily
 * Worker cron; safe to run any time.
 */
export async function cleanupExpiredRateLimits(
  db: D1Database,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  batchSize: number = 500,
): Promise<number> {
  const result = await db
    .prepare(
      `DELETE FROM security_rate_limits
       WHERE key IN (
         SELECT key FROM security_rate_limits
         WHERE expires_at <= ? LIMIT ?
       )`,
    )
    .bind(nowSeconds, batchSize)
    .run();
  return result.meta?.changes ?? 0;
}

export function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

/** Structured security event log. Never pass secrets or personal data. */
export function securityEvent(
  event: string,
  fields: Record<string, string | number | boolean | undefined> = {},
): void {
  console.log(JSON.stringify({ event, ...fields }));
}

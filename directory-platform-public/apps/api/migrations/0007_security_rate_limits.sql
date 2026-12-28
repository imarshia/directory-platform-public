-- Security hardening: persistent rate limiting.
-- Better Auth database rate-limit storage (auth.ts storage: "database").
CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "count" INTEGER NOT NULL,
  "lastRequest" INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_last_request ON "rateLimit"("lastRequest");

-- Application fixed-window limits (setup, internal auth failures, review
-- writes, media uploads, publish). Keys are SHA-256 hashes, never raw IPs.
CREATE TABLE IF NOT EXISTS security_rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_rate_limits_expires
  ON security_rate_limits(expires_at);

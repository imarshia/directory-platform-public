# Security

## Authentication

- Better Auth with email/password on D1 (built-in Kysely SQLite adapter),
  verified against the current Better Auth Cloudflare and database guides.
- Email/password registration is disabled (`disableSignUp: true`). Public
  users can only sign in with Google, and only when the separate
  `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` Worker secrets are set. They
  receive role `user`; every `/api/admin/*` route requires role `admin`
  checked server-side from the database. Role is never client-settable.
- Reviews are moderated: create/edit lands as `pending`, only approved
  reviews are public or exported, one review per user per listing, basic
  per-user write rate limit. Credentialed CORS is pinned to the single
  `PUBLIC_SITE_URL` origin.
- The first admin is created once through `POST /api/setup/admin`, guarded by
  the `SETUP_TOKEN` Worker secret and by a check that no user exists yet.
  Delete `SETUP_TOKEN` immediately after setup.
- Passwords are hashed by Better Auth (`hashPassword` for the seeded admin);
  plaintext passwords are never stored or logged.
- Secure cookies, 7-day sessions with daily refresh, logout through
  `/api/auth/sign-out`.
- Login rate limiting is enabled, keyed by `CF-Connecting-IP` (Workers do
  not provide `X-Forwarded-For`): 5 sign-in attempts per minute.
- Every `/api/admin/*` operation checks the session server-side. Hiding UI
  is never treated as authorization.
- `nodejs_compat` is enabled for Better Auth's Node API usage.

After the first deploy, verify the auth schema against the installed Better
Auth version:

```bash
npx auth@latest check schema
```

## Authorization and input handling

- All admin inputs are validated with Zod schemas from `packages/shared`.
- D1 queries are parameterized; user input is never interpolated into SQL.
- Request body size limits are set per route.
- No CORS middleware: the admin SPA is same-origin and the export endpoint
  is server-to-server. Wildcard CORS is deliberately absent.
- Security headers are set on API responses and, through `_headers` files,
  on public and admin static assets. The admin app also sends
  `X-Robots-Tag: noindex` and a `noindex` meta tag. `robots.txt` and route
  guards are not treated as security controls.

## Export endpoint

- `GET /internal/export/public` and `/internal/export/media/:id` require the
  dedicated `CONTENT_EXPORT_TOKEN` bearer secret, compared in constant time.
- Only published content and its cover media are exported. Drafts, archived
  items, and admin data never leave the Cloudflare account through this endpoint.
- The same token authorizes `POST /internal/publish-status` from GitHub
  Actions. Rotate it by updating the Worker secret and the GitHub secret
  together.

## Uploads

- Admin-only. JPEG, PNG, WebP, and AVIF only, maximum 8 MB.
- The actual file signature (magic bytes) is validated and must agree with
  the declared MIME type; the detected type decides the stored extension
  and content type. Disguised files (for example SVG or HTML sent as PNG)
  are rejected.
- Storage keys are randomized (`media/<id>.<ext>`); client filenames are not
  trusted or reused.
- Uploads go to a Google Drive (app-owned files) over the Drive API with
  an OAuth refresh token from Worker secrets only. If the D1 metadata insert fails
  after the object is stored, the object is deleted again so no orphaned
  file remains. If the upload itself fails, no metadata is written.
- Public delivery copies published media into the static build, so the
  admin Worker does not serve visitor image traffic.

## Secrets

- Worker secrets: `BETTER_AUTH_SECRET`, `CONTENT_EXPORT_TOKEN`,
  `SETUP_TOKEN` (temporary), `GITHUB_ACTIONS_TOKEN`,
  `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`,
  `GOOGLE_DRIVE_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID (optional, unused)`.
- GitHub secrets are listed in `DEPLOYMENT.md`. Public and admin Cloudflare
  tokens are separate and minimum-scope.
- No secret is committed, printed in logs, or sent to the browser. Local
  values go in `apps/api/.dev.vars` and `.env`, both git-ignored.
- The GitHub dispatch token is a fine-grained token limited to this
  repository.

## Logging

- API errors log a short message only. Passwords, session tokens, export
  tokens, and API keys are never logged.

## Hardening pass 2026-12-26

- Rate limiting is fail-closed: if the D1 rate-limit check cannot run,
  write endpoints answer 503 `service_unavailable` (no internal detail),
  never permission to proceed. Normal excess stays 429. Covered:
  setup, reviews, article comments and captcha, newsletter, media
  upload, publish, internal export auth failures.
- Expired `security_rate_limits` rows are deleted by a daily Worker
  cron (`17 3 * * *` UTC, bounded 500-row batches, active windows
  never touched). The cron only exists after the next approved
  Deploy Admin; until then rows accumulate harmlessly.
- GitHub Actions are pinned to full commit SHAs (v4 tags verified
  2026-12-26). All workflows keep `permissions: contents: read`; no
  `pull_request_target` anywhere; deployment secrets stay in the
  manual deploy/publish/backup workflows only.
- Uploaded JPEG/PNG/WebP images get lossless container-level metadata
  stripping before storage (EXIF/XMP/text chunks removed, format and
  quality preserved). AVIF metadata is not stripped; export AVIF
  without metadata before upload.
- Admin auth: Better Auth, sign-up disabled, 12+ char passwords,
  7-day sessions with daily renewal, secure HttpOnly cookies
  (SameSite=None only because the public site is cross-origin; origin
  checks guard CSRF), D1-backed login rate limit (5/min on email
  sign-in). MFA/passkeys are an owner decision, not implemented:
  enabling TOTP for the single admin is the least disruptive option
  when wanted, with recovery codes stored offline first.

## Backup restore test procedure (never over production)

1. Download the latest `directory-backup-*` artifact from Actions and
   verify `sha256sum -c SHA256SUMS.txt`.
2. Create a disposable local D1: `wrangler d1 create directory-restore-test`
   in a scratch account, or use a local Miniflare D1.
3. Import: `wrangler d1 execute directory-restore-test --remote --file directory-db.sql`
   (or `--local` for Miniflare).
4. Sanity-check row counts for users, articles, media and comments,
   then delete the disposable database.
5. Record the date and result here. Until a restore test succeeds,
   backup recovery is unverified.

Backups contain personal data (user emails, pending comments). The
repository must stay private; artifacts expire after 90 days, so keep
an offline copy.

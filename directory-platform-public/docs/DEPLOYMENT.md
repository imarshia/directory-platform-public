# Deployment

## GitHub repository secrets

Set these in the repository settings. Never commit real values and never
paste them into chat.

| Secret                  | Used by        | Notes                                                                    |
| ----------------------- | -------------- | ------------------------------------------------------------------------ |
| `CF_PUBLIC_ACCOUNT_ID`  | publish-public | the Cloudflare account ID                                                             |
| `CF_PUBLIC_API_TOKEN`   | publish-public | the Cloudflare account token, Workers Scripts edit only                               |
| `CF_ADMIN_ACCOUNT_ID`   | deploy-admin   | the Cloudflare account ID                                                             |
| `CF_ADMIN_API_TOKEN`    | deploy-admin   | the Cloudflare account token, Workers Scripts + D1 edit                               |
| `ADMIN_EXPORT_BASE_URL` | publish-public | Admin Worker URL, e.g. `https://directory-admin.<subdomain>.workers.dev` |
| `CONTENT_EXPORT_TOKEN`  | publish-public | Same value as the Worker secret of the same name                         |

Optional repository variables: `PUBLIC_SITE_URL` (smoke test base URL) and
`ADMIN_HEALTH_URL` (admin Worker base URL).

Use separate, minimum-scope tokens per account. Do not reuse one broad
Cloudflare token across both accounts.

## Worker secrets (the Cloudflare account)

```bash
cd apps/api
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler secret put CONTENT_EXPORT_TOKEN
npx wrangler secret put SETUP_TOKEN
npx wrangler secret put GITHUB_ACTIONS_TOKEN
npx wrangler secret put GOOGLE_DRIVE_CLIENT_ID
npx wrangler secret put GOOGLE_DRIVE_CLIENT_SECRET
npx wrangler secret put GOOGLE_DRIVE_REFRESH_TOKEN
npx wrangler secret put GOOGLE_DRIVE_FOLDER_ID (optional, unused)
```

- `BETTER_AUTH_SECRET`: long random value for session signing.
- `CONTENT_EXPORT_TOKEN`: long random value shared only with GitHub secrets.
- `SETUP_TOKEN`: one-time first-admin setup. Delete it after use:
  `npx wrangler secret delete SETUP_TOKEN`.
- `GITHUB_ACTIONS_TOKEN`: fine-grained GitHub token for this repository with
  permission to create repository dispatch events (Contents: read/write on
  this repo only). It stays server-side and is never exposed to the browser.
- `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`,
  `GOOGLE_DRIVE_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID`: Google Drive
  media storage. Create an OAuth client in Google Cloud Console, grant
  the drive.file scope once to obtain a refresh token, enter the three OAuth values only as Worker
  secrets, never in chat or the repository.
- Optional var `BETTER_AUTH_URL`: set when the admin gets a custom domain.

## Admin deployment

`.github/workflows/deploy-admin.yml` builds the admin SPA and deploys the API
Worker with its assets to the Cloudflare account on pushes touching admin/API code, or
manually. D1 migrations are applied only when the manual workflow input
`apply_migrations` is explicitly enabled. The workflow fails fast, before
installing dependencies, when `CF_ADMIN_ACCOUNT_ID` or
`CF_ADMIN_API_TOKEN` is missing, naming the secret that must be configured.

## Public publishing

`.github/workflows/publish-public.yml` runs on:

- `repository_dispatch` (`publish-public`) from the admin API,
- manual `workflow_dispatch` (recovery and testing),
- pushes to `main` touching public-site source.

It exports the published snapshot, syncs media, validates, builds Astro, and
deploys `apps/public/dist` to the Cloudflare account with Wrangler. It then smoke-tests
the homepage and sitemap (when `PUBLIC_SITE_URL` is set) and reports the
result to the admin API.

Production publishing fails safely: `ADMIN_EXPORT_BASE_URL`,
`CONTENT_EXPORT_TOKEN`, `CF_PUBLIC_ACCOUNT_ID`, and `CF_PUBLIC_API_TOKEN`
are all required, and the workflow stops before building or deploying if
any of them is missing. It never falls back to the committed snapshot, so
an empty or stale snapshot cannot replace the live site, and the previous
successful deployment keeps serving traffic.

For a build-only check without credentials, use
`.github/workflows/preview-public.yml`. It builds the public site from the
committed snapshot and uploads it as a workflow artifact. It holds no
Cloudflare credentials and cannot deploy to the production Worker.

Publishes started from the admin panel carry their publish run ID through
`repository_dispatch` (`client_payload.run_id`); the workflow sends that
exact ID back in the status callback, so only the matching `publish_runs`
record is updated even when several publishes queue. Status callbacks are
strictly ID-based: a missing run ID is rejected with 400 and an unknown ID
with 404, with no fallback to the latest unfinished run. Manual and
push-triggered runs have no run ID and send no callback.

## Validation after deploy

1. Admin: open the Worker URL, sign in, check the dashboard counts.
2. `GET /api/health` returns `{"ok":true,...}`.
3. Publish from the admin panel and watch the GitHub Actions run.
4. Public site: homepage, a listing page, `/sitemap-index.xml`,
   `/robots.txt`, and a missing URL returning the 404 page.

## Rollback

- Public site: redeploy the previous successful build by re-running the
  publish workflow from that commit, or use Cloudflare Workers version
  rollback for `directory-public` in the Cloudflare account. A failed publish never
  replaces the last working deployment.
- Admin/API: roll back the `directory-admin` Worker version in the Cloudflare account.
  D1 migrations are forward-only; write a new migration to undo schema
  changes and test it locally first.

## Reviews configuration (migration 0006)

Apply migration `0006_reviews.sql` to remote D1 before deploying code that
expects it (manual Deploy Admin with migrations, only with explicit
approval). It adds the `role` column (default `user`), promotes every
pre-existing user to `admin` (only the first admin exists pre-launch), and
creates the `reviews` table.

Then, for Google sign-in on the public site:

1. Create a separate Google OAuth Web client (not the Drive client) with
   authorized redirect URI
   `https://directory-admin.example.workers.dev/api/auth/callback/google`
   (adjust host if the Worker gets a custom domain).
2. Set Worker secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Set Worker var `PUBLIC_SITE_URL` to the public origin, for example
   `https://arshiasdrl.ir`, and pin it in `apps/api/wrangler.jsonc` vars
   so deploys do not wipe it.
4. Optionally set GitHub variable `PUBLIC_API_BASE_URL` to the Worker
   origin; publishing falls back to `ADMIN_EXPORT_BASE_URL`.

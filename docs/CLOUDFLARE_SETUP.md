# Cloudflare setup (manual steps)

These steps need dashboard access and credentials, so they are documented
instead of automated. Do not change nameservers or existing DNS records
without checking what currently serves `arshiasdrl.ir`.

## the Cloudflare account: public website

1. Confirm the `arshiasdrl.ir` zone lives in the Cloudflare account. The domain currently
   serves the personal site; attaching it to this project replaces that site,
   so decide the cutover moment deliberately.
2. Create an API token limited to the Cloudflare account with Workers Scripts edit
   permission. Store it as the GitHub secret `CF_PUBLIC_API_TOKEN`, and the
   account ID as `CF_PUBLIC_ACCOUNT_ID`.
3. Run the publish workflow once. It creates the asset-only Worker
   `directory-public`.
4. Attach the custom domain to the Worker (Workers, `directory-public`,
   Settings, Domains and Routes) for `arshiasdrl.ir` and `www.arshiasdrl.ir`.
   Add a redirect from `www` to the apex (or the reverse) so only one host is
   canonical; the site canonical URLs use the apex.
5. Verify HTTPS, the 404 page, `/robots.txt`, and `/sitemap-index.xml`.

## the Cloudflare account: admin, API, D1 (media on Google Drive)

1. Create the D1 database:

   ```bash
   cd apps/api
   npx wrangler d1 create directory-db
   ```

   Media storage is Google Drive, not R2: create an OAuth client in
   Google Cloud Console, grant the drive.file scope once for a refresh
   token, set GOOGLE_DRIVE_CLIENT_ID,
   GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN and
   GOOGLE_DRIVE_FOLDER_ID (optional, unused) only as Worker secrets. Never paste OAuth
   values into chat or the repository.

2. Put the returned database ID into `apps/api/wrangler.jsonc`
   (`database_id`), replacing the all-zero placeholder, and commit that
   change. The ID is not a secret.
3. Apply migrations:

   ```bash
   npx wrangler d1 migrations apply directory-db --remote
   ```

4. Set the Worker secrets listed in `DEPLOYMENT.md`.
5. Create an API token limited to the Cloudflare account (Workers Scripts edit, D1 edit)
   and store it as GitHub secrets `CF_ADMIN_API_TOKEN` and
   `CF_ADMIN_ACCOUNT_ID`.
6. Deploy through the `deploy-admin` workflow or `npx wrangler deploy` after
   building the admin app (`pnpm build:admin` from the repo root).
7. Create the first admin through the one-time setup endpoint, then delete
   the `SETUP_TOKEN` secret:

   ```bash
   curl -X POST https://<admin-worker-url>/api/setup/admin \
     -H "content-type: application/json" \
     -H "x-setup-token: <SETUP_TOKEN value>" \
     -d '{"name":"Arshia","email":"you@example.com","password":"a-long-password-12+"}'
   npx wrangler secret delete SETUP_TOKEN
   ```

8. Store the admin Worker URL as the GitHub secret `ADMIN_EXPORT_BASE_URL`
   and the export token as `CONTENT_EXPORT_TOKEN`.

## Custom admin subdomain (later)

`admin.arshiasdrl.ir` belongs to the the Cloudflare account zone, while the admin Worker
lives in the Cloudflare account, so it cannot be attached as a Worker custom domain
directly. Options, in order of simplicity:

1. Keep the `workers.dev` URL for the admin panel. It is unguessable enough
   with authentication in front, and `noindex` headers are already set.
2. Use a separate domain or subdomain whose zone lives in the Cloudflare account.
3. Move the whole zone to the Cloudflare account and serve the public site from there,
   which removes the account boundary this architecture wants.

Do not point DNS at the admin Worker without validating the setup first.

## Preview access

- Admin preview: the `workers.dev` URL from the Cloudflare account.
- Public preview: deploy to a `workers.dev` subdomain from the Cloudflare account before
  attaching the custom domain, or run `pnpm build:public` and
  `pnpm --filter @directory/public preview` locally.

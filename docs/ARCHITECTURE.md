# Architecture

## Two Cloudflare accounts

| Account   | Responsibility                                                    |
| --------- | ----------------------------------------------------------------- |
| the Cloudflare account | Public website static assets and the `arshiasdrl.ir` domain       |
| the Cloudflare account | Admin SPA assets, API Worker, D1 database (media on Google Drive) |

The split is a deployment and responsibility boundary, not a quota trick.
There are no cross-account Service Bindings (they require the same account)
and the public site never calls the admin API at runtime. The only
cross-account communication is the protected content export during the
publishing build.

## Public website (the Cloudflare account)

- Astro with `output: "static"`, TypeScript, Tailwind CSS v4, React islands
  only for small interactions (theme toggle). HeroUI is not shipped to public
  visitors; it is used in the admin app.
- Deployed with Workers Static Assets in asset-only mode: `wrangler.jsonc`
  has no `main` Worker script, so ordinary visits do not invoke Worker code
  and do not consume Workers requests. Static asset requests are free and
  unlimited on the Free plan.
- Proper `404.html` handling, no SPA fallback.
- Pages are generated at build time from
  `apps/public/src/data/generated/public-content.json`, the snapshot exported
  from the admin API.
- Search runs in the browser over the build-time `/search-index.json`.
  Search and arbitrary filter states are `noindex` and excluded from the
  sitemap; category, city, listing, and article pages are the indexable
  landing pages.
- Published images are copied into the static build (`/media/...`) during
  publishing, so image views never invoke the admin Worker.

## Admin and API (the Cloudflare account)

- One Worker serves the built admin SPA as static assets and routes only
  `/api/*` and `/internal/*` to Hono (`run_worker_first`). Admin CSS/JS/font
  requests are served as assets without invoking API logic.
- Unknown `/api/*` paths return JSON 404, never the SPA HTML. Admin routes
  fall back to `index.html`.
- Hono routing, Zod validation, parameterized D1 queries, Google Drive media uploads
  with type/size validation and randomized keys.
- Better Auth on D1 through the built-in Kysely SQLite adapter. Admin
  email/password sign-up stays disabled; public users may sign in with
  Google (only when `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set) to
  leave reviews. Roles: `admin` reaches `/api/admin/*`, `user` never does.
  See `SECURITY.md`.

## Reviews

- One review per user per listing, rating 1 to 5, always `pending` on
  create and edit. The admin moderates in the panel (approve/reject/delete).
- Approved reviews and their aggregate ship in the publish snapshot and
  render as static HTML; `aggregateRating` schema appears only when
  approved reviews exist and are visible on the page.
- The public review island calls the the Cloudflare account API cross-origin with
  credentials. CORS allows exactly `PUBLIC_SITE_URL` origin, never a
  wildcard. Ordinary page views still never call the API.

## Publishing lifecycle

1. Admin creates or edits content; the API validates and writes to D1.
   Saved/published in the database does not mean live on the public site.
2. Admin presses publish. The API records a `publish_runs` row and triggers
   GitHub Actions through `repository_dispatch` (`publish-public`).
3. The workflow fetches the full published snapshot from
   `GET /internal/export/public` with a bearer secret, validates it, syncs
   published media, builds Astro, and deploys static assets to the Cloudflare account.
4. The workflow reports success/failure back to
   `POST /internal/publish-status`; the admin dashboard shows the last run.
5. A concurrency group serializes publishes. Every run exports the complete
   current snapshot, so rapid publishes converge on the latest content.
6. If a build or deploy fails, the previous public deployment stays live.
   Retrigger from the admin panel or by running the workflow manually.

## Why static publishing instead of SSR

The directory is read-heavy and write-rare. Static HTML is fastest, cheapest,
most crawlable, and immune to database or API outages for visitors. The
trade-off is publish latency (a build takes minutes) and no per-visitor
personalization, neither of which the MVP needs. Workers Cache hits would
still count as Worker requests, so SSR plus cache would not be free; static
assets are.

## Free-plan efficiency rules

- Public page views: static assets only. No API, no D1.
- Public images: static assets copied at publish time.
- Admin API runs only for real admin operations and publishing.
- D1 list/export queries are cursor-paginated and indexed
  (see `DATABASE.md`).
- No queues, Durable Objects, or extra databases for the MVP.

## Per-page SEO controls

Listings, articles, categories, and cities each carry `metaTitle`,
`metaDescription`, `canonicalUrl` (absolute override; empty means
self-canonical), and `noindex`. Noindex pages render
`noindex, follow` and are excluded from the sitemap. Managed redirects
(`POST /api/admin/redirects`, 301/302/307/308) ship in the snapshot and
are written to the static `_redirects` file during publishing.

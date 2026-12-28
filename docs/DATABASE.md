# Database (Cloudflare D1, the Cloudflare account)

Migrations live in `apps/api/migrations` and are applied in order:

- `0001_init.sql`: directory content.
- `0002_auth.sql`: Better Auth core tables (`user`, `session`, `account`,
  `verification`).

## Tables

| Table                                        | Purpose                                                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `listings`                                   | Businesses, places, and tools in one model with a `type` discriminator (`business`, `place`, `tool`). Unique slug per type. |
| `categories`                                 | Parent/child categories, optionally tied to a listing type, with SEO fields and sort order.                                 |
| `cities`                                     | Province and city pages with SEO fields.                                                                                    |
| `articles`                                   | Editorial articles and guides.                                                                                              |
| `media`                                      | Upload metadata. Binary files live in R2, never in D1.                                                                      |
| `publish_runs`                               | Publishing state: requested, in progress, succeeded, failed.                                                                |
| `user`, `session`, `account`, `verification` | Better Auth.                                                                                                                |

Listing fields include provenance (`source_type`, `source_url`),
`verification_status`, and `last_checked_at`, so the public site can show
where information came from and how fresh it is. Type-specific extras go in
`attributes_json` only when they do not belong in shared columns; the API
validates each type with its own Zod schema from `packages/shared`.

## Indexes

- `listings(status, type, updated_at DESC, id DESC)` for export and admin
  cursor pagination.
- `listings(category_id, status)` and `listings(city_id, status)` for
  category and city pages.
- `articles(status, published_at DESC, id DESC)`.
- Category, city, media, publish-run, and auth lookup indexes as defined in
  the migrations.

## Commands

```bash
# Local (miniflare) database
pnpm --filter @directory/api db:migrate:local

# Production (the Cloudflare account). Explicit approval required.
pnpm --filter @directory/api db:migrate:remote

# Ad-hoc local query
cd apps/api && npx wrangler d1 execute directory-db --local \
  --command "SELECT type, status, COUNT(*) FROM listings GROUP BY type, status"
```

## Rules

- Parameterized queries only. Never interpolate user input into SQL.
- Migrations are forward-only. Add a new numbered file; do not edit an
  applied migration.
- Development data stays local. Sample content is never pushed to
  production automatically.
- Export and admin list endpoints are cursor-paginated; do not add unbounded
  `SELECT *` list queries.

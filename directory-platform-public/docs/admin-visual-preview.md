# Admin Visual Preview

Captured 2026-12-20 from the real running admin (production Worker code in
local Miniflare, fresh local D1 with real migrations, admin SPA built from
this repository). Screenshots are in `artifacts/admin-preview/`.

## Stack found in the repository

React 19.3.1, Vite 8.4.4, Tailwind CSS v4.3.5, HeroUI v3.2.9 (Button and
Chip used), Lucide icons, Vazirmatn, shared design tokens in
`packages/design-tokens` (orange `#C2410C`, ink `#191919`, light and dark
themes, theme restored before first paint). No router dependency; the
shell uses view state. No new dependency was added for this preview.

## Run locally

```bash
pnpm install --frozen-lockfile
pnpm build:admin
pnpm --filter @directory/api exec wrangler d1 migrations apply directory-db --local
pnpm --filter @directory/api exec wrangler dev --port 8787 --var ENVIRONMENT:development --var SETUP_TOKEN:local-only-setup-token
```

Create the first admin once through `POST /api/setup/admin` with the
`x-setup-token` header, then sign in through the UI. Local secrets live in
the gitignored `apps/api/.dev.vars`; never commit real values.

## Screenshots

| File                              | Page                         | Data                                        |
| --------------------------------- | ---------------------------- | ------------------------------------------- |
| `00-contact-sheet.png`            | All screenshots together     | Preview                                     |
| `01-dashboard-desktop.png`        | Dashboard, 1440x900          | Real API counts over seeded preview records |
| `02-listings-desktop.png`         | Listings with working search | Real API rows, seeded preview records       |
| `03-categories-desktop.png`       | Categories shell             | Honest not-implemented state                |
| `04-articles-desktop.png`         | Articles shell               | Honest not-implemented state                |
| `05-media-desktop.png`            | Media library shell          | Honest not-implemented state                |
| `06-publishing-desktop.png`       | Publishing                   | Real publish action and status              |
| `07-sidebar-expanded-desktop.png` | Sidebar expanded             | Navigation, all 8 modules                   |
| `08-dashboard-tablet.png`         | Dashboard, 834x1112          | Real API counts, seeded preview records     |

Seeded preview records (one category, one city, two listings, one article)
exist only in the local preview database. They are not production data
and were not committed as content.

## Implemented versus placeholder

Implemented and visible: login, session handling, dashboard counts from
the API, listings table with client-side search over real rows, publish
action with last-run status, theme toggle, responsive sidebar with
breadcrumb header. Placeholder shells with honest empty states:
categories, cities, articles, media, settings. Their APIs exist; the
create and edit forms are the next product phase. No fake CRUD was built.

## Issues found

One console 401 on first load, from the session check before sign-in;
expected behavior, the login screen follows. Listing rows do not yet show
category and city names because the listings API returns IDs; resolving
names is a later UI pass. Dates render as ISO strings.

## CMS phase update

The module shells are now functional: listings, categories, cities, and
articles have create, edit, and delete forms with SEO fields; media has
upload and gallery; redirects have create, list, and delete with
injection-safe validation; publishing shows run history and rejects a
second publish while one is in progress. Settings remains a shell.
Category, city, and cover selection currently use ID fields; picker
components are a later polish pass.

## CMS final quality pass

Implemented locally (no deployment, no remote migration):

- Atomic publish guard: migration `0004_publish_guard.sql` adds a partial
  unique index so at most one `requested`/`in_progress` publish run can
  exist. `POST /api/admin/publish` inserts directly and maps the
  unique-constraint failure to 409 `publish_in_progress`. A genuine
  concurrent test (`pnpm test:concurrent-publish`, also in CI) fires three
  simultaneous publish requests against local Miniflare/D1 and asserts one
  202, two 409, and exactly one active run.
- Relationship selectors: category, city, and parent category are
  searchable dropdowns; the city selector is hidden for tool listings;
  cover image is a visual gallery picker with previews. Payload IDs are
  unchanged.
- Media management: session-protected `GET /api/admin/media/:id/file`
  serves previews, `PUT /api/admin/media/:id` edits alt text, and
  `DELETE /api/admin/media/:id` refuses with 409 while any listing or
  article (draft or published) references the image; otherwise it deletes
  the R2 object and the row. The media page shows previews, alt editing,
  and delete with confirmation and surfaced errors.
- Listing attributes editor (key-value rows) and a Markdown article editor
  with live preview. The shared safe renderer
  (`packages/shared/src/markdown.ts`) escapes HTML first and supports
  headings, bold, italic, https links, and lists; the public article page
  renders the same Markdown. No new dependencies.
- Redirect destinations are validated with the URL parser: control
  characters, whitespace, malformed URLs, non-https protocols, embedded
  credentials, and protocol-relative URLs are rejected; site paths remain
  allowed. Edge cases are covered by unit tests. Failed delete and
  publish-history requests now surface clear errors in the UI.
- Listings use cursor pagination with a load-more control (50 per page);
  loading, empty, and error states are distinct across CMS lists.

Remaining: settings page is still a shell; user management, password
reset email, public pagination, and image variants are not built. Remote
D1 behavior (including the new partial unique index) is unverified until
the controlled first deployment; migration 0004 must be applied there
explicitly.

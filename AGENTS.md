# AGENTS.md

> Sanitized showcase copy: production URLs, account/database identifiers,
> local paths and private operational notes are replaced with placeholders.
> The production repository stays private.

## Directory Platform agent handoff

Full handoff for any AI agent (Muse, ChatGPT, Claude, Cursor, z.ai, local
coding agents) working on this project. Read this file first, then the
documents it points to. This file contains no secret values, and none may
ever be added to it.

State described here: live as of 2026-12-31. Verify live state before
claiming anything is fixed, published, or deployed; records can lag reality.

## 1. Project

- **What it is:** an article-based directory and discovery site for Iran,
  owned and designed by Arshia. It covers businesses and services, tools
  and resources (including open-source and AI tool alternatives), and
  places / city guides. It is his SEO practice project.
- **Article-first model (core rule):** Arshia publishes articles only.
  There is no profile page per business, tool, place, or city as the main
  workflow, no business-owner dashboard, no listing submissions, no
  payments or subscriptions. An article such as a best-of list for a city
  is itself the content. A city is just a category an article can carry.
  Every article may have multiple categories at once (section, topic,
  city).
- **SEO focus (decided 2026-12-30):** articles are the main pillar.
  Tool / alternatives pages support topical authority, internal links,
  and AI-answer visibility. Categories stay tidy; they are not the growth
  engine.
- **Live URLs:**
  - Public site: https://arshiasdrl.ir (apex is primary; www and http
    redirect to it)
  - Admin panel and API: https://example-admin.workers.dev
- **Public users:** Google sign-in only, for moderated comments, ratings,
  reviews, and tool Q&A. No public email/password registration. Newsletter
  subscribers consented to marketing; Google sign-in users did not. Never
  merge the two lists or mail sign-in users as subscribers.
- **Language and direction:** Persian (`fa`), RTL everywhere. Content
  rules are in section 9.

## 2. Start here

Reading order for a new agent:

1. This file (`AGENTS.md`): rules, boundaries, workflow.
2. `README.md`: setup, local development, build commands.
3. `docs/ARCHITECTURE.md`: two-account model and publishing lifecycle.
4. `AGENT_DOCS.md`: Agent API, remote/local MCP, OpenAPI (section 8).
5. `DESIGN_SYSTEM.md`: visual system. Read before any UI work. Note it
   predates some later decisions; where this file records a newer owner
   decision (for example public light-only, section 6), the newer
   decision wins.
6. `docs/DEPLOYMENT.md`, `docs/CLOUDFLARE_SETUP.md`, `docs/DATABASE.md`,
   `docs/SECURITY.md`: deploy, accounts, schema, security. Read the
   relevant one before touching that area.

Then verify before acting: check `git status --short`, the current
branch, and whether the working copy matches what the owner last pushed.
Do not assume a local copy is current.

## 3. Repository and who pushes

- **Private repo:** `imarshia/directory-platform`. It must stay private:
  weekly D1 backup artifacts contain personal data (user emails, pending
  comments).
- **Public showcase copy:** `imarshia/directory-platform-public` is a
  sanitized copy for showing the work (MIT license covers only that
  copy). It is not the original. Never put backups, emails, comments,
  secrets, account or database identifiers, or admin details in it.
- **Owner's laptop clone (use this path in every push/deploy
  instruction):**

  ```text
  <your-local-clone>
  ```

  Freshly cloned 2026-12-30. An older folder,
  a git repository; do not send the owner there.
- **Agents do not push.** The Muse GitHub App can read but cannot write
  to the repo. The working flow is: agent prepares verified changes
  (usually one combined zip), owner applies and pushes from the laptop
  clone, agent verifies the resulting commit on GitHub. Never claim a
  change is live because it exists locally or in a zip.
- **Push instructions must be exact:** name every file path explicitly,
  include `git status --short` before commit, and never use `git add .`
  or placeholder paths. Verify folder, account, and package manager
  before giving commands; wrong-folder commands have already confused
  the owner once. Fold late corrections into the same zip before he
  pushes, not a second push.
- **pnpm only, everywhere.** On the owner's laptop `npm install` fails
  (`Unsupported URL Type "workspace:*"`), `corepack` is not recognized,
  and `npx wrangler` fails with a missing module path. Working flow
  verified 2026-12-30: `pnpm install`, `pnpm build`, and from `apps/api`
  `pnpm exec wrangler deploy`. Never hand the owner npm or npx commands
  for this repo. (Older docs in this repo still show some `npx wrangler`
  examples; translate them to `pnpm exec wrangler` when giving the owner
  commands.)

## 4. Architecture

pnpm monorepo. Node 24 (`.nvmrc`), pnpm 12.30.1 (`packageManager`).

```text
apps/public      Astro static public site (@directory/public)
apps/admin       React 19 + Vite + HeroUI v3 admin SPA (@directory/admin)
apps/api         Hono API Worker + D1 migrations (@directory/api)
apps/mcp-server  Local stdio MCP server (@directory/mcp-server)
packages/shared  Shared Zod schemas, types, agent-tools.json (36 tools)
packages/design-tokens  Shared CSS design tokens
scripts          Export, media sync, validation, GitHub stats
docs             Architecture, deployment, Cloudflare, database, security
.github/workflows  ci, deploy-admin, publish-public, preview-public,
                   backup, update-github-stats
```

| Part | Stack | Where it runs |
| --- | --- | --- |
| Public site | Astro static output, React islands only for small interactions, Tailwind CSS v4 | Cloudflare Account A, Worker `directory-public`, Workers Static Assets |
| Admin SPA | React 19, Vite, HeroUI v3, Tailwind CSS v4 | Cloudflare Account B, served as static assets by the API Worker |
| API | Cloudflare Worker, Hono, Zod, Better Auth | Cloudflare Account B, Worker `directory-admin` |
| Database | Cloudflare D1 (`directory-db`), migrations in `apps/api/migrations` (through `0018_tool_qa_admin_reply.sql` on production) | Account B |
| Media | Google Drive (app-owned files via OAuth refresh token in Worker secrets), copied into the public build at publish time | Google Drive account |
| Publishing | GitHub Actions export, Astro rebuild, Wrangler deploy | GitHub |

Key invariants:

- Ordinary public visits serve static HTML and images. They never invoke
  the admin Worker, the API, or D1. Do not add runtime API calls to
  public page views. (The review/comment islands calling the Account B
  API cross-origin for signed-in actions are the existing exception;
  credentialed CORS is pinned to the single `PUBLIC_SITE_URL` origin,
  never a wildcard.)
- There are no cross-account Service Bindings (they require one account)
  and the public site never calls the admin API at build or runtime
  except the protected content export during publishing.
- Pages are generated at build time from the exported snapshot
  `apps/public/src/data/generated/public-content.json`. Search runs in
  the browser over build-time `/search-index.json`.
- One Account B Worker serves the admin SPA assets and routes only
  `/api/*`, `/internal/*` (and `/mcp`) to Hono. Unknown `/api/*` paths
  return JSON 404, never SPA HTML.
- Auth: Better Auth on D1. Email/password sign-up is disabled; the first
  admin was created once via a guarded setup endpoint. Public Google
  users get server-owned role `user` and 403 on every `/api/admin/*`
  route. Admin TOTP MFA is enforced (since 2026-12-29). Role is never
  client-settable; hiding UI is never authorization.
- Tools live on `listings.type = 'tool'` with a tool profile, sources,
  many-to-many alternatives, article-tool links, and comparisons, all
  editable in the panel. Unknown tool facts stay honest
  (`unknown` / `not_verified` / null); never invent pricing, license,
  Iran-access, or verification data. No fake price, offer, or rating in
  schema; `aggregateRating` only when approved reviews are visible.
- Media storage must stay zero-cost and usable from Iran. Never
  recommend Backblaze B2 (its supported-country policy excludes Iran)
  and never suggest extra Cloudflare accounts to bypass billing or
  regional restrictions. No new storage architecture without the owner's
  approval after investigation.

## 5. Accounts and boundaries (no secrets)

Two Cloudflare accounts, split by responsibility, not quota:

| Account | Owns | Never |
| --- | --- | --- |
| Account A | Public static assets, Worker `directory-public`, the `arshiasdrl.ir` domain | No DNS, nameserver, domain, route, or Account A change without the owner's explicit word for that step. The 2026-12-25 cutover was a named exception, not a blanket mandate. |
| Account B | Admin SPA assets, API Worker `directory-admin`, D1 `directory-db` | Deployment and D1 migration wait for the owner's named approval (section 7). |

Hard boundaries:

- **Verify the Cloudflare account before any `wrangler` secret, deploy,
  or migration command.** On 2026-12-30 a secret was set while logged
  into the wrong account, creating a stray Worker also named
  `directory-admin` there (cleanup not confirmed done). Same name does
  not mean same account. If `directory-db` is missing, you are in the
  wrong account: stop.
- Do not re-enable the public `workers.dev` subdomain (disabled at the
  owner's choice; `workers_dev: false` in `apps/public/wrangler.jsonc`)
  or turn ECH back on (turned off 2026-12-25) without his word.
- Dashboard-only Worker variables are wiped by the next Wrangler deploy.
  Pin every needed variable in `wrangler.jsonc` vars (for example
  `BETTER_AUTH_URL`, `PUBLIC_SITE_URL=https://arshiasdrl.ir`).
- Separate, minimum-scope Cloudflare API tokens per account. Never reuse
  one broad token across both accounts.
- GitHub and Cloudflare account 2FA are owner-side responsibilities.
- Branch protection cannot be enforced on this private personal repo
  under the current plan (accepted risk, checked 2026-12-28). Mitigations
  are CI on every push and manual deploy/publish. Do not claim `main` is
  protected.

### Secrets: names only, never values

Secret values never go in chat, commits, docs, content, or logs, from the
owner or from an agent. A pasted secret is exposed forever: never record,
reuse, or quote it; rotate it with the new value entered by the owner
directly in each console. Local values go in `apps/api/.dev.vars` and
`.env` (both git-ignored; see `.env.example` for names).

Names an agent may need to reference (values live only in Worker secrets,
GitHub repository secrets, or the owner's own client config):

- Worker secrets (Account B): `BETTER_AUTH_SECRET`,
  `CONTENT_EXPORT_TOKEN`, `SETUP_TOKEN` (temporary, delete after setup),
  `GITHUB_ACTIONS_TOKEN` (fine-grained, this repo only),
  `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`,
  `GOOGLE_DRIVE_REFRESH_TOKEN`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET` (public Google sign-in, a separate OAuth client
  from Drive), `AGENT_API_TOKEN` (Agent API / MCP, min 32 chars).
- GitHub repository secrets: `CF_PUBLIC_ACCOUNT_ID`,
  `CF_PUBLIC_API_TOKEN`, `CF_ADMIN_ACCOUNT_ID`, `CF_ADMIN_API_TOKEN`,
  `ADMIN_EXPORT_BASE_URL`, `CONTENT_EXPORT_TOKEN` (same value as the
  Worker secret). Optional variables: `PUBLIC_SITE_URL`,
  `ADMIN_HEALTH_URL`, `PUBLIC_API_BASE_URL`.
  Worker secret and the GitHub secret together, new value entered by the
  owner in each console, publish verified after. Raise it briefly before
  the next publish batch's push instructions, not daily. Until then,
  never print, reuse, or rely on any previously seen value.

## 6. Product and design rules

- **The owner designs the UI; agents implement pixel-perfect** from his
  designs/SVGs, comparing each section against its SVG. Screenshots plus
  an HTML preview come before any push, and visual changes go live only
  after he approves a screenshot. The frame he sends is the exact scope:
  do not add elements it does not show; propose additions separately.
  Placeholder or sample cards must never be published.
- **Every public field must be editable in the panel**, with
  article-editor parity where text is edited. No hard-coded public
  content that he cannot change. Fix systemic causes, not one-off
  patches.
- Public site is **light-only** (dark mode removed entirely 2026-12-24;
  admin dark is untouched). Layout: 1152px content width, 8px spacing
  grid, consistent RTL, single-column mobile cards, `#f9f9f9`
  background, orange `#C2410C`, ink `#191919`, Vazirmatn Variable, Lucide
  icons only, no emoji as interface icons.
- Header avatar is only his sent iconSoft accent icon (40px, aligned
  with the adjacent button): no Google profile photo, no per-user colors
  in the header, unless he rules otherwise.
- Layout rules set 2026-12-29, live the same day: no visible breadcrumb
  on articles (BreadcrumbList JSON-LD kept); breadcrumb only on tool
  pages; the "در این مقاله" table of contents is a minimal transparent
  accordion under the featured image, closed by default, no box;
  article and tool sidebars stay pinned below the header and never
  scroll; article and tool tables use his Gaaraazh table style
  (transparent header, no outer or vertical borders, light horizontal
  dividers, muted small header text, bold first column, mobile
  horizontal scroll); article cover width aligned to the text column.
- Tool detail pages: stats card is only his 6-row box (GitHub stars,
  last commit, repo age, version, license, repository) plus a
  last-update line. The "منبع و وضعیت اطلاعات" section was deleted by
  him: never re-add it. AI badge only for AI tools. Outbound official
  links are `nofollow` and appear only on the tool's own card/page,
  never repeated in footer or sidebar.
- Paginated article pages canonicalize to page one with `rel=prev/next`.
- Technical SEO is a standing requirement in all implementation:
  per-page meta title/description, custom canonical, `noindex` (emits
  `noindex, follow`, excluded from sitemap), managed 301/302/307/308
  redirects, sitemap with real lastmod excluding `/login/`, `/search/`
  and 404, robots.txt allowing crawl with a sitemap reference so noindex
  meta stays visible, `X-Robots-Tag: noindex` for search/login/api,
  full OG/Twitter, breadcrumb schema, `llms.txt` generated from the
  snapshot on each publish. Verify panel-managed redirects actually
  apply on Workers Static Assets before claiming they work (a static
  `_redirects` file does not apply there; only the legacy `/en` and
  `/fa` redirects through the public worker are confirmed live).

## 7. Deploy and publish (two different things)

Do not confuse these, and never report one as the other:

1. **Code deploy** puts new admin/API or public code live.
2. **Content publish** rebuilds the public site from the current
   published-in-database snapshot. Content saved or even marked
   published in the panel/database is **not** live on arshiasdrl.ir until
   a site publish succeeds.

Rules:

- Nothing deploys, migrates, or publishes to production without the
  owner's explicit word for that step or batch. Silence is never
  approval. State the rollback before a production change and report
  exact counts of what changed and what was deliberately left alone.
- **Admin/API:** `.github/workflows/deploy-admin.yml` is manual-dispatch
  only, so pushes do not auto-deploy. D1 migrations apply only when the
  manual workflow input `apply_migrations` is explicitly enabled.
  Migrations are forward-only; write a new migration to undo a schema
  change and test it locally first. Apply a migration before deploying
  code that expects it.
- **Public content publish:** from the panel (or Agent API, section 8).
  The API records a `publish_runs` row and triggers
  `.github/workflows/publish-public.yml` via `repository_dispatch`. The
  workflow fetches the full published snapshot from
  `GET /internal/export/public` with the export token, validates it,
  syncs media, builds Astro, deploys to Account A, smoke-tests, and
  reports back against the exact run ID (missing ID 400, unknown ID 404,
  no fallback to the latest run). One active publish run is enforced in
  D1; concurrent publishes return one 202 and the rest 409.
- **Fail closed:** production publishing stops before build/deploy if
  `ADMIN_EXPORT_BASE_URL`, `CONTENT_EXPORT_TOKEN`,
  `CF_PUBLIC_ACCOUNT_ID`, or `CF_PUBLIC_API_TOKEN` is missing. It never
  falls back to the committed snapshot. A failed publish leaves the
  previous deployment live. For a credential-free build check use
  `.github/workflows/preview-public.yml` (artifact only, cannot deploy).
- Pushes to `main` touching public-site source also trigger
  publish-public. Remember this before telling the owner a push is
  "only code".
- **Rollback:** public site by re-running the publish workflow from the
  previous good commit or Cloudflare Workers version rollback for
  `directory-public` in Account A; admin/API by rolling back the
  `directory-admin` Worker version in Account B.
- **After any deploy/publish, verify live:** admin health
  (`GET /api/health`), dashboard counts, homepage, one article, one tool
  or alternatives page, `/sitemap-index.xml`, `/robots.txt`, a missing
  URL returning the designed 404, and the specific change just shipped.
  A local render is not proof the live site shows it.
- Weekly D1 backup runs in GitHub Actions. Restore tests go into a
  disposable database, never over production (procedure in
  `docs/SECURITY.md`; first restore test passed 2026-12-28).

## 8. Agent API and MCP

Full reference: `AGENT_DOCS.md`. Summary for orientation:

- Live since 2026-12-30, covering everything in the panel, including
  comment/Q&A replies and moderation. One token, four doors, same 36
  tool definitions (`packages/shared/agent-tools.json`, names prefixed
  `directory_`):
  - REST: `https://example-admin.workers.dev/api/agent/*`
  - Remote MCP: `POST https://example-admin.workers.dev/mcp`
  - Local MCP (stdio): `apps/mcp-server/src/index.mjs`
  - OpenAPI 3.1: `GET /api/agent/openapi.json` (static copy
    `docs/openapi.json`)
- Auth is `Authorization: Bearer <AGENT_API_TOKEN>`. The token lives in
  the Worker secret store and each agent client's own config (entered by
  the owner through a secure card where the client supports it). Never
  commit it, paste it into content, or put it in chat or docs. Without
  the secret the API and `/mcp` answer 503, never anonymous access.
- Server-enforced safety rules, not conventions:
  - Draft by default for new articles, categories, tools, sources,
    alternatives.
  - Publish requires an explicit `publish: true` (article publish and
    site publish alike); `status: "published"` alone is rejected.
  - Unpublish requires `unpublish: true`; a plain import preserves live
    status. Imports are idempotent by slug.
  - Deletes require `?confirm=true` or the `x-confirm-delete: true`
    header.
  - Newsletter and users are read-only through the agent API.
  - FAQ-only replace (`PUT /api/agent/articles/by-slug/:slug/faqs`)
    preserves body and status; use it for FAQ fixes instead of
    re-importing the article.
- Publishing through the API still needs the owner's explicit word for
  that publish (section 7). The `publish: true` flag is a guard, not a
  substitute for his approval. After a site publish, verify the live
  URLs before reporting success.
- Known limits: media upload is REST multipart only (JPEG/PNG/WebP/AVIF,
  max 8 MB), article list is capped at 100 by the admin handler, and
  GitHub Actions backup artifacts cannot be downloaded through the API.

## 9. Content rules

These are the owner's settled rules for directory articles and tool
texts. Apply them whole; if a supplied text breaks them, say so plainly
instead of silently publishing it.

- **Persona first:** before writing, build the persona of the person
  searching that title (main persona plus complementary ones): who they
  are, their situation, real concerns and anxieties. Enter through those
  concerns. Check how competitors wrote for the title first (structure,
  style, depth, gaps), then write clearly better, never copy. State the
  selection criteria before introducing options.
- **Tone:** a smart friend who researched and honestly guides you, fully
  colloquial Persian including the excerpt (بدونی، می‌شه، داره, را
  becomes رو), reader addressed as «تو». Friendly and fluent, not formal
  corporate, not slang, not machine-like: break parallel symmetric
  sections, cut repeated signature phrases, short sentences, paragraphs
  of 3 to 5 lines, experience and feeling alongside specs. Honest even
  when it hurts a listed item. No کلی‌گویی (generalities): every claim
  carries the tool name, numbers, and a concrete example. Do not
  overdo bold and bullets; scannable, not shredded.
- **Structure:** answer first, explain after; short concern-led intro;
  scenario-based picks, never one absolute best; foreign tools included
  for real comparison (Iranian origin alone is not superiority). Each
  option gets a short 2 to 3 line introductory paragraph, then features,
  price, limits, and who it suits as bullets, plus short specific pros
  and cons. Internal CTA links to relevant tool pages belong in the
  article (added in the panel, see links rule below).
- **Comparison table is mandatory and placed high,** before the
  individual reviews. Tables use the Gaaraazh table style (section 6).
- **Real data only:** personally evaluate options on their official
  sites and real user reviews. Compare like-for-like plans only. Verify
  every price on the official tariff page, with plan family, period,
  discount base, and tax status distinguished; date-stamp prices, add a
  dated "آخرین به‌روزرسانی قیمت" note, and never end recommendations at
  «استعلام بگیرید». Where verified data allows, an estimated annual-cost
  table for concrete scenarios is welcome. Never invent prices, specs,
  compatibility, or scores. Same-prompt tool tests use the first output
  from each tool, judged on visible criteria, no invented scores.
- **Digits:** all numbers are English digits, never Persian digits,
  everywhere: title, headings, body, table, FAQ, meta.
- **FAQ only in the panel's dedicated FAQ section** (or the agent API
  `faqs[]`), never inside the article body or pasted HTML. FAQ answers
  are written from scratch, not mirroring body numbers.
- **Links:** Markdown article files contain no links at all. Company
  heading links are added only in the panel editor, `nofollow`, when the
  owner asks. Outbound official links stay on the tool's own card/page.
- **Designed HTML** when he asks for paste-ready HTML: background
  `#f9f9f9`, black text, pale-green pros boxes, pale-red cons boxes,
  Gaaraazh-style table. The site font is Vazirmatn Variable; pasted HTML
  naming plain Vazirmatn falls back to Tahoma (the template and sanitizer
  now map it, but do not rely on luck: check the live page).
- **Cover images:** DirStarter blog style, minimal hand-drawn
  crayon/pastel illustration, cream background, few large simple objects,
  lots of negative space, limited palette (burnt orange, deep teal-green,
  cobalt blue, dark olive-brown), no text. WebP covers.
- **Panel editor lesson:** saving an article while the editor is in HTML
  mode without toggling to visual stores escaped HTML as plain text and
  the live page shows raw tags. Always toggle to visual rich-text before
  save, then live-check the article page.
- Tool long texts follow the same mentor style (structured, not a
  uniform text wall). The owner also updates tool pages himself; do not
  overwrite his panel edits with prepared texts without his word.
- Seven articles were live after 2026-12-30 (hosting, Iranian CRM,
  online accounting, SMS panel, Iranian site-builders, free AI image
  generators, Iranian email-marketing tools). Two known rule deviations
  are live pending his decision (site-builders article has Persian
  digits and an in-body FAQ; SMS-panel meta description is 180 chars vs
  the panel 160 limit). Do not silently "fix" or republish them; his
  call. AI image article verdicts under the test images were prepared
  and delivered 2026-12-30, not yet placed in the panel.

## 10. Commands (pnpm only)

From the repo root, unless noted. On the owner's laptop, run these in
`<your-local-clone>`.

```bash
pnpm install                 # install workspace dependencies
pnpm dev:public              # Astro dev server
pnpm dev:admin               # Vite dev server on :5173, proxies /api to :8787
pnpm dev:api                 # Wrangler dev on :8787 with local D1
pnpm --filter @directory/api db:migrate:local   # local D1 migrations
```

Quality checks (run before delivering any code batch; typecheck must
match CI):

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build:admin
pnpm build:public
pnpm build                   # admin + public
pnpm validate:content
pnpm format:check
```

Content and maintenance scripts:

```bash
pnpm export:content          # export public snapshot (needs .env names set)
pnpm sync:media              # sync published media into the build
pnpm write:redirects
pnpm update:github-stats     # tool GitHub stars/commits (weekly workflow too)
```

Wrangler (only with the owner's named approval, correct account verified,
from `apps/api` for the admin Worker):

```bash
pnpm exec wrangler deploy
pnpm exec wrangler secret put <NAME>          # owner enters the value
pnpm exec wrangler d1 migrations apply directory-db --remote
```

Never run the remote migration or deploy commands as a side effect of
another task. Local-first: reproduce, fix, test locally, show evidence,
then ask for the production step.

## 11. Working agreements

- One owner per task; finish and verify one batch before starting the
  next. Report evidence the owner can check: commit, test counts, CI
  result, exact counts changed, what was not deployed, live URLs checked.
- Before first delivery, run the check he would run: official prices,
  entity-only keywords, RTL rendering at real widths (desktop, his
  narrower window, mobile), panel editability, nothing his frame does
  not show, typecheck matching CI.
- A repeated instruction after a claimed fix means recheck what he still
  sees; his view outranks an agent's check. Own a miss in one plain
  sentence, fix exactly what he named, verify live or by screenshot.
- Name the exact surface before editing or deleting (article HTML body
  vs panel FAQ section are different surfaces). Confirm exact names and
  what must not be touched before deletions.
- When he publishes something himself, stand down, live-check it, and do
  only the adjacent part he assigned.
- Sample first when a style is new. Use an asset he sends exactly as
  sent.
- Never present invented data as real, never claim an unmeasured
  improvement, and never call something fixed, live, or closed without
  the verification named in section 7.

## 12. Open items

Operational open items for the production deployment are tracked
privately and are not part of this showcase copy. Publishing, deploys,
migrations and DNS changes always need the owner's explicit word.

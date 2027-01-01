# Agent Docs — Directory Platform API, MCP and Connectors

For AI agents (Muse, ChatGPT, Claude, Cursor, ...) that need to work on the
directory platform without clicking through the admin panel. One token, four
doors, same tools everywhere:

| Door | Where | Use it when |
| --- | --- | --- |
| REST Agent API | `https://example-admin.workers.dev/api/agent/*` | scripts, curl, any HTTP client |
| Remote MCP | `POST https://example-admin.workers.dev/mcp` | hosted MCP connectors (Claude, ChatGPT) |
| Local MCP (stdio) | `apps/mcp-server/src/index.mjs` | Claude Code, Cursor, local clients |
| OpenAPI 3.1 | `GET /api/agent/openapi.json` (also `docs/openapi.json`) | ChatGPT Actions, Claude connectors, codegen |

Tool definitions live in one place: `packages/shared/agent-tools.json`
(36 tools). REST, remote MCP and local MCP all execute the same definitions
against the same admin handlers, so validation and sanitization are identical
to the panel.

## Safety rules (enforced server-side, not conventions)

- **Draft by default.** New articles, categories, tools, sources and
  alternatives are created as `draft`.
- **Publish only with an explicit flag.** Sending `status:"published"`
  without `publish:true` is rejected with `400 publish_flag_required`.
  Site publish (`POST /api/agent/publish`) also requires `publish:true`.
- **Unpublish only with an explicit flag.** Taking live content back to
  draft requires `unpublish:true`; a plain import preserves live status.
- **Deletes need confirmation.** `DELETE` requires `?confirm=true` or the
  `x-confirm-delete: true` header.
- **Newsletter and users are read-only** through the agent API.
- **Fail closed.** Without the `AGENT_API_TOKEN` Worker secret (min 32
  chars) the agent API and `/mcp` answer `503`, never anonymous access.
- The token is a secret: it lives in the Worker secret store and in each
  agent client's own config. Never commit it, never paste it into content.

## Setup (owner, once)

```bash
cd apps/api
# generate a long random token locally, then store it as a Worker secret
npx wrangler secret put AGENT_API_TOKEN
# apply migration 0018 (tool Q&A admin replies) before deploying
npx wrangler d1 migrations apply directory-db --remote
npx wrangler deploy
```

Deployment is manual and owner-approved, like every production change here.
Until the secret is set and the Worker is deployed, none of this is live.

## REST quick start

```bash
BASE=https://example-admin.workers.dev
TOKEN=<AGENT_API_TOKEN>

# stats + moderation queues
curl -s $BASE/api/agent/stats -H "Authorization: Bearer $TOKEN"

# import an article with FAQs (idempotent by slug, draft by default)
curl -s -X POST $BASE/api/agent/articles/import \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "title": "بهترین ابزارهای ایمیل مارکتینگ ایرانی",
    "slug": "best-iranian-email-marketing-tools",
    "excerpt": "مقایسه پنج سرویس ایرانی با قیمت واقعی...",
    "body": "<p>...</p>",
    "bodyFormat": "html",
    "author": "عرشیا صدرالذاکرین",
    "categorySlugs": ["tools"],
    "faqs": [{"question": "...", "answer": "..."}]
  }'

# FAQ-only fix in two seconds (body and status preserved)
curl -s -X PUT $BASE/api/agent/articles/by-slug/best-iranian-email-marketing-tools/faqs \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"faqs": [{"question": "...", "answer": "..."}]}'

# publish explicitly, then trigger the site publish
curl -s -X POST $BASE/api/agent/articles/by-slug/best-iranian-email-marketing-tools/publish \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"publish": true}'
curl -s -X POST $BASE/api/agent/publish \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"publish": true}'
```

### Endpoint map

Curated (idempotent / guarded):

- `GET  /api/agent/stats` — counts, pending queues, last publish
- `GET  /api/agent/settings` — page SEO, redirects, synonyms, configured
  integrations (booleans only, never secret values)
- `POST /api/agent/articles/import` — upsert by slug, `faqs[]`,
  `categorySlugs[]` or `categoryIds[]`, `publish` / `unpublish` flags
- `GET  /api/agent/articles/by-slug/:slug`
- `PUT  /api/agent/articles/by-slug/:slug/faqs` — FAQ-only replace
- `POST /api/agent/articles/by-slug/:slug/publish` `{publish:true}`
- `POST /api/agent/articles/by-slug/:slug/unpublish` `{unpublish:true}`
- `POST /api/agent/categories/import` — upsert by slug
- `POST /api/agent/tools/import` — tool upsert by slug, optional `profile`
- `POST /api/agent/listings/import` — listing upsert by slug + `type`
- `POST /api/agent/publish` `{publish:true}` — site publish run
- `GET  /api/agent/export/summary`, `GET /api/agent/export/public` —
  backup/export read (full public content snapshot)
- `POST /api/agent/request` `{method, path, body, confirm}` — generic
  escape hatch to any `/api/agent/*` endpoint

Passthrough (same payloads as the admin panel):

- Articles CRUD: `GET/POST /api/agent/articles`, `PUT/DELETE /api/agent/articles/:id`,
  `GET /api/agent/articles/slug-check?slug=...`,
  `GET/PUT /api/agent/articles/:id/tools`
- Categories/cities: `GET/POST /api/agent/categories`, `PUT/DELETE .../:id`,
  same for `/cities`
- Listings/tools: `GET/POST /api/agent/listings`, `PUT/DELETE .../:id`
- Tool profile/sources/alternatives:
  `GET/PUT /api/agent/tools/:id/profile`,
  `GET/POST /api/agent/tools/:id/sources`, `DELETE .../sources/:sourceId`,
  `GET/POST /api/agent/tools/:id/alternatives`,
  `PUT/DELETE .../alternatives/:alternativeId`
- Comparisons: `GET/POST /api/agent/tool-comparisons`, `PUT/DELETE .../:id`
- Media: `GET /api/agent/media`, `POST /api/agent/media`
  (multipart `file` + `altText`, JPEG/PNG/WebP/AVIF, max 8 MB),
  `PUT /api/agent/media/:id` (alt text), `DELETE .../:id?confirm=true`,
  `GET /api/agent/media/:id/file`
- Moderation + replies + ratings:
  `GET /api/agent/article-comments` (`?status=pending|approved|rejected`),
  `PUT /api/agent/article-comments/:id` `{status?, adminReply?}`,
  `GET /api/agent/reviews`, `PUT /api/agent/reviews/:id` `{status}`,
  `GET /api/agent/tool-qa`, `PUT /api/agent/tool-qa/:id` `{status?, adminReply?}`,
  `DELETE` on each with `?confirm=true`
- Read-only: `GET /api/agent/newsletter`, `GET /api/agent/users`,
  `GET /api/agent/overview`, `GET /api/agent/publish/history`
- SEO/settings write: `GET/PUT /api/agent/pages`,
  `GET/POST /api/agent/redirects`, `DELETE .../:id?confirm=true`,
  `GET/POST /api/agent/search-synonyms`, `PUT/DELETE .../:id`

Errors are JSON `{error, message}`. Validation errors from the shared
schemas return `400 invalid_input` with `issues`.

## Remote MCP (hosted connectors)

Stateless Streamable HTTP JSON-RPC at `POST /mcp`, bearer auth with the
same token. Methods: `initialize`, `ping`, `tools/list`, `tools/call`.
`GET /mcp` returns 405 with usage. Tool names are prefixed `directory_`
(e.g. `directory_import_article`, `directory_set_article_faqs`,
`directory_stats`, `directory_publish_site`, `directory_request`).

Claude (custom connector): add a remote MCP server with URL
`https://example-admin.workers.dev/mcp` and an
`Authorization: Bearer <AGENT_API_TOKEN>` header where the client supports
custom headers; if the client only supports OAuth, use the local stdio
server or the OpenAPI door instead, do not weaken the token check.

ChatGPT (developer mode / connectors): add an MCP server pointing at the
same `/mcp` URL with the bearer header. For a Custom GPT, use Actions
with the OpenAPI spec below instead.

## Local MCP (stdio)

Zero-dependency Node server wrapping the same tool definitions:

```json
{
  "mcpServers": {
    "directory": {
      "command": "node",
      "args": ["C:/path/to/directory-platform/apps/mcp-server/src/index.mjs"],
      "env": {
        "DIRECTORY_AGENT_API_BASE_URL": "https://example-admin.workers.dev",
        "DIRECTORY_AGENT_TOKEN": "<AGENT_API_TOKEN>"
      }
    }
  }
}
```

Claude Code: `claude mcp add directory -e DIRECTORY_AGENT_API_BASE_URL=... -e DIRECTORY_AGENT_TOKEN=... -- node apps/mcp-server/src/index.mjs`

## ChatGPT Actions (Custom GPT)

1. GPT editor → Actions → Import from URL:
   `https://example-admin.workers.dev/api/agent/openapi.json`
   (public spec, contains no data or secrets; static copy in
   `docs/openapi.json`).
2. Authentication: API Key, type Bearer, value = `AGENT_API_TOKEN`.
3. In the GPT instructions, state the safety rules above: draft by
   default, publish only when the owner explicitly says so.

## Claude connectors via OpenAPI

Where a Claude surface accepts an OpenAPI-described connector instead of
MCP, give it the same spec URL and bearer token. Prefer remote MCP when
available; both hit the same guarded endpoints.

## Checklist coverage

Articles CRUD + publish/unpublish, FAQ import/replace, categories, cities,
tools/alternatives/profile/sources/comparisons CRUD, media upload/alt/delete,
comment + Q&A replies and moderation, review/rating moderation, users list
(read), newsletter subscribers (read), settings read + page SEO/redirects/
synonyms write, stats, backup/export read, site publish + history.
Destructive actions require `confirm:true`; publishing requires
`publish:true`; unpublishing requires `unpublish:true`.

Known limits, stated plainly:

- Weekly D1 backup artifacts live in GitHub Actions; the API reports the
  export endpoint and summary, it cannot download Actions artifacts.
- Media upload is REST multipart only (not an MCP tool argument).
- Article list is capped at 100 by the underlying admin handler.

# Tool discovery system

Tools remain `listings.type='tool'`. Migration 0009 adds profile, sources, alternatives, article-tool relations and normalized comparisons. Admin API validates with shared Zod schemas behind existing admin auth/CSRF. Protected export emits only published tools/relations/comparisons and published sources. Astro builds tool and non-empty alternatives pages statically; search index carries pricing, open-source, platforms and Iran availability. No public D1/API dependency, scraping, SSR or second directory.

Stale detection: pricing, Iran and overall verification dates are stored; admin UI should queue `needs_review` and old verified records. No automatic current label is generated.

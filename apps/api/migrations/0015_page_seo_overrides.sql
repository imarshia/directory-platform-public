-- Per-page SEO overrides from the panel «همه صفحات» section, keyed by
-- public path. NULL means keep the page default, so a row changes
-- nothing until a value is set. noindex NULL = default, 1 = noindex,
-- 0 = force index.
CREATE TABLE page_seo_overrides (
  path TEXT PRIMARY KEY,
  meta_title TEXT,
  meta_description TEXT,
  canonical_url TEXT,
  og_title TEXT,
  og_description TEXT,
  og_image TEXT,
  noindex INTEGER,
  updated_at TEXT NOT NULL
);

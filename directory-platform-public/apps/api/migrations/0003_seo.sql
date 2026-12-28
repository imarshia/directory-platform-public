-- Per-page SEO controls and managed redirects.
ALTER TABLE categories ADD COLUMN canonical_url TEXT;
ALTER TABLE categories ADD COLUMN noindex INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cities ADD COLUMN canonical_url TEXT;
ALTER TABLE cities ADD COLUMN noindex INTEGER NOT NULL DEFAULT 0;
ALTER TABLE listings ADD COLUMN canonical_url TEXT;
ALTER TABLE listings ADD COLUMN noindex INTEGER NOT NULL DEFAULT 0;
ALTER TABLE articles ADD COLUMN canonical_url TEXT;
ALTER TABLE articles ADD COLUMN noindex INTEGER NOT NULL DEFAULT 0;

CREATE TABLE redirects (
  id TEXT PRIMARY KEY,
  from_path TEXT NOT NULL UNIQUE,
  to_path TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302, 307, 308)),
  created_at TEXT NOT NULL
);

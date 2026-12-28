-- Directory content schema (the Cloudflare account / D1).
-- Timestamps are ISO-8601 UTC text. Booleans are 0/1 integers.

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  listing_type TEXT CHECK (listing_type IN ('business', 'place', 'tool')),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  meta_title TEXT,
  meta_description TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_categories_status_type ON categories(status, listing_type, sort_order);
CREATE INDEX idx_categories_parent ON categories(parent_id);

CREATE TABLE cities (
  id TEXT PRIMARY KEY,
  province TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  meta_title TEXT,
  meta_description TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_cities_status ON cities(status, province, name);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  alt_text TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_media_created ON media(created_at DESC);

CREATE TABLE listings (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('business', 'place', 'tool')),
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  summary TEXT NOT NULL,
  description TEXT,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  city_id TEXT REFERENCES cities(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  cover_media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  website_url TEXT,
  phone TEXT,
  address TEXT,
  attributes_json TEXT NOT NULL DEFAULT '{}',
  meta_title TEXT,
  meta_description TEXT,
  source_type TEXT NOT NULL DEFAULT 'research'
    CHECK (source_type IN ('personal_experience', 'research', 'official_source', 'community_suggestion')),
  source_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'checked', 'needs_recheck')),
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  UNIQUE (type, slug)
);
CREATE INDEX idx_listings_status_type_updated ON listings(status, type, updated_at DESC, id DESC);
CREATE INDEX idx_listings_category ON listings(category_id, status);
CREATE INDEX idx_listings_city ON listings(city_id, status);

CREATE TABLE articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  excerpt TEXT NOT NULL,
  body TEXT NOT NULL,
  cover_media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  author TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  meta_title TEXT,
  meta_description TEXT,
  source_type TEXT NOT NULL DEFAULT 'research'
    CHECK (source_type IN ('personal_experience', 'research', 'official_source', 'community_suggestion')),
  source_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX idx_articles_status_published ON articles(status, published_at DESC, id DESC);
CREATE INDEX idx_articles_category ON articles(category_id, status);

CREATE TABLE publish_runs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('requested', 'in_progress', 'succeeded', 'failed')),
  requested_by TEXT,
  requested_at TEXT NOT NULL,
  finished_at TEXT,
  detail TEXT
);
CREATE INDEX idx_publish_runs_requested ON publish_runs(requested_at DESC);

-- Article-first taxonomy. One article can belong to several categories at
-- once: a main section, a topic and a city, for example.
CREATE TABLE IF NOT EXISTS article_categories (
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (article_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_article_categories_category
  ON article_categories(category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_article_categories_article
  ON article_categories(article_id, sort_order);

INSERT OR IGNORE INTO article_categories (article_id, category_id, sort_order, created_at)
SELECT id, category_id, 0, updated_at
FROM articles
WHERE category_id IS NOT NULL;

-- The three public sections are ordinary root categories. Articles assigned
-- to them, or to any descendant category, appear on the matching section page.
INSERT OR IGNORE INTO categories
  (id, parent_id, listing_type, name, slug, description, sort_order, status,
   meta_title, meta_description, canonical_url, noindex, created_at, updated_at)
VALUES
  ('cat_businesses', NULL, 'business', 'کسب‌وکارها و خدمات', 'businesses',
   'مقاله‌ها و راهنماهای کسب‌وکارها و خدمات در ایران.', 10, 'published',
   NULL, NULL, NULL, 0, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cat_tools', NULL, 'tool', 'ابزارها و منابع', 'tools',
   'مقاله‌ها و راهنماهای ابزارها، نرم‌افزارها و منابع آنلاین.', 20, 'published',
   NULL, NULL, NULL, 0, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z'),
  ('cat_places', NULL, 'place', 'مکان‌ها و راهنمای شهر', 'places',
   'مقاله‌ها و راهنماهای مکان‌ها و شهرهای ایران.', 30, 'published',
   NULL, NULL, NULL, 0, '2026-12-25T00:00:00.000Z', '2026-12-25T00:00:00.000Z');

UPDATE categories SET listing_type='business', status='published'
WHERE slug='businesses' AND parent_id IS NULL;
UPDATE categories SET listing_type='tool', status='published'
WHERE slug='tools' AND parent_id IS NULL;
UPDATE categories SET listing_type='place', status='published'
WHERE slug='places' AND parent_id IS NULL;

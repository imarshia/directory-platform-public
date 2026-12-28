-- Public article comments with rating and an optional admin reply.
-- One comment per user per article (editing reuses the same row and
-- returns it to moderation). Only approved comments are exported into
-- the public snapshot; pending and rejected rows never leave the API.
CREATE TABLE article_comments (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_reply TEXT,
  reply_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, article_id)
);
CREATE INDEX idx_article_comments_article_status
  ON article_comments(article_id, status, created_at DESC);
CREATE INDEX idx_article_comments_status_created
  ON article_comments(status, created_at DESC);
CREATE INDEX idx_article_comments_user ON article_comments(user_id);

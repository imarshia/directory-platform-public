-- Public user reviews and role separation.
-- Pre-launch the only existing user is the first admin, so every existing
-- user is promoted to admin here. New Google sign-ups get the column
-- default 'user' and can never reach /api/admin/* (enforced in code).
ALTER TABLE "user" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'user'
  CHECK ("role" IN ('admin', 'user'));
UPDATE "user" SET "role" = 'admin';

CREATE TABLE reviews (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, listing_id)
);
CREATE INDEX idx_reviews_listing_status ON reviews(listing_id, status, created_at DESC);
CREATE INDEX idx_reviews_status_created ON reviews(status, created_at DESC);
CREATE INDEX idx_reviews_user ON reviews(user_id);

-- Newsletter subscribers collected from the public footer form.
-- Separate from registered users: subscribing is explicit consent
-- for email marketing.
CREATE TABLE newsletter_subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'footer',
  status TEXT NOT NULL DEFAULT 'subscribed',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_newsletter_subscribers_created
  ON newsletter_subscribers (created_at DESC);

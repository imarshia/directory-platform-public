-- Moderated Q&A on tool pages (/tools/[slug]/) and famous-tool
-- alternatives pages (/tools/[slug]/alternatives/). Users reply to
-- each other via parent_id; every row stays pending until the admin
-- approves it in the panel. Only approved rows are exported into the
-- public snapshot. Additive only; rollback = DROP TABLE tool_qa.
CREATE TABLE tool_qa (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  page_type TEXT NOT NULL CHECK (page_type IN ('tool', 'alternatives')),
  parent_id TEXT REFERENCES tool_qa(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_tool_qa_listing_page_status
  ON tool_qa(listing_id, page_type, status, created_at);
CREATE INDEX idx_tool_qa_parent ON tool_qa(parent_id, status, created_at);
CREATE INDEX idx_tool_qa_status_created ON tool_qa(status, created_at DESC);
CREATE INDEX idx_tool_qa_user ON tool_qa(user_id);

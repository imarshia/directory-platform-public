-- Admin/agent reply on tool Q&A, mirroring article_comments.admin_reply.
-- Additive only; rollback = ALTER TABLE tool_qa DROP COLUMN admin_reply;
-- (and DROP COLUMN admin_replied_at). Existing rows keep NULL = no reply.
ALTER TABLE tool_qa ADD COLUMN admin_reply TEXT;
ALTER TABLE tool_qa ADD COLUMN admin_replied_at TEXT;

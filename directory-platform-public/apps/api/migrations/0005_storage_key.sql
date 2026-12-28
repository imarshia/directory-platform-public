-- Provider-neutral media storage key (NoDisk WebDAV primary, R2 fallback).
-- Forward-only rename; existing keys keep their values, so objects stored
-- under the old column name remain reachable. Rollback: rename the column
-- back to r2_key; no data is lost either way.
ALTER TABLE media RENAME COLUMN r2_key TO storage_key;

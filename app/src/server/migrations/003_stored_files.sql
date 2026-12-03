-- Persist uploaded attachment and avatar bytes in SQLite so single-file
-- replication (Litestream) preserves binary uploads alongside metadata.
CREATE TABLE IF NOT EXISTS stored_files (
  stored_name TEXT PRIMARY KEY,
  bytes BLOB NOT NULL,
  created_at_utc TEXT NOT NULL
);

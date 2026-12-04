CREATE TABLE IF NOT EXISTS matches (
  code TEXT PRIMARY KEY,
  state_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS matches_updated_at ON matches(updated_at);

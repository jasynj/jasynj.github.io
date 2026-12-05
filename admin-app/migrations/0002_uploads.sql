-- Pictures uploaded but not yet published, as base64. Publishing commits them and removes them.
CREATE TABLE uploads (
  path TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL
);

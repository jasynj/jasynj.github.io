-- One draft: the document being edited, and the repo version it started from.
CREATE TABLE draft (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  branch TEXT NOT NULL,
  doc TEXT NOT NULL,
  base_doc TEXT NOT NULL,
  base_sha TEXT NOT NULL,
  revision TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

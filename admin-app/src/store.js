// The draft row in D1.

const COLUMNS = ["branch", "doc", "base_doc", "base_sha", "revision", "updated_at"];

export function createStore(db) {
  return {
    get: () => db.prepare(`SELECT ${COLUMNS.join(", ")} FROM draft WHERE id = 1`).first(),
    replace: (row) =>
      db
        .prepare(`INSERT OR REPLACE INTO draft (id, ${COLUMNS.join(", ")}) VALUES (1, ${COLUMNS.map(() => "?").join(", ")})`)
        .bind(...COLUMNS.map((column) => row[column]))
        .run(),
  };
}

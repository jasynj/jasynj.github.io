// The draft row and the pending pictures in D1.

const COLUMNS = ["branch", "doc", "base_doc", "base_sha", "revision", "updated_at"];

export function createStore(db) {
  return {
    get: () => db.prepare(`SELECT ${COLUMNS.join(", ")} FROM draft WHERE id = 1`).first(),
    replace: (row) =>
      db
        .prepare(`INSERT OR REPLACE INTO draft (id, ${COLUMNS.join(", ")}) VALUES (1, ${COLUMNS.map(() => "?").join(", ")})`)
        .bind(...COLUMNS.map((column) => row[column]))
        .run(),

    addUpload: (path, data, at) =>
      db.prepare("INSERT OR IGNORE INTO uploads (path, data, created_at) VALUES (?, ?, ?)").bind(path, data, at).run(),
    getUpload: async (path) => (await db.prepare("SELECT data FROM uploads WHERE path = ?").bind(path).first())?.data ?? null,
    uploadPaths: async () => (await db.prepare("SELECT path FROM uploads").all()).results.map((row) => row.path),
    async removeUploads(paths) {
      if (!paths.length) return;
      const marks = paths.map(() => "?").join(", ");
      await db.prepare(`DELETE FROM uploads WHERE path IN (${marks})`).bind(...paths).run();
    },
  };
}

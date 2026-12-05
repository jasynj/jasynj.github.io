// What can be done with the draft. `store` holds it and `github` is the repo, so this
// file knows nothing about D1 or HTTP.

import { Problem } from "./errors.js";
import { CONTENT_PATH, blobSha } from "./github.js";

const MAX_BYTES = 1_000_000;

// Keeps the file's own layout: 2-space indent, and a final newline only if it had one.
export function serialize(doc, previous) {
  return JSON.stringify(doc, null, 2) + (previous.endsWith("\n") ? "\n" : "");
}

const compact = (text) => JSON.stringify(JSON.parse(text));
const hasChanges = (row) => compact(row.doc) !== compact(row.base_doc);

// Enough to keep a broken document away from the site. Field-by-field checks come with the editors.
export function checkShape(doc) {
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isObject(doc)) throw new Problem("The content has to be a JSON object.");
  if (!isObject(doc.profile)) throw new Problem('"profile" has to be an object.');
  for (const key of ["experience", "projects", "projectCategories"]) {
    if (!Array.isArray(doc[key])) throw new Problem(`"${key}" has to be a list.`);
    if (!doc[key].every(isObject)) throw new Problem(`Every item in "${key}" has to be an object.`);
  }
  if (new TextEncoder().encode(JSON.stringify(doc)).length > MAX_BYTES) throw new Problem("The content is too large.", 413);
}

export function createDrafts({ store, github, branch }) {
  const view = (row, outdated) => ({
    doc: JSON.parse(row.doc),
    revision: row.revision,
    updatedAt: row.updated_at,
    changed: hasChanges(row),
    outdated,
    branch,
  });

  // Starts the draft over from what is in the repo.
  async function discard() {
    const { text, sha } = await github.readContent();
    const row = {
      branch,
      doc: text,
      base_doc: text,
      base_sha: sha,
      revision: crypto.randomUUID(),
      updated_at: new Date().toISOString(),
    };
    await store.replace(row);
    return view(row, false);
  }

  // The saved draft, if it is for this branch and the caller has seen its latest version.
  async function current(revision) {
    const row = await store.get();
    if (!row || row.branch !== branch || row.revision !== revision) {
      throw new Problem("The draft changed somewhere else. Reload the page.", 409);
    }
    return row;
  }

  return {
    discard,

    async open() {
      const row = await store.get();
      if (!row || row.branch !== branch) return discard();
      let remote;
      try {
        remote = await github.readContent();
      } catch {
        return view(row, null); // GitHub unreachable: the draft is still editable.
      }
      if (remote.sha === row.base_sha) return view(row, false);
      // Nothing of yours to lose, so just follow the repo.
      return hasChanges(row) ? view(row, true) : discard();
    },

    async save(doc, revision) {
      checkShape(doc);
      const row = await current(revision);
      const next = {
        ...row,
        doc: serialize(doc, row.base_doc),
        revision: crypto.randomUUID(),
        updated_at: new Date().toISOString(),
      };
      await store.replace(next);
      return view(next, false);
    },

    async publish(revision) {
      const row = await current(revision);
      if (!hasChanges(row)) return { commit: null, draft: view(row, false) };

      const doc = JSON.parse(row.doc);
      checkShape(doc);
      const text = serialize(doc, row.base_doc);
      const commit = await github.commit({
        files: [{ path: CONTENT_PATH, content: text }],
        message: "content: update from the admin",
        expectedContentSha: row.base_sha,
      });
      const next = { ...row, doc: text, base_doc: text, base_sha: await blobSha(text) };
      await store.replace(next);
      return { commit, draft: view(next, false) };
    },
  };
}

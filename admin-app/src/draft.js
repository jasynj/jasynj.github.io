// What can be done with the draft. `store` holds it and `github` is the repo, so this
// file knows nothing about D1 or HTTP.

import { published } from "../public/changes.js";
import { Problem } from "./errors.js";
import { CONTENT_PATH, blobSha } from "./github.js";
import { COLLECTIONS, validate } from "../public/validate.js";
import { saveUpload } from "./uploads.js";

const MAX_BYTES = 1_000_000;
// Keeps one publish within the Workers Free plan's request limits.
export const MAX_PICTURES = 15;

// Every picture path the published file points at.
function picturePaths(doc) {
  const paths = new Set();
  JSON.stringify(doc, (key, value) => {
    if ((key === "src" || key === "thumbnail") && value) paths.add(value);
    return value;
  });
  return paths;
}

// Keeps the file's own layout: 2-space indent, and a final newline only if it had one.
export function serialize(doc, previous) {
  return JSON.stringify(doc, null, 2) + (previous.endsWith("\n") ? "\n" : "");
}

export { published };

// Hidden entries exist only in the draft, so they are carried onto whatever is loaded from the
// repo, in their old places. One that is also in the repo stays hidden.
export function keepHidden(fresh, old) {
  const next = { ...fresh };
  for (const key of COLLECTIONS) {
    const hidden = old[key].map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.hidden);
    const list = fresh[key].filter((entry) => !hidden.some((h) => h.entry.id === entry.id));
    for (const { entry, index } of hidden) list.splice(index, 0, entry);
    next[key] = list;
  }
  return next;
}

const compact = (text) => JSON.stringify(JSON.parse(text));
const hasChanges = (row) => JSON.stringify(published(JSON.parse(row.doc))) !== compact(row.base_doc);

// Enough to keep the draft usable. Field-by-field checks (validate.js) run before publishing.
export function checkShape(doc) {
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isObject(doc)) throw new Problem("The content has to be a JSON object.");
  if (!isObject(doc.profile)) throw new Problem('"profile" has to be an object.');
  for (const key of ["experience", "projects", "projectCategories"]) {
    if (!Array.isArray(doc[key])) throw new Problem(`"${key}" has to be a list.`);
    if (!doc[key].every(isObject)) throw new Problem(`Every item in "${key}" has to be an object.`);
  }
  for (const key of ["leadership", "skills"]) {
    if (doc[key] !== undefined && !(Array.isArray(doc[key]) && doc[key].every(isObject))) {
      throw new Problem(`"${key}" has to be a list of objects.`);
    }
  }
  if (new TextEncoder().encode(JSON.stringify(doc)).length > MAX_BYTES) throw new Problem("The content is too large.", 413);
}

export function createDrafts({ store, github, branch }) {
  const ids = (text) => {
    const doc = JSON.parse(text);
    return Object.fromEntries([...COLLECTIONS, "projectCategories"].map((key) => [key, doc[key].map((entry) => entry.id)]));
  };
  const view = (row, outdated) => ({
    doc: JSON.parse(row.doc),
    publishedIds: ids(row.base_doc),
    base: JSON.parse(row.base_doc),
    revision: row.revision,
    updatedAt: row.updated_at,
    changed: hasChanges(row),
    outdated,
    branch,
  });

  // Starts the draft over from what is in the repo.
  async function discard() {
    const { text, sha } = await github.readContent();
    const old = await store.get();
    const doc =
      old?.branch === branch ? serialize(keepHidden(JSON.parse(text), JSON.parse(old.doc)), text) : text;
    const row = {
      branch,
      doc,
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

  // Files a new version points at that aren't published now, waiting to be, or on the branch.
  async function missingPictures(doc, baseText) {
    const known = new Set([...picturePaths(JSON.parse(baseText)), ...(await store.uploadPaths())]);
    const unknown = [...picturePaths(doc)].filter((path) => !known.has(path) && !/^([a-z]+:|\/\/)/i.test(path));
    if (!unknown.length) return [];
    const files = await github.listFiles();
    return unknown.filter((path) => !files.has(path.replace(/^\.?\//, "")));
  }

  return {
    discard,
    upload: (details, data) => saveUpload(store, details, data),
    history: () => github.history(),

    // Loads an earlier content.json as unpublished changes. Nothing is published here.
    async restore(sha, revision) {
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Problem("That isn't a version id.");
      const row = await current(revision);
      const [past, now] = await Promise.all([github.readContent(sha), github.readContent()]);
      let doc;
      try {
        doc = JSON.parse(past.text);
        checkShape(doc);
      } catch {
        throw new Problem("That version uses an older layout of the file, so it can't be loaded.", 422);
      }
      const restored = keepHidden(doc, JSON.parse(row.doc));
      const next = {
        ...row,
        doc: serialize(restored, now.text),
        base_doc: now.text,
        base_sha: now.sha,
        revision: crypto.randomUUID(),
        updated_at: new Date().toISOString(),
      };
      await store.replace(next);
      return { draft: view(next, false), missing: await missingPictures(published(restored), now.text) };
    },

    // Exactly the file that publishing the saved draft would write.
    async previewContent() {
      let row = await store.get();
      if (!row || row.branch !== branch) {
        await discard();
        row = await store.get();
      }
      return serialize(published(JSON.parse(row.doc)), row.base_doc);
    },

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
      const problems = validate(doc);
      if (problems.length) {
        const [first] = problems;
        throw new Problem(`Not published. ${problems.length} to fix, starting with "${first.where}": ${first.message}`, 422);
      }
      const out = published(doc);
      const missing = await missingPictures(out, row.base_doc);
      if (missing.length) {
        throw new Problem(`Not published. Files it uses that aren't in the repo: ${missing.length}, starting with ${missing[0]}. Upload again or remove.`, 422);
      }
      const text = serialize(out, row.base_doc);
      // Only pictures the published file uses go up. A hidden entry's stay in D1.
      const used = picturePaths(out);
      const pictures = (await store.uploadPaths()).filter((path) => used.has(path));
      if (pictures.length > MAX_PICTURES) {
        throw new Problem(`That's ${pictures.length} new pictures. Publish at most ${MAX_PICTURES} at a time (hide some entries first).`, 422);
      }
      const commit = await github.commit({
        files: [
          { path: CONTENT_PATH, content: text },
          ...pictures.map((path) => ({ path, base64: () => store.getUpload(path) })),
        ],
        message: "content: update from the admin",
        expectedContentSha: row.base_sha,
      });
      await store.removeUploads(pictures);
      // The draft keeps its hidden entries; only the starting point moves.
      const next = { ...row, base_doc: text, base_sha: await blobSha(text) };
      await store.replace(next);
      return { commit, draft: view(next, false) };
    },
  };
}

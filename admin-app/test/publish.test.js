import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleApi } from "../src/api.js";
import { createDrafts, serialize } from "../src/draft.js";
import { blobSha, createGitHub } from "../src/github.js";
import { createStore } from "../src/store.js";

const realContent = readFileSync(new URL("./fixtures/content.json", import.meta.url), "utf8");

// The real store and SQL, on an in-memory SQLite that answers like D1.
function memoryStore() {
  const db = new DatabaseSync(":memory:");
  for (const migration of ["0001_draft", "0002_uploads"]) {
    db.exec(readFileSync(new URL(`../migrations/${migration}.sql`, import.meta.url), "utf8"));
  }
  return createStore({
    prepare(sql) {
      const statement = db.prepare(sql);
      let values = [];
      return {
        bind(...next) { values = next; return this; },
        first: async () => statement.get(...values) ?? null,
        run: async () => statement.run(...values),
        all: async () => ({ results: statement.all(...values) }),
      };
    },
  });
}

// A one-file GitHub: enough of the API to commit content.json.
async function fakeGitHub(text) {
  const repo = { text, head: "c0", commits: [], files: { c0: text }, moveOnUpdate: false, requests: [], blobs: [], tree: [] };
  const trees = {};
  repo.editOutside = (next) => {
    repo.head = `outside-${repo.commits.length}`;
    repo.text = repo.files[repo.head] = next;
  };
  repo.fetch = async (url, { method, body }) => {
    const path = url.split("/repos/me/site/")[1];
    repo.requests.push(`${method} ${path}`);
    const input = body && JSON.parse(body);
    const ok = (data) => Response.json(data);

    if (path.startsWith("contents/")) {
      const ref = new URL(url).searchParams.get("ref");
      const found = repo.files[ref] ?? repo.text;
      return ok({ content: Buffer.from(found).toString("base64"), sha: await blobSha(found) });
    }
    if (path === "git/ref/heads/admin-test") return ok({ object: { sha: repo.head } });
    if (path.startsWith("commits?")) {
      const commit = { message: "content: update\n\nbody", committer: { date: "2026-12-04T10:00:00Z" } };
      return ok([{ sha: "abc", commit, html_url: "https://github.test/abc" }]);
    }
    if (path === "git/trees/admin-test?recursive=1") {
      return ok({ tree: (repo.branchFiles ?? []).map((file) => ({ path: file, type: "blob" })) });
    }
    if (method === "GET" && path.startsWith("git/commits/")) {
      return ok({ tree: { sha: await blobSha(repo.files[path.split("/").pop()]) } });
    }
    if (path === "git/blobs") {
      repo.blobs.push(input);
      return ok({ sha: `blob${repo.blobs.length}` });
    }
    if (path === "git/trees") {
      repo.tree = input.tree;
      const sha = await blobSha(input.tree[0].content);
      trees[sha] = input.tree[0].content;
      return ok({ sha });
    }
    if (path === "git/commits") {
      const sha = `c${repo.commits.length + 1}`;
      repo.files[sha] = trees[input.tree];
      repo.commits.push({ sha, message: input.message, parents: input.parents });
      return ok({ sha });
    }
    if (method === "PATCH") {
      assert.equal(input.force, false);
      if (repo.moveOnUpdate) return Response.json({ message: "Update is not a fast forward" }, { status: 422 });
      repo.head = input.sha;
      repo.text = repo.files[input.sha];
      return ok({});
    }
    return Response.json({ message: "Not Found" }, { status: 404 });
  };
  return repo;
}

async function setup({ text = realContent, token = "t", branch = "admin-test", store = memoryStore() } = {}) {
  const repo = await fakeGitHub(text);
  const github = createGitHub({ repo: "me/site", branch, token, fetch: repo.fetch });
  return { repo, github, store, drafts: createDrafts({ store, github, branch }) };
}

test("blobSha matches Git's own id for the content file", async () => {
  const expected = execFileSync("git", ["hash-object", "--stdin"], { input: realContent }).toString().trim();
  assert.equal(await blobSha(realContent), expected);
});

test("rewriting the real content file changes no bytes", () => {
  assert.equal(serialize(JSON.parse(realContent), realContent), realContent);
});

test("a new draft matches the repo, and publishing it makes no commit", async () => {
  const { drafts, repo } = await setup();
  const draft = await drafts.open();
  assert.equal(draft.changed, false);
  const result = await drafts.publish(draft.revision);
  assert.equal(result.commit, null);
  assert.equal(repo.commits.length, 0);
});

test("one edit makes one commit that changes one line", async () => {
  const { drafts, repo } = await setup();
  const draft = await drafts.open();
  draft.doc.profile.education.gpa = "4.00 / 4.00";
  const saved = await drafts.save(draft.doc, draft.revision);
  assert.equal(saved.changed, true);

  const { commit, draft: after } = await drafts.publish(saved.revision);
  assert.match(commit.url, /commit\/c1$/);
  assert.equal(after.changed, false);
  assert.deepEqual(repo.commits, [{ sha: "c1", message: "content: update from the admin", parents: ["c0"] }]);
  const before = realContent.split("\n");
  assert.equal(repo.text.split("\n").filter((line, i) => line !== before[i]).length, 1);

  // The published version is the new starting point, so a second edit publishes too.
  assert.equal((await drafts.open()).outdated, false);
});

test("an outside change blocks publishing and keeps both versions", async () => {
  const { drafts, repo } = await setup();
  const draft = await drafts.open();
  draft.doc.profile.schedule = "https://example.com/mine";
  const saved = await drafts.save(draft.doc, draft.revision);
  const theirs = realContent.replace("Grambling, LA", "Atlanta, GA");
  repo.editOutside(theirs);

  assert.equal((await drafts.open()).outdated, true);
  await assert.rejects(drafts.publish(saved.revision), { status: 409 });
  assert.equal(repo.text, theirs);
  assert.equal(repo.commits.length, 0);
  assert.equal((await drafts.discard()).outdated, false);
});

test("an untouched draft follows an outside change by itself", async () => {
  const { drafts, repo } = await setup();
  await drafts.open();
  repo.editOutside(realContent.replace('"May 2028"', '"May 2027"'));
  const next = await drafts.open();
  assert.equal(next.doc.profile.education.graduation, "May 2027");
  assert.equal(next.changed, false);
});

test("a branch that moves mid-publish is reported, and the draft is kept", async () => {
  const { drafts, repo } = await setup();
  const draft = await drafts.open();
  draft.doc.skills = [];
  const saved = await drafts.save(draft.doc, draft.revision);
  repo.moveOnUpdate = true;
  await assert.rejects(drafts.publish(saved.revision), { status: 409 });
  assert.equal((await drafts.open()).changed, true);
});

test("a stale tab can't save or publish over a newer draft", async () => {
  const { drafts } = await setup();
  const first = await drafts.open();
  await drafts.save({ ...first.doc, skills: [] }, first.revision);
  await assert.rejects(drafts.save(first.doc, first.revision), { status: 409 });
  await assert.rejects(drafts.publish(first.revision), { status: 409 });
});

test("a draft from another branch is never published to this one", async () => {
  const store = memoryStore();
  const test_ = await setup({ store });
  const draft = await test_.drafts.open();
  const saved = await test_.drafts.save({ ...draft.doc, skills: [] }, draft.revision);

  const main = await setup({ store, branch: "main" });
  await assert.rejects(main.drafts.publish(saved.revision), { status: 409 });
  assert.equal((await main.drafts.open()).changed, false);
});

test("a document that would break the site isn't saved", async () => {
  const { drafts } = await setup();
  const { doc, revision } = await drafts.open();
  for (const bad of [null, [], { ...doc, projects: {} }, { ...doc, profile: undefined }, { ...doc, experience: [null] }]) {
    await assert.rejects(drafts.save(bad, revision), { status: 400 });
  }
});

test("without a token the draft loads but nothing can be published", async () => {
  const { drafts, repo } = await setup({ token: "" });
  const draft = await drafts.open();
  const saved = await drafts.save({ ...draft.doc, skills: [] }, draft.revision);
  await assert.rejects(drafts.publish(saved.revision), { status: 503 });
  assert.equal(repo.commits.length, 0);
});

test("only content and pictures can be written", async () => {
  const { github, repo } = await setup();
  for (const path of ["index.html", "src/main.js", "assets/images/..", "assets/images/../../index.html", "assets/resume/x.pdf"]) {
    await assert.rejects(github.commit({ files: [{ path, content: "x" }], message: "m", expectedContentSha: "x" }), { status: 400 }, path);
  }
  assert.equal(repo.requests.length, 0);
});

test("the API answers with the draft, and with a readable error", async () => {
  const { drafts } = await setup();
  const call = (method, path, body) => handleApi(new Request(`https://a.example${path}`, { method, body }), drafts);

  assert.equal((await call("GET", "/api/draft")).status, 200);
  assert.equal((await call("GET", "/api/nothing")).status, 404);
  assert.equal((await call("PUT", "/api/draft", "{oops")).status, 400);
  const stale = await call("POST", "/api/publish", JSON.stringify({ revision: "old" }));
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /Reload/);
});

test("hiding an entry removes it from the site but keeps it through publish and discard", async () => {
  const { drafts, repo } = await setup();
  const first = await drafts.open();
  first.doc.projects[1].hidden = true;
  const saved = await drafts.save(first.doc, first.revision);
  assert.equal(saved.changed, true);

  const { draft } = await drafts.publish(saved.revision);
  assert.ok(!repo.text.includes('"fitsync"') && !repo.text.includes('"hidden"'));
  assert.equal(draft.changed, false);
  assert.equal(draft.doc.projects[1].id, "fitsync");

  repo.editOutside(repo.text.replace('"May 2028"', '"May 2027"'));
  const followed = await drafts.open();
  assert.equal(followed.doc.profile.education.graduation, "May 2027");
  assert.equal(followed.doc.projects[1].hidden, true);
  assert.equal((await drafts.discard()).doc.projects[1].hidden, true);
});

test("a new hidden entry is saved without anything to publish", async () => {
  const { drafts } = await setup();
  const { doc, revision } = await drafts.open();
  doc.projects.push({ id: "later", hidden: true });
  const saved = await drafts.save(doc, revision);
  assert.equal(saved.changed, false);
  assert.equal((await drafts.publish(saved.revision)).commit, null);
});

test("an entry the site would drop is saved but not published", async () => {
  const { drafts, repo } = await setup();
  const { doc, revision } = await drafts.open();
  doc.projects[0].summary = "";
  const saved = await drafts.save(doc, revision);
  await assert.rejects(drafts.publish(saved.revision), { status: 422 });
  assert.equal(repo.commits.length, 0);
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString("base64");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");

test("publishing commits the pictures in use with the content, then lets go of them", async () => {
  const { drafts, repo, store } = await setup();
  const { path: cover } = await drafts.upload({ folder: "images", name: "cover" }, JPEG);
  const { path: unused } = await drafts.upload({ folder: "logos", name: "unused" }, PNG);

  const first = await drafts.open();
  first.doc.projects[0].image = { src: cover, alt: "", focus: "50% 30%" };
  first.doc.projects.push({ id: "later", hidden: true, image: { src: unused, alt: "" } });
  const saved = await drafts.save(first.doc, first.revision);
  await drafts.publish(saved.revision);

  assert.deepEqual(repo.blobs, [{ encoding: "base64", content: JPEG }]);
  assert.deepEqual(repo.tree.map((e) => e.path), ["data/content.json", cover]);
  assert.equal(repo.tree[1].sha, "blob1");
  assert.equal(repo.commits.length, 1);
  // The hidden entry's picture waits until the entry is published.
  assert.deepEqual(await store.uploadPaths(), [unused]);
});

test("pictures stay in the draft when publishing fails", async () => {
  const { drafts, repo, store } = await setup();
  const { path } = await drafts.upload({ folder: "images", name: "cover" }, JPEG);
  const first = await drafts.open();
  first.doc.projects[0].image = { src: path, alt: "" };
  const saved = await drafts.save(first.doc, first.revision);
  repo.moveOnUpdate = true;
  await assert.rejects(drafts.publish(saved.revision), { status: 409 });
  assert.deepEqual(await store.uploadPaths(), [path]);
});

test("too many new pictures at once are refused before anything is sent", async () => {
  const { drafts, repo } = await setup();
  const first = await drafts.open();
  const media = [];
  for (let i = 0; i <= 15; i++) {
    const data = Buffer.from([0xff, 0xd8, 0xff, 0xe0, i, 0]).toString("base64");
    media.push({ src: (await drafts.upload({ folder: "images", name: "p" }, data)).path, alt: "" });
  }
  first.doc.experience[0].media = media;
  const saved = await drafts.save(first.doc, first.revision);
  await assert.rejects(drafts.publish(saved.revision), { status: 422 });
  assert.equal(repo.requests.filter((r) => r.startsWith("POST")).length, 0);
});

test("the API takes a picture as plain text", async () => {
  const { drafts } = await setup();
  const response = await handleApi(
    new Request("https://a.example/api/uploads?folder=images&name=hello.jpg", { method: "POST", body: JPEG }),
    drafts
  );
  assert.equal(response.status, 200);
  assert.match((await response.json()).path, /^assets\/images\/hello-/);
});

test("the preview's content is exactly what publishing then writes", async () => {
  const { drafts, repo } = await setup();
  const first = await drafts.open();
  first.doc.projects[0].summary = "Previewed.";
  first.doc.projects[1].hidden = true;
  await drafts.save(first.doc, first.revision);
  const preview = await drafts.previewContent();
  await drafts.publish((await drafts.open()).revision);
  assert.equal(repo.text, preview);
});

// A GitHub with two versions of content.json, plus the files on the branch.
async function withHistory(past, { files = [] } = {}) {
  const old = "a".repeat(40);
  const context = await setup();
  context.repo.files[old] = past;
  context.repo.branchFiles = files;
  return { ...context, old };
}

test("restoring loads a past version as unpublished changes, and publishing writes it back", async () => {
  const older = JSON.parse(realContent);
  older.projects[0].summary = "The old summary.";
  const text = serialize(older, realContent);
  const { drafts, repo, old } = await withHistory(text);
  const first = await drafts.open();

  const { draft, missing } = await drafts.restore(old, first.revision);
  assert.deepEqual(missing, []);
  assert.equal(draft.changed, true);
  assert.equal(draft.doc.projects[0].summary, "The old summary.");
  assert.equal(repo.commits.length, 0);

  await drafts.publish(draft.revision);
  assert.equal(repo.text, text);
});

test("an entry hidden now stays hidden in a restored version", async () => {
  const { drafts, old } = await withHistory(realContent);
  const first = await drafts.open();
  const [hidden] = first.doc.projects;
  hidden.hidden = true;
  hidden.summary = "Unfinished rewrite.";
  const saved = await drafts.save(first.doc, first.revision);

  const { draft } = await drafts.restore(old, saved.revision);
  const matches = draft.doc.projects.filter((p) => p.id === hidden.id);
  assert.deepEqual(matches, [hidden]);
});

test("a version in an older layout is refused and the draft is left alone", async () => {
  const { drafts, old } = await withHistory('{"profile":{},"blocks":[]}');
  const first = await drafts.open();
  await assert.rejects(drafts.restore(old, first.revision), /older layout/);
  assert.equal((await drafts.open()).revision, first.revision);
});

test("restore needs a real version id and the latest draft", async () => {
  const { drafts, old } = await withHistory(realContent);
  const first = await drafts.open();
  await assert.rejects(drafts.restore("main", first.revision), /version id/);
  await assert.rejects(drafts.restore(old, "stale"), /somewhere else/);
});

test("pictures that are gone from the branch are reported, and block publishing", async () => {
  const older = JSON.parse(realContent);
  older.projects[0].image = { src: "assets/images/long-gone.jpg", alt: "x" };
  older.projects[1].image = { src: "assets/images/still-here.jpg", alt: "x" };
  older.projects[2].image = { src: "https://example.test/elsewhere.jpg", alt: "x" };
  const { drafts, repo, old } = await withHistory(serialize(older, realContent), { files: ["assets/images/still-here.jpg"] });
  const first = await drafts.open();

  const { draft, missing } = await drafts.restore(old, first.revision);
  assert.deepEqual(missing, ["assets/images/long-gone.jpg"]);
  await assert.rejects(drafts.publish(draft.revision), /long-gone\.jpg/);
  assert.equal(repo.commits.length, 0);
});

test("history lists the commits to content.json on the branch", async () => {
  const { drafts, repo } = await setup();
  assert.deepEqual(await drafts.history(), [
    { sha: "abc", message: "content: update", date: "2026-12-04T10:00:00Z", url: "https://github.test/abc" },
  ]);
  assert.ok(repo.requests.includes("GET commits?sha=admin-test&path=data/content.json&per_page=30"));
});

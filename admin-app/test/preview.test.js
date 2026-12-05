import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { changes } from "../public/changes.js";
import { createGitHub } from "../src/github.js";
import { handlePreview, previewHeaders } from "../src/preview.js";

const content = () => JSON.parse(readFileSync(new URL("../../data/content.json", import.meta.url), "utf8"));
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString("base64");

function setup() {
  const asked = [];
  const files = { "index.html": "<head><title>Me</title></head><body><main></main></body>", "src/main.js": "export {}" };
  const context = {
    store: { getUpload: async (path) => (path === "assets/images/new-1.jpg" ? JPEG : null) },
    drafts: { previewContent: async () => '{"draft":true}' },
    github: { readFile: async (path) => (asked.push(path), path in files ? new Response(files[path]) : null) },
  };
  return { asked, get: (path) => handlePreview(path, context) };
}

test("the preview is the branch's page, marked, with the draft's content", async () => {
  const { get, asked } = setup();
  const page = await (await get("")).text();
  assert.match(page, /<title>Preview: Me<\/title>/);
  assert.match(page, /preview-banner\.css/);
  assert.match(page, /Preview, not published<\/p><\/body>/);
  assert.equal(await (await get("data/content.json")).text(), '{"draft":true}');
  assert.equal((await get("src/main.js")).headers.get("Content-Type"), "text/javascript; charset=utf-8");
  assert.deepEqual(asked, ["index.html", "src/main.js"]);
});

test("a picture not yet published comes from the draft", async () => {
  const { get, asked } = setup();
  const response = await get("assets/images/new-1.jpg");
  assert.equal(Buffer.from(await response.arrayBuffer()).toString("base64"), JPEG);
  assert.equal(asked.length, 0);
});

test("only the site's own files are served", async () => {
  const { get, asked } = setup();
  const refused = ["admin-app/src/index.js", "CLAUDE.md", ".gitignore", "src/../admin-app/wrangler.jsonc", "src/.env.js", "data/schema.sql", "src//x"];
  for (const path of refused) assert.equal((await get(path)).status, 404, path);
  assert.equal(asked.length, 0);
  assert.equal((await get("src/missing.js")).status, 404);
});

test("the preview's scripts can't reach the admin's API", () => {
  const policy = previewHeaders("https://admin.example")["Content-Security-Policy"];
  assert.match(policy, /connect-src https:\/\/admin\.example\/preview\/;/);
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /form-action 'none'/);
});

test("files are read from the branch with the token", async () => {
  const requests = [];
  const github = createGitHub({
    repo: "me/site",
    branch: "admin-test",
    token: "t",
    fetch: async (url, options) => {
      requests.push({ url, auth: options.headers.Authorization, accept: options.headers.Accept });
      return url.includes("gone") ? new Response("{}", { status: 404 }) : new Response("bytes");
    },
  });
  assert.equal(await (await github.readFile("assets/images/a b.png")).text(), "bytes");
  assert.equal(await github.readFile("gone.png"), null);
  assert.deepEqual(requests[0], {
    url: "https://api.github.com/repos/me/site/contents/assets/images/a%20b.png?ref=admin-test",
    auth: "Bearer t",
    accept: "application/vnd.github.raw+json",
  });
});

test("an untouched draft has nothing in its change list", () => {
  assert.deepEqual(changes(content(), content()), []);
});

test("the change list names each thing that publishing would change", () => {
  const base = content();
  const doc = content();
  doc.experience[0].summary = "New words.";
  doc.experience[1].hidden = true;
  doc.projects.splice(1, 1); // FitSync
  doc.projects.push({ id: "new-one", name: "New one", category: "personal", summary: "x" });
  doc.projects.push({ id: "secret", name: "Secret", hidden: true });
  [doc.projects[5], doc.projects[6]] = [doc.projects[6], doc.projects[5]];
  doc.projectCategories[0].label = "Internships";
  doc.profile.education.gpa = "4.00";
  doc.skills[0].items.push("Rust");

  assert.deepEqual(changes(base, doc), [
    `Changed experience: ${base.experience[0].role} · Meta (summary)`,
    `Hidden from the site, experience: ${base.experience[1].role} · ${base.experience[1].org}`,
    "Added project: New one",
    "Deleted, project: FitSync",
    "Reordered projects",
    "Renamed project row: Internship Projects → Internships",
    "Changed profile: education",
    "Changed skill groups",
  ]);
});

test("a difference only in order is still reported", () => {
  const doc = content();
  const { summary, ...rest } = doc.projects[0];
  doc.projects[0] = { ...rest, summary };
  assert.deepEqual(changes(content(), doc), ["Only the order of things in the file changed"]);
});

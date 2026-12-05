import { test } from "node:test";
import assert from "node:assert/strict";
import { fit, focusAt, parseFocus, previewUrl } from "../public/pictures.js";
import { handleMedia } from "../src/media.js";
import { MAX_BASE64, saveUpload } from "../src/uploads.js";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString("base64");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");

function shelf() {
  const files = new Map();
  return {
    files,
    addUpload: async (path, data) => files.set(path, data),
    getUpload: async (path) => files.get(path) ?? null,
  };
}

test("large pictures shrink and small ones are left alone", () => {
  assert.deepEqual(fit(6000, 4000, 1600, 2400), { width: 1600, height: 1067 });
  assert.deepEqual(fit(3000, 6000, 1600, 2400), { width: 1200, height: 2400 });
  assert.deepEqual(fit(640, 360, 1600, 2400), { width: 640, height: 360 });
});

test("a click becomes a focus the site accepts", () => {
  assert.equal(focusAt(100, 90, 400, 180), "25% 50%");
  assert.equal(focusAt(-5, 999, 400, 180), "0% 100%");
  assert.deepEqual(parseFocus("56% 40%"), [56, 40]);
  assert.equal(parseFocus("left top"), null);
});

test("previews load only the site's pictures or https ones", () => {
  assert.equal(previewUrl("assets/images/a.jpg"), "/media/assets/images/a.jpg");
  assert.equal(previewUrl("https://example.com/a.jpg"), "https://example.com/a.jpg");
  for (const path of ["", undefined, "javascript:1", "assets/resume/x.pdf", "assets/images/a/b.jpg"]) {
    assert.equal(previewUrl(path), "", String(path));
  }
});

test("an upload gets a safe new name from its content", async () => {
  const store = shelf();
  const { path } = await saveUpload(store, { folder: "images", name: "My Team (final).PNG" }, JPEG);
  assert.match(path, /^assets\/images\/my-team-final-[0-9a-f]{8}\.jpg$/);
  const logo = await saveUpload(store, { folder: "logos", name: "../../.." }, PNG);
  assert.match(logo.path, /^assets\/logos\/picture-[0-9a-f]{8}\.png$/);
  // The same picture twice is the same file.
  assert.equal((await saveUpload(store, { folder: "images", name: "My Team (final).PNG" }, JPEG)).path, path);
  assert.equal(store.files.size, 2);
});

test("anything but a JPEG or PNG of a sensible size is refused", async () => {
  const store = shelf();
  const svg = Buffer.from("<svg onload=alert(1)>").toString("base64");
  for (const [folder, data] of [["images", svg], ["images", ""], ["images", `${JPEG}"}`], ["resume", JPEG]]) {
    await assert.rejects(saveUpload(store, { folder, name: "x" }, data), { status: 400 });
  }
  await assert.rejects(saveUpload(store, { folder: "images", name: "x" }, "/9j/".repeat(MAX_BASE64 / 4 + 1)), { status: 413 });
  assert.equal(store.files.size, 0);
});

test("the admin shows a pending picture from the draft and the rest from the branch", async () => {
  const store = shelf();
  const { path } = await saveUpload(store, { folder: "images", name: "new" }, JPEG);
  const asked = [];
  const context = {
    store,
    repo: "me/site",
    branch: "admin-test",
    fetch: async (url) => (asked.push(url), new Response("from-github")),
  };

  const pending = await handleMedia(path, context);
  assert.equal(pending.headers.get("Content-Type"), "image/jpeg");
  assert.equal(Buffer.from(await pending.arrayBuffer()).toString("base64"), JPEG);
  assert.equal(await (await handleMedia("assets/logos/meta.png", context)).text(), "from-github");
  assert.deepEqual(asked, ["https://raw.githubusercontent.com/me/site/admin-test/assets/logos/meta.png"]);

  for (const bad of ["index.html", "assets/images/../../index.html", "assets/images/x.svg"]) {
    assert.equal((await handleMedia(bad, context)).status, 404, bad);
  }
  assert.equal(asked.length, 1);
});

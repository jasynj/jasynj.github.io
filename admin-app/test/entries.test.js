import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIELDS, PROFILE_FIELDS, SKILL_FIELDS } from "../public/fields.js";
import { byStartDesc, editEntry, moveProject, newEntry, newRow, renameRow, slug } from "../public/model.js";
import { validate } from "../public/validate.js";
import { keepHidden, published } from "../src/draft.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
// A frozen copy, so publishing from the admin can't break the tests.
const content = () => read("./fixtures/content.json");
const schema = read("../../data/schema.json");

test("the forms cover every field in the schema", () => {
  for (const [collection, def] of [["experience", "experience"], ["projects", "project"]]) {
    const inForm = ["id", ...FIELDS[collection].map((f) => f.key)].sort();
    assert.deepEqual(inForm, Object.keys(schema.$defs[def].properties).sort(), collection);
  }
  const columns = (collection, key) => FIELDS[collection].find((f) => f.key === key).columns.map((c) => c.key).sort();
  const keys = (def) => Object.keys(schema.$defs[def].properties).sort();
  assert.deepEqual(columns("experience", "demo"), keys("demo"));
  assert.deepEqual(columns("experience", "cover"), keys("image"));
  assert.deepEqual(columns("projects", "image"), keys("image"));
  assert.deepEqual(columns("projects", "links"), keys("link"));
  assert.deepEqual(columns("experience", "metrics"), keys("metric"));
});

test("today's content has nothing to fix", () => {
  assert.deepEqual(validate(content()), []);
});

test("publishing checks catch what the site would drop or break on", () => {
  const cases = {
    "missing role": (d) => delete d.experience[0].role,
    "bad month": (d) => (d.experience[0].start = "May 2026"),
    "end before start": (d) => (d.experience[0].end = "2020-01"),
    "unknown type": (d) => (d.experience[0].kind = "job"),
    "five metrics": (d) => d.experience[0].metrics.push({ value: "1", label: "x" }),
    "half a metric": (d) => (d.experience[0].metrics[0].label = ""),
    "empty highlight": (d) => d.experience[0].highlights.push(" "),
    "picture without a description field": (d) => delete d.experience[0].logos[0].alt,
    "script link": (d) => (d.projects[1].links[0].url = "javascript:alert(1)"),
    "demo without a URL": (d) => (d.projects[1].demo = { label: "Demo" }),
    "bad focus": (d) => (d.projects[2] = { ...d.projects[2], image: { src: "a.jpg", alt: "", focus: "left" } }),
    "unknown row": (d) => (d.projects[0].category = "nope"),
    "no summary": (d) => (d.projects[0].summary = ""),
    "duplicate id": (d) => (d.projects[1].id = d.projects[0].id),
    "unsafe id": (d) => (d.experience[0].id = "Meta 2026"),
  };
  for (const [name, breakIt] of Object.entries(cases)) {
    const doc = content();
    breakIt(doc);
    assert.equal(validate(doc).length, 1, name);
  }
});

test("a hidden entry may be unfinished, but not share an id", () => {
  const doc = content();
  doc.projects.push({ id: "later", hidden: true });
  assert.deepEqual(validate(doc), []);
  doc.projects.push({ id: "later", hidden: true });
  assert.equal(validate(doc).length, 1);
});

test("hidden entries and the flag are left out of what is published", () => {
  const doc = content();
  doc.experience[0].hidden = true;
  doc.projects[0].hidden = false;
  const out = published(doc);
  assert.equal(out.experience.length, doc.experience.length - 1);
  assert.ok(!JSON.stringify(out).includes('"hidden"'));
  assert.deepEqual(out.projects, content().projects);
});

test("hidden entries are carried onto freshly loaded content, in place and still hidden", () => {
  const old = content();
  old.projects[2].hidden = true;
  old.projects.splice(1, 0, { id: "secret", hidden: true });
  const next = keepHidden(content(), old);
  assert.deepEqual(next.projects.map((p) => p.id), old.projects.map((p) => p.id));
  assert.equal(next.projects.filter((p) => p.hidden).length, 2);
});

test("a new entry's id follows its name until it is locked", () => {
  const { projects, projectCategories } = content();
  const entry = newEntry("projects", projects, projectCategories);
  projects.push(entry);
  assert.equal(entry.id, "new-project");
  for (const name of ["F", "Fit", "FitSync"]) editEntry("projects", entry, projects, false, () => (entry.name = name));
  assert.equal(entry.id, "fitsync-2");

  const live = projects[1];
  editEntry("projects", live, projects, true, () => (live.name = "Renamed"));
  assert.equal(live.id, "fitsync");

  const job = newEntry("experience", [], []);
  editEntry("experience", job, [job], false, () => (job.org = "Café & Co."));
  editEntry("experience", job, [job], false, () => (job.start = "2026-05"));
  assert.equal(job.id, "cafe-co-2026");
  assert.equal(slug("  "), "");
});

test("experience sorts newest first with undated entries on top", () => {
  const order = [{ start: "2024-01" }, { start: "" }, { start: "2026-05" }].sort(byStartDesc).map((e) => e.start);
  assert.deepEqual(order, ["", "2026-05", "2024-01"]);
});

test("projects move within their own row", () => {
  const projects = [{ id: "a", category: "x" }, { id: "b", category: "y" }, { id: "c", category: "x" }];
  assert.equal(moveProject(projects, projects[0], -1), false);
  assert.equal(moveProject(projects, projects[0], 1), true);
  assert.deepEqual(projects.map((p) => p.id), ["c", "b", "a"]);
});

test("the forms cover the rest of the file", () => {
  const keys = (object) => Object.keys(object.properties).sort();
  const profile = schema.$defs.profile;
  assert.deepEqual(PROFILE_FIELDS.map((f) => f.key).sort(), keys(profile));
  const columns = (fields, key) => fields.find((f) => f.key === key).columns.map((c) => c.key).sort();
  assert.deepEqual(columns(PROFILE_FIELDS, "education"), keys(profile.properties.education));
  assert.deepEqual(columns(PROFILE_FIELDS, "facts"), keys(profile.properties.facts.items));
  assert.deepEqual(columns(SKILL_FIELDS, "skills"), keys(schema.properties.skills.items));
  assert.deepEqual(columns(SKILL_FIELDS, "leadership"), keys(schema.properties.leadership.items));
  // Experience, projects and their rows have their own screens.
  const elsewhere = ["experience", "projects", "projectCategories", "profile"];
  assert.deepEqual(SKILL_FIELDS.map((f) => f.key).sort(), keys(schema).filter((k) => !elsewhere.includes(k)));
});

test("publishing checks cover the profile, skills, leadership and rows", () => {
  const cases = {
    "photo without a path": ["profile", (d) => (d.profile.photo.src = "")],
    "empty paragraph": ["profile", (d) => d.profile.about.push("")],
    "fact without a value": ["profile", (d) => (d.profile.facts[0].value = "")],
    "no GPA": ["profile", (d) => delete d.profile.education.gpa],
    "unsafe booking link": ["profile", (d) => (d.profile.schedule = "javascript:1")],
    "skill group without a list": ["skills", (d) => delete d.skills[0].items],
    "skill group with no skills": ["skills", (d) => (d.skills[0].items = [])],
    "leadership without an organization": ["skills", (d) => (d.leadership[0].org = "")],
    "unnamed row": ["projectCategories", (d) => (d.projectCategories[0].label = "")],
    "duplicate row": ["projectCategories", (d) => d.projectCategories.push({ ...d.projectCategories[4] })],
  };
  for (const [name, [section, breakIt]] of Object.entries(cases)) {
    const doc = content();
    breakIt(doc);
    const problems = validate(doc);
    assert.equal(problems.length, 1, name);
    assert.equal(problems[0].collection, section, name);
  }
});

test("renaming an unpublished row moves its projects; a published row keeps its id", () => {
  const doc = content();
  const row = newRow(doc.projectCategories);
  doc.projectCategories.push(row);
  doc.projects[0].category = row.id;
  doc.projects[1].category = row.id;
  for (const label of ["O", "Open source"]) renameRow(doc, row, label, false);
  assert.equal(row.id, "open-source");
  assert.deepEqual([doc.projects[0].category, doc.projects[1].category], ["open-source", "open-source"]);

  renameRow(doc, doc.projectCategories[1], "Freelance", true);
  assert.equal(doc.projectCategories[1].id, "client");
});

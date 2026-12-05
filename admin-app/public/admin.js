// The admin screen. Experience and projects are a list on the left with the selected entry's
// form on the right; the other tabs are a single form.

import { changes } from "./changes.js";
import { entryForm, h } from "./form.js";
import { KINDS, byStartDesc, editEntry, moveProject, newEntry } from "./model.js";
import { uploads } from "./pictures.js";
import { SECTIONS } from "./sections.js";
import { COLLECTIONS, validate } from "./validate.js";

const $ = (selector) => document.querySelector(selector);
const who = $("[data-who]");
const status = $("[data-status]");
const tabs = $("[data-tabs]");
const list = $("[data-list]");
const editor = $("[data-editor]");
const buttons = {
  save: $("[data-save]"),
  preview: $("[data-preview]"),
  publish: $("[data-publish]"),
  discard: $("[data-discard]"),
};

const TITLES = {
  experience: "Experience",
  projects: "Projects",
  ...Object.fromEntries(Object.entries(SECTIONS).map(([name, section]) => [name, section.title])),
};

let draft = null; // what the server holds: revision, changed, outdated, branch
let doc = null; // what is on screen
let saved = ""; // the document as last saved
let locked = new WeakSet(); // entries and rows whose ids are public, so renaming must not change them
let tab = "experience";
let selected = null;
let busy = false;

const edited = () => Boolean(doc) && JSON.stringify(doc) !== saved;
const isList = () => COLLECTIONS.includes(tab);
const nameOf = (collection, entry) =>
  collection === "projects" ? entry.name || "Untitled project" : [entry.role || "Untitled", entry.org].filter(Boolean).join(" · ");

/* Server -------------------------------------------------------------------- */

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? "Your sign-in may have expired. Reload the page.");
  return data;
}

async function run(message, task) {
  busy = true;
  refresh();
  status.textContent = message;
  try {
    status.textContent = await task();
  } catch (error) {
    status.textContent = error.message;
  }
  busy = false;
  refresh();
}

// Takes the server's copy, keeping you on the same entry.
function load(next) {
  const keep = selected?.id;
  draft = next;
  doc = next.doc;
  saved = JSON.stringify(doc);
  locked = new WeakSet(
    [...COLLECTIONS, "projectCategories"].flatMap((c) => doc[c].filter((item) => next.publishedIds[c].includes(item.id)))
  );
  selected = isList() ? (doc[tab].find((entry) => entry.id === keep) ?? null) : null;
  drawList();
  drawEditor();
}

function describe() {
  if (draft.outdated) return "The site's content changed outside the admin. Discard the draft before publishing.";
  return draft.changed ? "Saved draft with unpublished changes." : "Matches what is published.";
}

/* Screen -------------------------------------------------------------------- */

// Buttons and problem markers, after any change.
function refresh() {
  const waiting = busy || uploads.pending > 0;
  buttons.save.disabled = waiting || !edited();
  // The preview shows the saved draft.
  buttons.preview.disabled = waiting || !draft || edited();
  buttons.publish.disabled = waiting || !draft || edited() || !draft.changed;
  buttons.discard.disabled = waiting;
  for (const section of [tabs, list, editor]) section.inert = busy;
  if (!doc) return;
  // Don't leave an "all saved" message up once there is something unsaved.
  if (!busy && edited() && /^(Matches|Saved draft)/.test(status.textContent)) status.textContent = "Unsaved changes.";

  const problems = validate(doc);
  const pending = changes(draft.base, doc).length;
  for (const button of tabs.children) {
    const name = button.dataset.tab;
    const count = problems.filter((p) => p.collection === name).length;
    const note = name === "changes" ? pending && ` (${pending})` : count && ` (${count} to fix)`;
    button.setAttribute("aria-pressed", String(name === tab));
    button.textContent = TITLES[name] + (note || "");
  }
  for (const button of list.querySelectorAll("[data-index]")) {
    const index = Number(button.dataset.index);
    const entry = doc[tab][index];
    button.querySelector(".name").textContent = nameOf(tab, entry);
    const notes = [tab === "experience" && entry.start, entry.hidden && "Hidden", problems.some((p) => p.collection === tab && p.index === index) && "Needs fixing"];
    button.querySelector(".note").textContent = notes.filter(Boolean).join(" · ");
  }

  const box = editor.querySelector("[data-problems]");
  if (!box) return;
  const index = selected ? doc[tab].indexOf(selected) : undefined;
  const mine = problems.filter((p) => p.collection === tab && p.index === index);
  box.hidden = !mine.length;
  box.replaceChildren(h("strong", {}, "To fix before publishing"), h("ul", {}, mine.map((p) => h("li", {}, p.message))));
  if (selected) {
    editor.querySelector("[data-id]").textContent = selected.id;
    editor.querySelector("h2").textContent = nameOf(tab, selected);
  }
}

function choose(entry) {
  selected = entry;
  drawList();
  drawEditor();
  refresh();
  list.querySelector("[aria-current]")?.focus({ preventScroll: true });
  // Picking from far down the list would otherwise leave the form off screen.
  if (editor.getBoundingClientRect().top < 0) scrollTo(0, 0);
}

function item(entry) {
  const index = doc[tab].indexOf(entry);
  const open = h(
    "button",
    { type: "button", className: "entry", "data-index": index, ariaCurrent: entry === selected ? "true" : null, onclick: () => choose(entry) },
    h("span", { className: "name" }),
    h("span", { className: "note" })
  );
  if (tab !== "projects") return h("li", {}, open);

  const move = (step, arrow, direction) =>
    h(
      "button",
      {
        type: "button",
        "data-step": step,
        ariaLabel: `Move ${nameOf(tab, entry)} ${direction}`,
        onclick: () => {
          if (moveProject(doc.projects, entry, step)) {
            drawList();
            refresh();
            list.querySelector(`[data-index="${doc.projects.indexOf(entry)}"] ~ [data-step="${step}"]`)?.focus();
          }
        },
      },
      arrow
    );
  return h("li", {}, open, move(-1, "↑", "up"), move(1, "↓", "down"));
}

// Suggests picture paths already used somewhere in the file.
function listImagePaths() {
  const paths = new Set();
  JSON.stringify(doc, (key, value) => {
    if ((key === "src" || key === "thumbnail") && value) paths.add(value);
    return value;
  });
  $("#image-paths").replaceChildren(...[...paths].sort().map((path) => h("option", { value: path })));
}

function drawList() {
  listImagePaths();
  list.hidden = !isList();
  list.parentElement.classList.toggle("single", !isList());
  if (!isList()) return list.replaceChildren();

  const entries = doc[tab];
  const groups =
    tab === "experience"
      ? KINDS.map(([kind, label]) => [label, entries.filter((e) => e.kind === kind).sort(byStartDesc)])
      : doc.projectCategories.map((c) => [c.label, entries.filter((e) => e.category === c.id)]);
  const grouped = new Set(groups.flatMap(([, items]) => items));
  groups.push(["Other", entries.filter((e) => !grouped.has(e))]);

  list.replaceChildren(
    h(
      "button",
      {
        type: "button",
        onclick: () => {
          const entry = newEntry(tab, doc[tab], doc.projectCategories);
          doc[tab].push(entry);
          choose(entry);
          editor.querySelector("input")?.focus();
        },
      },
      tab === "experience" ? "Add experience" : "Add project"
    ),
    ...groups
      .filter(([, items]) => items.length)
      .flatMap(([label, items]) => [h("h3", {}, label), h("ul", {}, items.map(item))])
  );
}

// Redraws the form after adding, removing or moving something, without losing your place.
function redraw() {
  const scroll = scrollY;
  drawEditor();
  refresh();
  scrollTo(0, scroll);
}

function drawSection() {
  const edit = (change) => {
    change();
    refresh();
  };
  editor.replaceChildren(
    h("h2", {}, TITLES[tab]),
    h("div", { className: "problems", "data-problems": true, hidden: true }),
    ...SECTIONS[tab].render({ doc, base: draft.base, locked, edit, redraw, history: () => api("GET", "/api/history"), restore })
  );
}

function drawEditor() {
  if (!isList()) return drawSection();
  if (!selected) {
    editor.replaceChildren(h("p", { className: "hint" }, "Pick an entry on the left, or add one."));
    return;
  }
  const entry = selected;
  const collection = tab;
  const wasLocked = locked.has(entry);
  const edit = (change) => {
    const { kind, category } = entry;
    editEntry(collection, entry, doc[collection], wasLocked, change);
    // Changing type, row or date moves the entry in the list.
    if (entry.kind !== kind || entry.category !== category) drawList();
    refresh();
  };

  editor.replaceChildren(
    h("h2", {}),
    h("p", { className: "hint" }, "Id: ", h("code", { "data-id": true }), wasLocked ? " (locked: links use it)" : " (follows the name until published)"),
    h(
      "label",
      { className: "check" },
      h("input", {
        type: "checkbox",
        checked: Boolean(entry.hidden),
        onchange: (e) => edit(() => (e.target.checked ? (entry.hidden = true) : delete entry.hidden)),
      }),
      "Hidden: kept here, left off the site"
    ),
    h("div", { className: "problems", "data-problems": true, hidden: true }),
    ...entryForm({ collection, entry, doc, edit, redraw }),
    h(
      "button",
      {
        type: "button",
        className: "delete",
        onclick: () => {
          if (!confirm(`Delete "${nameOf(collection, entry)}" from the draft?`)) return;
          doc[collection].splice(doc[collection].indexOf(entry), 1);
          choose(null);
        },
      },
      "Delete entry"
    )
  );
}

/* Actions ------------------------------------------------------------------- */

tabs.replaceChildren(
  ...[...COLLECTIONS, ...Object.keys(SECTIONS)].map((name) =>
    h(
      "button",
      {
        type: "button",
        "data-tab": name,
        onclick: () => {
          if (!doc) return;
          tab = name;
          choose(null);
        },
      },
      TITLES[name]
    )
  )
);

function save() {
  if (buttons.save.disabled) return;
  run("Saving…", async () => {
    load(await api("PUT", "/api/draft", { doc, revision: draft.revision }));
    return describe();
  });
}

function restore(sha, at) {
  const lost = edited() ? " Your unsaved edits are lost." : "";
  if (!confirm(`Load the version from ${at} as your draft? It replaces your unpublished changes; hidden entries are kept.${lost}`)) return;
  run("Loading…", async () => {
    const { draft: next, missing } = await api("POST", "/api/history/restore", { sha, revision: draft.revision });
    load(next);
    if (!next.changed) return "That version matches what is published.";
    if (missing.length) {
      return `Loaded the version from ${at}, but ${missing.length} of its files are no longer in the repo (first: ${missing[0]}). Replace them before publishing.`;
    }
    return `Loaded the version from ${at}. Check Changes and Preview site, then Publish.`;
  });
}

buttons.save.addEventListener("click", save);
buttons.preview.addEventListener("click", () => open("/preview/", "_blank", "noopener"));

buttons.publish.addEventListener("click", () => {
  const problems = validate(doc);
  if (problems.length) {
    const first = problems[0];
    tab = first.collection;
    choose(first.index === undefined ? null : doc[tab][first.index]);
    status.textContent = `Not published. ${problems.length} to fix, starting with: ${first.message}`;
    return;
  }
  const list = changes(draft.base, doc);
  const shown = list.slice(0, 12).map((line) => `• ${line}`);
  if (list.length > shown.length) shown.push(`…and ${list.length - shown.length} more (see Changes)`);
  if (!confirm(`Publish to the "${draft.branch}" branch?\n\n${shown.join("\n")}`)) return;
  run("Publishing…", async () => {
    const result = await api("POST", "/api/publish", { revision: draft.revision });
    load(result.draft);
    return result.commit ? `Published: ${result.commit.url}` : "Nothing to publish.";
  });
});

buttons.discard.addEventListener("click", () => {
  if (!confirm("Throw away unpublished changes and load what is published? Hidden entries are kept.")) return;
  run("Loading…", async () => {
    load(await api("POST", "/api/draft/discard"));
    return describe();
  });
});

addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === "s") {
    event.preventDefault();
    save();
  }
});

addEventListener("uploads", refresh);

addEventListener("beforeunload", (event) => {
  if (edited() || uploads.pending) event.preventDefault();
});

run("Loading…", async () => {
  const { email } = await api("GET", "/api/me");
  who.textContent = `Signed in as ${email}`;
  load(await api("GET", "/api/draft"));
  who.textContent += ` · publishes to ${draft.branch}`;
  return describe();
});

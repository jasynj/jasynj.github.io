// Plain operations on entries, kept apart from the screen so they can be tested.

export const KINDS = [
  ["work", "Work"],
  ["program", "Programs & fellowships"],
  ["hackathon", "Hackathons"],
];

export const slug = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// An id made from what the entry is called: "meta-2026", "fitsync".
export function idBase(collection, entry) {
  if (collection === "projects") return slug(entry.name) || "new-project";
  const org = slug(entry.org);
  if (!org) return "new-experience";
  const year = /^\d{4}/.exec(entry.start ?? "")?.[0];
  return year ? `${org}-${year}` : org;
}

export function uniqueId(base, entries, self) {
  let id = base;
  for (let n = 2; entries.some((entry) => entry !== self && entry.id === id); n++) id = `${base}-${n}`;
  return id;
}

// Applies an edit. An id that was generated from the name keeps following it, unless it is
// locked because links to it are already public.
export function editEntry(collection, entry, entries, locked, change) {
  const follows = !locked && new RegExp(`^${idBase(collection, entry)}(-\\d+)?$`).test(entry.id);
  change();
  if (follows) entry.id = uniqueId(idBase(collection, entry), entries, entry);
}

export function newEntry(collection, entries, categories) {
  const entry =
    collection === "experience"
      ? { id: "", kind: "work", role: "", org: "", start: "", end: null }
      : { id: "", name: "", category: categories[0]?.id ?? "", summary: "" };
  entry.id = uniqueId(idBase(collection, entry), entries, entry);
  return entry;
}

export const newRow = (rows) => ({ id: uniqueId("new-row", rows), label: "" });

// Renames a project row. A row that isn't published yet takes its id from its name, and the
// projects in it move with it.
export function renameRow(doc, row, label, locked) {
  const base = (name) => slug(name) || "new-row";
  const follows = !locked && new RegExp(`^${base(row.label)}(-\\d+)?$`).test(row.id);
  row.label = label;
  if (!follows) return;
  const old = row.id;
  row.id = uniqueId(base(label), doc.projectCategories, row);
  for (const project of doc.projects) {
    if (project.category === old) project.category = row.id;
  }
}

// Newest first, as the site shows it. Entries with no date yet go on top.
export const byStartDesc = (a, b) => (b.start || "9999").localeCompare(a.start || "9999");

// Moves a project one place up (-1) or down (+1) within its row. Returns whether it moved.
export function moveProject(projects, project, step) {
  const from = projects.indexOf(project);
  for (let to = from + step; to >= 0 && to < projects.length; to += step) {
    if (projects[to].category === project.category) {
      [projects[from], projects[to]] = [projects[to], projects[from]];
      return true;
    }
  }
  return false;
}

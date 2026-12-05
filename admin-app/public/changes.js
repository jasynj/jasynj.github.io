// What publishing would send, and how that differs from what is published now.

import { FIELDS, PROFILE_FIELDS } from "./fields.js";
import { COLLECTIONS } from "./validate.js";

// What goes to the site: the draft without hidden entries or the hidden flag.
export function published(doc) {
  const next = { ...doc };
  for (const key of COLLECTIONS) {
    next[key] = doc[key].filter((entry) => !entry.hidden).map(({ hidden, ...entry }) => entry);
  }
  return next;
}

// Equal in content, whatever order the keys are in.
const stable = (value) =>
  JSON.stringify(value, (key, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
const same = (a, b) => stable(a) === stable(b);

// The names of the parts of an object that differ, as the forms label them.
function differing(before = {}, after = {}, fields) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys]
    .filter((key) => !same(before[key], after[key]))
    .map((key) => (fields.find((f) => f.key === key)?.label ?? key).replace(/ \(.*\)$/, "").toLowerCase());
}

const reordered = (before, after) => {
  const ids = (list, other) => list.map((item) => item.id).filter((id) => other.some((item) => item.id === id));
  return ids(before, after).join() !== ids(after, before).join();
};

const NOUNS = { experience: "experience", projects: "project" };
const nameOf = (entry) => entry.name || [entry.role, entry.org].filter(Boolean).join(" · ") || entry.id;

export function changes(base, doc) {
  const next = published(doc);
  const list = [];

  for (const key of COLLECTIONS) {
    const noun = NOUNS[key];
    const before = new Map(base[key].map((entry) => [entry.id, entry]));
    const after = new Map(next[key].map((entry) => [entry.id, entry]));
    for (const [id, entry] of after) {
      if (!before.has(id)) list.push(`Added ${noun}: ${nameOf(entry)}`);
      else if (!same(before.get(id), entry)) {
        list.push(`Changed ${noun}: ${nameOf(entry)} (${differing(before.get(id), entry, FIELDS[key]).join(", ")})`);
      }
    }
    for (const [id, entry] of before) {
      if (after.has(id)) continue;
      const hidden = doc[key].some((e) => e.id === id && e.hidden);
      list.push(`${hidden ? "Hidden from the site" : "Deleted"}, ${noun}: ${nameOf(entry)}`);
    }
  }
  // Experience is sorted by date on the site, so only project order shows.
  if (reordered(base.projects, next.projects)) list.push("Reordered projects");

  const rows = new Map(base.projectCategories.map((row) => [row.id, row]));
  for (const row of next.projectCategories) {
    if (!rows.has(row.id)) list.push(`Added project row: ${row.label}`);
    else if (rows.get(row.id).label !== row.label) list.push(`Renamed project row: ${rows.get(row.id).label} → ${row.label}`);
  }
  for (const row of base.projectCategories) {
    if (!next.projectCategories.some((r) => r.id === row.id)) list.push(`Removed project row: ${row.label}`);
  }
  if (reordered(base.projectCategories, next.projectCategories)) list.push("Reordered project rows");

  const profile = differing(base.profile, next.profile, PROFILE_FIELDS);
  if (profile.length) list.push(`Changed profile: ${profile.join(", ")}`);
  if (!same(base.skills, next.skills)) list.push("Changed skill groups");
  if (!same(base.leadership, next.leadership)) list.push("Changed leadership");

  if (!list.length && JSON.stringify(base) !== JSON.stringify(next)) list.push("Only the order of things in the file changed");
  return list;
}

// What would stop the site from showing an entry properly. The admin runs this as you type and
// the Worker runs it again before publishing, so both agree.
//
// Hidden entries are never published, so they only need a usable id.

export const COLLECTIONS = ["experience", "projects"];

const ID = /^[a-z0-9-]+$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const FOCUS = /^\d{1,3}% \d{1,3}%$/;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const filled = (value) => typeof value === "string" && value.trim() !== "";
const absent = (value) => value === undefined || value === null || value === "";

// The same rule as the site: http(s), mailto, or a path within the site.
function safeUrl(url) {
  const value = String(url).trim();
  if (/^(https?:|mailto:)/i.test(value)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(value) && !value.startsWith("//");
}

function checkUrl(value, name, add) {
  if (!filled(value)) add(`${name} needs a URL or path.`);
  else if (!safeUrl(value)) add(`${name} must start with http, https or mailto, or be a path on the site.`);
}

function checkImage(image, name, add) {
  if (!isObject(image)) return add(`${name} isn't a picture.`);
  checkUrl(image.src, name, add);
  if (typeof image.alt !== "string") add(`${name} needs a description field.`);
  if (!absent(image.focus) && !FOCUS.test(image.focus)) add(`${name}: focus must look like "50% 40%".`);
}

function checkList(value, name, add, each) {
  if (value === undefined) return;
  if (!Array.isArray(value)) return add(`${name} has to be a list.`);
  value.forEach((item, i) => each(item, `${name} ${i + 1}`));
}

function checkShared(entry, add) {
  checkList(entry.links, "Link", add, (link, name) => {
    if (!["live", "code"].includes(link?.kind)) add(`${name} needs a kind: live or code.`);
    checkUrl(link?.url, name, add);
  });
  if (entry.demo !== undefined) {
    checkUrl(entry.demo?.url, "Demo", add);
    if (!absent(entry.demo?.thumbnail)) checkUrl(entry.demo.thumbnail, "Demo thumbnail", add);
  }
}

function checkText(entry, keys, add) {
  for (const [key, label] of keys) {
    if (entry[key] !== undefined && typeof entry[key] !== "string") add(`${label} has to be text.`);
  }
}

const CHECKS = {
  experience(entry, add) {
    if (!["work", "program", "hackathon"].includes(entry.kind)) add("Type must be work, program or hackathon.");
    if (!filled(entry.role)) add("Role is required.");
    if (!filled(entry.org)) add("Organization is required.");
    if (!MONTH.test(entry.start ?? "")) add("Start must be a month, like 2026-05.");
    if (!absent(entry.end)) {
      if (!MONTH.test(entry.end)) add("End must be a month, like 2026-08, or set to Present.");
      else if (MONTH.test(entry.start ?? "") && entry.end < entry.start) add("End is before start.");
    }
    checkText(entry, [["team", "Team"], ["location", "Location"], ["summary", "Summary"]], add);
    checkList(entry.metrics, "Metric", add, (metric, name) => {
      if (!filled(metric?.value) || !filled(metric?.label)) add(`${name} needs a value and a label.`);
    });
    if (entry.metrics?.length > 4) add("At most 4 metrics.");
    for (const [key, label] of [["highlights", "Highlight"], ["tags", "Tag"]]) {
      checkList(entry[key], label, add, (item, name) => filled(item) || add(`${name} is empty.`));
    }
    if (entry.cover !== undefined) checkImage(entry.cover, "Cover", add);
    checkList(entry.logos, "Logo", add, (image, name) => checkImage(image, name, add));
    checkList(entry.media, "Evidence picture", add, (image, name) => checkImage(image, name, add));
    checkShared(entry, add);
  },

  projects(entry, add, doc) {
    if (!filled(entry.name)) add("Name is required.");
    if (!filled(entry.summary)) add("Summary is required.");
    if (!(doc.projectCategories ?? []).some((c) => c.id === entry.category)) add("Pick one of the project rows.");
    checkText(entry, [["context", "Context"], ["outcome", "Outcome"]], add);
    checkList(entry.stack, "Stack item", add, (item, name) => filled(item) || add(`${name} is empty.`));
    if (entry.image !== undefined) checkImage(entry.image, "Screenshot", add);
    checkShared(entry, add);
  },
};

// The parts of the file that aren't entries. Each names the admin tab it is edited in.
const SECTIONS = {
  projectCategories(doc, add) {
    const seen = new Set();
    for (const [i, row] of (doc.projectCategories ?? []).entries()) {
      const name = `Row ${i + 1}`;
      if (!filled(row.label)) add(`${name} needs a name.`);
      if (!ID.test(row.id ?? "")) add(`${name}: the id may only use lowercase letters, numbers and hyphens.`);
      else if (seen.has(row.id)) add(`${name}: another row already uses the id "${row.id}".`);
      seen.add(row.id);
    }
  },

  profile(doc, add) {
    const profile = doc.profile ?? {};
    for (const [key, label] of [["photo", "First-screen photo"], ["aboutPhoto", "About photo"]]) {
      if (profile[key] !== undefined) checkImage(profile[key], label, add);
    }
    for (const [key, label] of [["about", "About paragraph"], ["honors", "Honor"]]) {
      checkList(profile[key], label, add, (item, name) => filled(item) || add(`${name} is empty.`));
    }
    checkList(profile.facts, "Key fact", add, (fact, name) => {
      if (!filled(fact?.label) || !filled(fact?.value)) add(`${name} needs a label and a value.`);
    });
    // The About section always prints these four, so a blank one shows as a gap.
    for (const [key, label] of [["school", "School"], ["degree", "Degree"], ["gpa", "GPA"], ["graduation", "Graduation"]]) {
      if (!filled(profile.education?.[key])) add(`Education: ${label} is required.`);
    }
    checkList(profile.education?.coursework, "Course", add, (item, name) => filled(item) || add(`${name} is empty.`));
    if (!absent(profile.schedule)) checkUrl(profile.schedule, "Booking link", add);
  },

  skills(doc, add) {
    checkList(doc.skills, "Skill group", add, (group, name) => {
      if (!filled(group?.group)) add(`${name} needs a name.`);
      // The site stops loading altogether if a group has no list.
      if (!Array.isArray(group?.items) || !group.items.length || !group.items.every(filled)) add(`${name} needs at least one skill.`);
    });
    checkList(doc.leadership, "Leadership role", add, (item, name) => {
      if (!filled(item?.role) || !filled(item?.org)) add(`${name} needs a role and an organization.`);
    });
  },
};

const SECTION_NAMES = { projectCategories: "Project rows", profile: "Profile", skills: "Skills & leadership" };

export function validate(doc) {
  const problems = [];
  for (const [collection, check] of Object.entries(SECTIONS)) {
    check(doc, (message) => problems.push({ collection, where: SECTION_NAMES[collection], message }));
  }
  for (const collection of COLLECTIONS) {
    const seen = new Set();
    (doc[collection] ?? []).forEach((entry, index) => {
      const add = (message) => problems.push({ collection, index, where: entry.id, message });
      if (!ID.test(entry.id ?? "")) add("The id may only use lowercase letters, numbers and hyphens.");
      else if (seen.has(entry.id)) add(`Another entry already uses the id "${entry.id}".`);
      seen.add(entry.id);
      if (!entry.hidden) CHECKS[collection](entry, add, doc);
    });
  }
  return problems;
}

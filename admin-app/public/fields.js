// The form for each kind of entry. A test holds this to data/schema.json, so a field added to
// the schema can't be forgotten here.

import { KINDS } from "./model.js";

const text = (key, label, extra) => ({ key, label, type: "text", ...extra });
const area = (key, label, extra) => ({ key, label, type: "textarea", ...extra });

const IMAGE = [
  { key: "src", label: "Path or https URL", keep: false },
  { key: "alt", label: "Description for screen readers", keep: true },
];
const FOCUS = { key: "focus", label: "Focus (x% y%)", placeholder: "50% 50%", optional: true };
const PICTURE = IMAGE.map((c) => ({ ...c, image: c.key === "src" }));

const LINKS = {
  key: "links",
  label: "Links",
  type: "rows",
  add: "Add link",
  columns: [
    { key: "kind", label: "Kind", options: [["live", "Live site"], ["code", "Code"]] },
    { key: "url", label: "URL" },
  ],
};

const DEMO = {
  key: "demo",
  label: "Demo video",
  type: "group",
  columns: [
    { key: "url", label: "Video URL (YouTube, Drive or file)" },
    { key: "thumbnail", label: "Thumbnail (optional)", image: true },
    { key: "label", label: "Button label (optional)", placeholder: "Watch the demo" },
  ],
};

export const FIELDS = {
  experience: [
    { key: "kind", label: "Type", type: "select", options: () => KINDS },
    text("role", "Role"),
    text("org", "Organization"),
    text("team", "Team"),
    text("location", "Location"),
    { key: "start", label: "Start", type: "month" },
    { key: "end", label: "End", type: "end" },
    area("summary", "Summary", { hint: "One or two sentences, shown in the details." }),
    {
      key: "metrics",
      label: "Metrics",
      type: "rows",
      add: "Add metric",
      max: 4,
      columns: [
        { key: "value", label: "Value", placeholder: "~22M" },
        { key: "label", label: "Label", placeholder: "records processed" },
      ],
    },
    { key: "highlights", label: "Highlights", type: "rows", add: "Add highlight", columns: [{ key: null, label: "Bullet", multiline: true }] },
    { key: "tags", label: "Tags", type: "lines" },
    { key: "cover", label: "Cover picture (card and details)", type: "group", columns: [...IMAGE.map((c) => ({ ...c, image: c.key === "src" })), FOCUS] },
    { key: "logos", label: "Logos", type: "rows", add: "Add logo", columns: IMAGE.map((c) => ({ ...c, image: c.key === "src", folder: "logos" })) },
    { key: "media", label: "Evidence pictures", type: "rows", add: "Add picture", columns: IMAGE.map((c) => ({ ...c, image: c.key === "src" })) },
    LINKS,
    DEMO,
  ],
  projects: [
    text("name", "Name"),
    { key: "category", label: "Row", type: "select", options: (doc) => doc.projectCategories.map((c) => [c.id, c.label]) },
    text("context", "Context", { hint: "Short label under the name, e.g. “Client work · Live”." }),
    area("summary", "Summary"),
    area("outcome", "Outcome", { hint: "The result: users, clients, numbers." }),
    text("noDemoLabel", "Label when there's no demo video", { hint: "Shown on the card, e.g. “Demo coming soon” or “Check out the live site”. Leave empty for none." }),
    { key: "stack", label: "Stack", type: "lines" },
    { key: "image", label: "Screenshot", type: "group", columns: [...IMAGE.map((c) => ({ ...c, image: c.key === "src" })), FOCUS] },
    LINKS,
    DEMO,
  ],
};

// The first screen and About. The site crops neither photo by a focus point, so none is offered.
export const PROFILE_FIELDS = [
  { key: "photo", label: "First-screen photo", type: "group", columns: PICTURE },
  { key: "aboutPhoto", label: "About photo", type: "group", columns: PICTURE },
  { key: "about", label: "About", type: "rows", add: "Add paragraph", columns: [{ key: null, label: "Paragraph", multiline: true }] },
  {
    key: "facts",
    label: "Key facts (first screen)",
    type: "rows",
    add: "Add fact",
    columns: [
      { key: "label", label: "Label", placeholder: "Now" },
      { key: "value", label: "Value" },
      { key: "detail", label: "Detail (optional)", optional: true },
    ],
  },
  {
    key: "education",
    label: "Education",
    type: "group",
    columns: [
      { key: "school", label: "School" },
      { key: "degree", label: "Degree" },
      { key: "gpa", label: "GPA" },
      { key: "graduation", label: "Graduation" },
      { key: "coursework", label: "Coursework (one per line)", lines: true },
    ],
  },
  { key: "honors", label: "Honors", type: "lines" },
  text("schedule", "Booking link", { hint: "For “Schedule a meeting”. Empty keeps the link written in index.html." }),
];

export const SKILL_FIELDS = [
  {
    key: "skills",
    label: "Skill groups",
    type: "rows",
    add: "Add group",
    keepEmpty: true,
    columns: [
      { key: "group", label: "Group name" },
      { key: "items", label: "Skills (one per line)", lines: true },
    ],
  },
  {
    key: "leadership",
    label: "Leadership",
    type: "rows",
    add: "Add role",
    keepEmpty: true,
    columns: [
      { key: "role", label: "Role" },
      { key: "org", label: "Organization" },
    ],
  },
];

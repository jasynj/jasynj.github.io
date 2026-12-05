// The tabs that edit one part of the file rather than a list of entries.

import { changes } from "./changes.js";
import { PROFILE_FIELDS, SKILL_FIELDS } from "./fields.js";
import { h, objectForm } from "./form.js";
import { historyList } from "./history.js";
import { newRow, renameRow } from "./model.js";

const inRow = (doc, row) => doc.projects.filter((project) => project.category === row.id).length;
const count = (n) => `${n} project${n === 1 ? "" : "s"}`;

// Project rows get their own screen because projects point at them by id.
function projectRows({ doc, locked, edit, redraw }) {
  const rows = doc.projectCategories;
  const swap = (a, b) => {
    edit(() => ([rows[a], rows[b]] = [rows[b], rows[a]]));
    redraw();
  };

  return [
    h("p", { className: "hint" }, "The rows on the site, top to bottom. A row with no visible projects is not shown."),
    ...rows.map((row, i) => {
      const used = inRow(doc, row);
      const note = h("p", { className: "hint" });
      const describe = () => (note.textContent = `Id: ${row.id} · ${count(inRow(doc, row))}`);
      const wasLocked = locked.has(row);
      const name = h("input", {
        type: "text",
        id: `row-${i}`,
        oninput: (e) => {
          edit(() => renameRow(doc, row, e.target.value, wasLocked));
          describe();
        },
      });
      name.value = row.label;
      describe();

      return h(
        "div",
        { className: "row" },
        h("div", { className: "field" }, h("label", { htmlFor: `row-${i}` }, `Row ${i + 1} name`), name, note),
        h(
          "div",
          { className: "row-tools" },
          h("button", { type: "button", disabled: i === 0, ariaLabel: `Move row ${i + 1} up`, onclick: () => swap(i - 1, i) }, "↑"),
          h("button", { type: "button", disabled: i === rows.length - 1, ariaLabel: `Move row ${i + 1} down`, onclick: () => swap(i, i + 1) }, "↓"),
          h(
            "button",
            {
              type: "button",
              disabled: used > 0,
              title: used ? "Move its projects to another row first" : "",
              ariaLabel: `Remove row ${i + 1}`,
              onclick: () => {
                edit(() => rows.splice(i, 1));
                redraw();
              },
            },
            "Remove"
          )
        )
      );
    }),
    h(
      "button",
      {
        type: "button",
        onclick: () => {
          edit(() => rows.push(newRow(rows)));
          redraw();
          document.getElementById(`row-${rows.length - 1}`).focus();
        },
      },
      "Add row"
    ),
  ];
}

function changeList({ base, doc }) {
  const list = changes(base, doc);
  if (!list.length) return [h("p", { className: "hint" }, "Nothing differs from what is published.")];
  return [
    h("p", { className: "hint" }, "What publishing would change, including anything not saved yet."),
    h("ul", { className: "changes" }, list.map((line) => h("li", {}, line))),
  ];
}

export const SECTIONS = {
  projectCategories: { title: "Project rows", render: projectRows },
  profile: { title: "Profile", render: (context) => objectForm(PROFILE_FIELDS, context.doc.profile, context) },
  skills: { title: "Skills & leadership", render: (context) => objectForm(SKILL_FIELDS, context.doc, context) },
  changes: { title: "Changes", render: changeList },
  history: { title: "History", render: historyList },
};

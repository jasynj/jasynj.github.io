// Builds the form for one entry and writes what you type straight into it. Everything is made
// with DOM calls, so nothing from the content is ever read as HTML.

import { FIELDS } from "./fields.js";

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name in node && name !== "list") node[name] = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

let nextId = 0;

function labelled(label, control, hint) {
  const id = `field-${++nextId}`;
  control.id = id;
  return h("div", { className: "field" }, h("label", { htmlFor: id }, label), control, hint && h("p", { className: "hint" }, hint));
}

const select = (options, value, onchange) => {
  const known = options.some(([id]) => id === value);
  const node = h("select", { onchange: (e) => onchange(e.target.value) });
  if (!known) node.append(h("option", { value: value ?? "" }, value ? `${value} (unknown)` : "Choose…"));
  node.append(...options.map(([id, label]) => h("option", { value: id }, label)));
  node.value = value ?? "";
  return node;
};

// A text box that saves as you type and trims once you leave it.
function input({ value, multiline, type = "text", placeholder, list }, write) {
  const node = h(multiline ? "textarea" : "input", {
    ...(multiline ? { rows: 3 } : { type }),
    placeholder,
    list,
    oninput: (e) => write(e.target.value),
    onchange: (e) => {
      e.target.value = e.target.value.trim();
      write(e.target.value);
    },
  });
  node.value = value ?? "";
  return node;
}

// An empty optional value is left out of the file instead of being written as "".
function put(object, key, value) {
  if (value === "" || (Array.isArray(value) && !value.length)) delete object[key];
  else object[key] = value;
}

const REQUIRED = new Set(["kind", "role", "org", "start", "name", "category", "summary:projects"]);

// A list typed as one item per line. The text box is left as typed.
function linesBox(value, write) {
  const node = h("textarea", {
    // Tall enough to show every line, with one to spare.
    rows: Math.max(4, (value?.length ?? 0) + 1),
    oninput: (e) => write(e.target.value.split("\n").map((l) => l.trim()).filter(Boolean)),
  });
  node.value = (value ?? []).join("\n");
  return node;
}

function column(spec, value, write) {
  if (spec.options) return labelled(spec.label, select(spec.options, value, write));
  if (spec.lines) return labelled(spec.label, linesBox(value, write));
  return labelled(
    spec.label,
    input({ value, multiline: spec.multiline, placeholder: spec.placeholder, list: spec.image ? "image-paths" : undefined }, write)
  );
}

// A repeatable list: metrics, highlights, logos, links.
function rows(field, entry, edit, redraw) {
  const items = entry[field.key] ?? [];
  const change = (apply) => {
    edit(() => {
      const next = [...(entry[field.key] ?? [])];
      apply(next);
      if (field.keepEmpty) entry[field.key] = next;
      else put(entry, field.key, next);
    });
  };
  const restructure = (apply) => {
    change(apply);
    redraw();
  };
  const blank = () => {
    if (field.columns[0].key === null) return "";
    return Object.fromEntries(
      field.columns.filter((c) => !c.optional).map((c) => [c.key, c.options ? c.options[0][0] : c.lines ? [] : ""])
    );
  };

  return h(
    "fieldset",
    {},
    h("legend", {}, field.label),
    items.map((item, i) =>
      h(
        "div",
        { className: "row" },
        h(
          "div",
          { className: "row-fields" },
          field.columns.map((spec) =>
            column(spec, spec.key === null ? item : item?.[spec.key], (value) =>
              change((next) => {
                if (spec.key === null) next[i] = value;
                else if (spec.optional) put(next[i], spec.key, value);
                else next[i][spec.key] = value;
              })
            )
          )
        ),
        h(
          "div",
          { className: "row-tools" },
          h("button", { type: "button", disabled: i === 0, ariaLabel: `Move ${field.label} ${i + 1} up`, onclick: () => restructure((n) => ([n[i - 1], n[i]] = [n[i], n[i - 1]])) }, "↑"),
          h("button", { type: "button", disabled: i === items.length - 1, ariaLabel: `Move ${field.label} ${i + 1} down`, onclick: () => restructure((n) => ([n[i], n[i + 1]] = [n[i + 1], n[i]])) }, "↓"),
          h("button", { type: "button", ariaLabel: `Remove ${field.label} ${i + 1}`, onclick: () => restructure((n) => n.splice(i, 1)) }, "Remove")
        )
      )
    ),
    h("button", { type: "button", disabled: field.max && items.length >= field.max, onclick: () => restructure((n) => n.push(blank())) }, field.add)
  );
}

// A single object such as the cover picture or the demo. It disappears once all of it is empty.
function group(field, entry, edit) {
  return h(
    "fieldset",
    {},
    h("legend", {}, field.label),
    field.columns.map((spec) =>
      column(spec, entry[field.key]?.[spec.key], (value) =>
        edit(() => {
          const next = { ...entry[field.key] };
          put(next, spec.key, value);
          if (!Object.values(next).some(Boolean)) delete entry[field.key];
          else {
            // The schema wants a description on every picture, even an empty one.
            if (field.columns.some((c) => c.key === "alt")) next.alt ??= "";
            entry[field.key] = next;
          }
        })
      )
    )
  );
}

function control(field, entry, doc, collection, edit, redraw) {
  const required = REQUIRED.has(field.key) || REQUIRED.has(`${field.key}:${collection}`);
  const write = (value) => edit(() => (required ? (entry[field.key] = value) : put(entry, field.key, value)));

  switch (field.type) {
    case "rows":
      return rows(field, entry, edit, redraw);
    case "group":
      return group(field, entry, edit);
    case "select":
      return labelled(field.label, select(field.options(doc), entry[field.key], write));
    case "lines":
      return labelled(field.label, linesBox(entry[field.key], (value) => edit(() => put(entry, field.key, value))), "One per line.");
    case "month":
      return labelled(field.label, input({ value: entry[field.key], type: "month", placeholder: "YYYY-MM" }, write));
    case "end": {
      const month = input({ value: entry.end, type: "month", placeholder: "YYYY-MM" }, (value) => edit(() => (entry.end = value || null)));
      const present = h("input", {
        type: "checkbox",
        checked: !entry.end,
        onchange: (e) => {
          month.disabled = e.target.checked;
          if (e.target.checked) month.value = "";
          else month.focus();
          edit(() => (entry.end = month.value || null));
        },
      });
      month.disabled = !entry.end;
      return h("div", {}, labelled(field.label, month), h("label", { className: "check" }, present, "Present"));
    }
    default:
      return labelled(field.label, input({ value: entry[field.key], multiline: field.type === "textarea" }, write), field.hint);
  }
}

export function entryForm({ collection, entry, doc, edit, redraw }) {
  return FIELDS[collection].map((field) => control(field, entry, doc, collection, edit, redraw));
}

// Fields that live outside the entries: the profile, skills and leadership.
export function objectForm(fields, object, { doc, edit, redraw }) {
  return fields.map((field) => control(field, object, doc, "", edit, redraw));
}

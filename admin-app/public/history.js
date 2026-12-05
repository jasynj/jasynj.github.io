// The History tab: past versions of content.json, each of which can be loaded as the draft.

import { h } from "./h.js";

const when = (date) => new Date(date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function version({ message, date, url }, current, restore) {
  const at = when(date);
  return h(
    "li",
    {},
    h("div", {}, h("strong", {}, at), h("p", { className: "hint" }, message)),
    h("a", { href: url, target: "_blank", rel: "noopener", ariaLabel: `View the change from ${at} on GitHub` }, "View on GitHub"),
    current
      ? h("span", { className: "hint" }, "Published now")
      : h("button", { type: "button", ariaLabel: `Restore the version from ${at}`, onclick: () => restore(at) }, "Restore")
  );
}

export function historyList({ history, restore }) {
  const box = h("div", {}, h("p", { className: "hint" }, "Loading history…"));
  history().then(
    (versions) => {
      box.replaceChildren(
        h("p", { className: "hint" }, "Restore loads a version as your draft. Nothing changes on the site until you publish."),
        h("ul", { className: "history" }, versions.map((v, i) => version(v, i === 0, (at) => restore(v.sha, at))))
      );
    },
    (error) => box.replaceChildren(h("p", { className: "hint" }, error.message))
  );
  return [box];
}

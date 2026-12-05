// A stopgap screen: the draft as raw JSON. The forms replace the text box.

const $ = (selector) => document.querySelector(selector);
const who = $("[data-who]");
const box = $("[data-doc]");
const buttons = { save: $("[data-save]"), publish: $("[data-publish]"), discard: $("[data-discard]") };
const status = $("[data-status]");

let draft = null;
let saved = "";
let busy = false;

function refresh() {
  const edited = box.value !== saved;
  box.disabled = busy || !draft;
  buttons.save.disabled = busy || !draft || !edited;
  buttons.publish.disabled = busy || !draft || edited || !draft.changed;
  buttons.discard.disabled = busy;
}

function show(next) {
  draft = next;
  saved = JSON.stringify(next.doc, null, 2);
  box.value = saved;
}

function describe() {
  if (draft.outdated) return "The site's content changed outside the admin. Discard the draft before publishing.";
  return draft.changed ? "Saved draft with unpublished changes." : "Matches what is published.";
}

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

box.addEventListener("input", refresh);

buttons.save.addEventListener("click", () =>
  run("Saving…", async () => {
    let doc;
    try {
      doc = JSON.parse(box.value);
    } catch (error) {
      throw new Error(`Not saved. ${error.message}`);
    }
    show(await api("PUT", "/api/draft", { doc, revision: draft.revision }));
    return describe();
  })
);

buttons.publish.addEventListener("click", () => {
  if (!confirm(`Publish the draft to the "${draft.branch}" branch?`)) return;
  run("Publishing…", async () => {
    const result = await api("POST", "/api/publish", { revision: draft.revision });
    show(result.draft);
    return result.commit ? `Published: ${result.commit.url}` : "Nothing to publish.";
  });
});

buttons.discard.addEventListener("click", () => {
  if (!confirm("Throw away the draft and load what is published?")) return;
  run("Loading…", async () => {
    show(await api("POST", "/api/draft/discard"));
    return describe();
  });
});

addEventListener("beforeunload", (event) => {
  if (draft && box.value !== saved) event.preventDefault();
});

run("Loading…", async () => {
  const { email } = await api("GET", "/api/me");
  who.textContent = `Signed in as ${email}`;
  show(await api("GET", "/api/draft"));
  who.textContent += ` · publishes to ${draft.branch}`;
  return describe();
});

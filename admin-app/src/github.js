// The few GitHub calls the admin needs. A publish is one commit that only moves the branch
// forward, and only if content.json is still the version the draft started from.

import { Problem } from "./errors.js";

export const CONTENT_PATH = "data/content.json";
// The token could write any file in the repo, so the admin limits itself to these.
const WRITABLE = [/^data\/content\.json$/, /^assets\/(images|logos)\/[A-Za-z0-9][A-Za-z0-9._-]*$/];

const OUTSIDE_CHANGE = "The site's content changed outside the admin. Discard your draft to load it, then redo your edits.";

const utf8 = new TextEncoder();

function decodeBase64(base64) {
  const binary = atob(base64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

// The id Git gives a file with this content.
export async function blobSha(text) {
  const body = utf8.encode(text);
  const header = utf8.encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  const hash = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function createGitHub({ repo, branch, token, fetch: send = (...args) => fetch(...args) }) {
  async function call(method, path, body) {
    const res = await send(`https://api.github.com/repos/${repo}/${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "portfolio-admin",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // A string is already JSON.
      body: typeof body === "string" ? body : body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();

    const { message = res.statusText } = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Problem("GitHub rejected the token. It may have expired.", 502);
    if (res.status === 404) throw new Problem(`GitHub can't find ${path.split("?")[0]} on branch "${branch}".`, 502);
    if (!token && (res.status === 403 || res.status === 429)) {
      throw new Problem("GitHub is rate-limiting requests until the token is set.", 502);
    }
    const error = new Problem(`GitHub said ${res.status}: ${message}`, 502);
    error.githubStatus = res.status;
    throw error;
  }

  // Any file on the branch, as raw bytes. Null if it isn't there.
  async function readFile(path) {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const res = await send(`https://api.github.com/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github.raw+json",
        "User-Agent": "portfolio-admin",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (res.ok) return res;
    if (res.status === 404) return null;
    throw new Problem(`GitHub said ${res.status} while loading ${path}.`, 502);
  }

  async function readContent(ref = branch) {
    const file = await call("GET", `contents/${CONTENT_PATH}?ref=${encodeURIComponent(ref)}`);
    return { text: decodeBase64(file.content), sha: file.sha };
  }

  // The commits that changed content.json, newest first.
  async function history() {
    const commits = await call("GET", `commits?sha=${encodeURIComponent(branch)}&path=${CONTENT_PATH}&per_page=30`);
    return commits.map(({ sha, commit, html_url }) => ({
      sha,
      message: commit.message.split("\n")[0],
      date: commit.committer.date,
      url: html_url,
    }));
  }

  // Every file path on the branch.
  async function listFiles() {
    const { tree } = await call("GET", `git/trees/${encodeURIComponent(branch)}?recursive=1`);
    return new Set(tree.filter((item) => item.type === "blob").map((item) => item.path));
  }

  async function commit({ files, message, expectedContentSha }) {
    if (!token) throw new Problem("The GitHub token isn't set yet, so publishing is off.", 503);
    const blocked = files.find((file) => !WRITABLE.some((allowed) => allowed.test(file.path)));
    if (blocked) throw new Problem(`The admin doesn't write ${blocked.path}.`);

    const head = (await call("GET", `git/ref/heads/${branch}`)).object.sha;
    if ((await readContent(head)).sha !== expectedContentSha) throw new Problem(OUTSIDE_CHANGE, 409);

    const baseTree = (await call("GET", `git/commits/${head}`)).tree.sha;
    const entries = [];
    // Pictures go up one at a time, so only one is in memory.
    for (const { path, content, base64 } of files) {
      const entry = { path, mode: "100644", type: "blob" };
      if (base64) {
        // Already checked as base64, so it can be spliced in without re-encoding all of it.
        entry.sha = (await call("POST", "git/blobs", `{"encoding":"base64","content":"${await base64()}"}`)).sha;
      } else entry.content = content;
      entries.push(entry);
    }
    const tree = await call("POST", "git/trees", { base_tree: baseTree, tree: entries });
    if (tree.sha === baseTree) return null;

    const created = await call("POST", "git/commits", { message, tree: tree.sha, parents: [head] });
    try {
      await call("PATCH", `git/refs/heads/${branch}`, { sha: created.sha, force: false });
    } catch (error) {
      if (error.githubStatus === 422) throw new Problem("The branch moved while publishing. Try again.", 409);
      throw error;
    }
    return { sha: created.sha, url: `https://github.com/${repo}/commit/${created.sha}` };
  }

  return { readContent, readFile, history, listFiles, commit };
}

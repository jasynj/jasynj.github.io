// Shows pictures inside the admin: a pending upload from D1, otherwise the file on the branch
// the admin publishes to.

import { PICTURE_PATH } from "./uploads.js";

const CONTENT_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

export async function handleMedia(path, { store, repo, branch, fetch: send = (...args) => fetch(...args) }) {
  const missing = new Response("Not found", { status: 404 });
  if (!PICTURE_PATH.test(path)) return missing;
  const type = CONTENT_TYPES[path.split(".").pop().toLowerCase()];

  const data = await store.getUpload(path);
  // Decoding through a data: URL leaves the work to the runtime.
  const source = data
    ? await fetch(`data:${type};base64,${data}`)
    : await send(`https://raw.githubusercontent.com/${repo}/${branch}/${path}`);
  if (!source.ok) return missing;
  return new Response(source.body, { headers: { "Content-Type": type } });
}

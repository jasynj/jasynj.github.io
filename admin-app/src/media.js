// Shows pictures inside the admin: a pending upload from D1, otherwise the file on the branch
// the admin publishes to.

import { PICTURE_PATH } from "./uploads.js";

const CONTENT_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

// A pending upload as a response, or null if that path isn't waiting to be published.
export async function pendingPicture(path, store) {
  if (!PICTURE_PATH.test(path)) return null;
  const data = await store.getUpload(path);
  if (!data) return null;
  const type = CONTENT_TYPES[path.split(".").pop().toLowerCase()];
  // Decoding through a data: URL leaves the work to the runtime.
  const decoded = await fetch(`data:${type};base64,${data}`);
  return new Response(decoded.body, { headers: { "Content-Type": type } });
}

export async function handleMedia(path, { store, github }) {
  const missing = new Response("Not found", { status: 404 });
  if (!PICTURE_PATH.test(path)) return missing;

  const pending = await pendingPicture(path, store);
  if (pending) return pending;
  const file = await github.readFile(path);
  if (!file) return missing;
  return new Response(file.body, { headers: { "Content-Type": CONTENT_TYPES[path.split(".").pop().toLowerCase()] } });
}

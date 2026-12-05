// Pictures arrive already resized by the browser, as base64 text. They wait in D1 until an
// entry that uses them is published.

import { slug } from "../public/model.js";
import { Problem } from "./errors.js";

// D1 holds at most 2 MB in one value.
export const MAX_BASE64 = 1_900_000;

// Recognised by their first bytes, not by what the browser says they are. No SVG.
const TYPES = [
  { start: "/9j/", extension: "jpg" },
  { start: "iVBORw0KGgo", extension: "png" },
];

export const PICTURE_PATH = /^assets\/(images|logos)\/[A-Za-z0-9][A-Za-z0-9._-]*\.(jpe?g|png|webp|gif)$/i;

async function shortHash(text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash).slice(0, 4), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function saveUpload(store, { folder, name }, data) {
  if (!["images", "logos"].includes(folder)) throw new Problem("Pictures go in images or logos.");
  if (data.length > MAX_BASE64) throw new Problem("That picture is still too large after resizing.", 413);
  const type = TYPES.find((t) => data.startsWith(t.start));
  if (!type || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Problem("Only JPEG and PNG pictures can be stored.");

  // The hash makes every different picture a new file, so nothing existing is overwritten.
  const base = slug(String(name ?? "").replace(/\.[^.]*$/, "")).slice(0, 40) || "picture";
  const path = `assets/${folder}/${base}-${await shortHash(data)}.${type.extension}`;
  await store.addUpload(path, data, new Date().toISOString());
  return { path };
}

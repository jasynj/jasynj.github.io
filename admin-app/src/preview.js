// The whole site, as publishing would leave it: the branch's own files, with the draft's
// content.json and pending pictures swapped in. The real renderers do the drawing.

import { pendingPicture } from "./media.js";

const TYPES = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
};

// Only what the site is made of. `..` and hidden files are refused separately.
const SITE_FILE = /^(index\.html|(src|assets)\/[A-Za-z0-9][A-Za-z0-9._/-]*)$/;

// The preview runs the site's own scripts on the admin's address, so they may fetch only from
// the preview itself, never from the admin's API.
export function previewHeaders(origin) {
  return {
    "Cache-Control": "no-store",
    "Content-Security-Policy": [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "style-src-attr 'unsafe-inline'",
      "font-src https://fonts.gstatic.com",
      "img-src 'self' https: data:",
      "media-src 'self' https:",
      "frame-src https:",
      `connect-src ${origin}/preview/`,
      "form-action 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
    // YouTube refuses to play without a referrer.
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  };
}

// So a preview tab is never mistaken for the live site.
function markAsPreview(page) {
  return page
    .replace("<title>", "<title>Preview: ")
    .replace("</head>", '<link rel="stylesheet" href="/preview-banner.css"></head>')
    .replace("</body>", '<p class="admin-preview">Preview, not published</p></body>');
}

export async function handlePreview(path, { store, drafts, github }) {
  const file = path || "index.html";
  const type = TYPES[file.split(".").pop().toLowerCase()];
  const missing = new Response("Not found", { status: 404 });

  if (file === "data/content.json") {
    return new Response(await drafts.previewContent(), { headers: { "Content-Type": TYPES.json } });
  }
  if (!type || !SITE_FILE.test(file) || file.includes("..") || file.includes("/.")) return missing;

  const pending = await pendingPicture(file, store);
  if (pending) return pending;

  const found = await github.readFile(file);
  if (!found) return missing;
  const body = file === "index.html" ? markAsPreview(await found.text()) : found.body;
  return new Response(body, { headers: { "Content-Type": type } });
}

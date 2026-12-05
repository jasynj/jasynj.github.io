import { verifyAccess, isSameOrigin } from "./auth.js";
import { handleApi } from "./api.js";
import { createDrafts } from "./draft.js";
import { createGitHub } from "./github.js";
import { handleMedia } from "./media.js";
import { handlePreview, previewHeaders } from "./preview.js";
import { createStore } from "./store.js";

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": [
    "default-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    // Entries may point at a picture hosted elsewhere.
    "img-src 'self' https:",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

function secured(response, headers = SECURITY_HEADERS) {
  const copy = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) copy.headers.set(name, value);
  return copy;
}

const refuse = (message) => secured(new Response(message, { status: 403 }));

function services({ DB, GITHUB_REPO: repo, GITHUB_BRANCH: branch, GITHUB_TOKEN: token }) {
  const store = createStore(DB);
  const github = createGitHub({ repo, branch, token });
  return { store, github, drafts: createDrafts({ store, github, branch }) };
}

export default {
  async fetch(request, env) {
    const email = await verifyAccess(request, env);
    if (!email) return refuse("Not signed in.");
    if (!isSameOrigin(request)) return refuse("Cross-origin request refused.");

    const { pathname, origin } = new URL(request.url);
    if (pathname === "/api/me") return secured(Response.json({ email }));
    if (pathname.startsWith("/api/")) return secured(await handleApi(request, services(env).drafts));
    if (pathname.startsWith("/media/")) {
      return secured(await handleMedia(pathname.slice("/media/".length), services(env)));
    }
    // The trailing slash makes the site's relative paths stay inside the preview.
    if (pathname === "/preview") return secured(Response.redirect(`${origin}/preview/`, 302));
    if (pathname.startsWith("/preview/")) {
      const response = await handlePreview(pathname.slice("/preview/".length), services(env));
      return secured(response, previewHeaders(origin));
    }

    return secured(await env.ASSETS.fetch(request));
  },
};

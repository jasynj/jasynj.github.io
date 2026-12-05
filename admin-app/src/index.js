import { verifyAccess, isSameOrigin } from "./auth.js";
import { handleApi } from "./api.js";
import { createDrafts } from "./draft.js";
import { createGitHub } from "./github.js";
import { handleMedia } from "./media.js";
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

function secured(response) {
  const copy = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) copy.headers.set(name, value);
  return copy;
}

const refuse = (message) => secured(new Response(message, { status: 403 }));

export default {
  async fetch(request, env) {
    const email = await verifyAccess(request, env);
    if (!email) return refuse("Not signed in.");
    if (!isSameOrigin(request)) return refuse("Cross-origin request refused.");

    const { pathname } = new URL(request.url);
    if (pathname === "/api/me") return secured(Response.json({ email }));
    const { DB, GITHUB_REPO: repo, GITHUB_BRANCH: branch, GITHUB_TOKEN: token } = env;
    if (pathname.startsWith("/api/")) {
      const drafts = createDrafts({ store: createStore(DB), github: createGitHub({ repo, branch, token }), branch });
      return secured(await handleApi(request, drafts));
    }
    if (pathname.startsWith("/media/")) {
      return secured(await handleMedia(pathname.slice("/media/".length), { store: createStore(DB), repo, branch }));
    }

    return secured(await env.ASSETS.fetch(request));
  },
};

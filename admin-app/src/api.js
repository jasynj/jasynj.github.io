// The admin's API. Sign-in and origin are already checked by the time a request gets here.

import { Problem } from "./errors.js";

async function body(request) {
  try {
    return await request.json();
  } catch {
    throw new Problem("That request wasn't valid JSON.");
  }
}

const ROUTES = {
  "GET /api/draft": (drafts) => drafts.open(),
  "PUT /api/draft": async (drafts, request) => {
    const { doc, revision } = (await body(request)) ?? {};
    return drafts.save(doc, revision);
  },
  "POST /api/draft/discard": (drafts) => drafts.discard(),
  "POST /api/publish": async (drafts, request) => drafts.publish(((await body(request)) ?? {}).revision),
};

export async function handleApi(request, drafts) {
  const route = ROUTES[`${request.method} ${new URL(request.url).pathname}`];
  if (!route) return Response.json({ error: "Not found" }, { status: 404 });

  try {
    return Response.json(await route(drafts, request));
  } catch (error) {
    if (error instanceof Problem) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Something went wrong in the admin." }, { status: 500 });
  }
}

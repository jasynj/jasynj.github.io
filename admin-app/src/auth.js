// Cloudflare Access signs a token for each request it lets through. The Worker checks it
// again itself, so a missing or misconfigured Access policy can't open the admin.

import { createRemoteJWKSet, jwtVerify } from "jose";

const keySets = new Map();

function accessKeys(teamDomain) {
  if (!keySets.has(teamDomain)) {
    keySets.set(teamDomain, createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`)));
  }
  return keySets.get(teamDomain);
}

// Returns the signed-in email, or null for anything that isn't certainly Jason.
export async function verifyAccess(request, env, keys) {
  const { TEAM_DOMAIN, POLICY_AUD, ALLOWED_EMAIL } = env;
  if (!TEAM_DOMAIN || !POLICY_AUD || !ALLOWED_EMAIL) return null;

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, keys ?? accessKeys(TEAM_DOMAIN), {
      issuer: TEAM_DOMAIN,
      audience: POLICY_AUD,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });
    const email = String(payload.email ?? "").toLowerCase();
    return email === ALLOWED_EMAIL.toLowerCase() ? email : null;
  } catch {
    return null;
  }
}

// Anything that changes data has to come from the admin's own pages.
export function isSameOrigin(request) {
  if (request.method === "GET" || request.method === "HEAD") return true;
  return request.headers.get("Origin") === new URL(request.url).origin;
}

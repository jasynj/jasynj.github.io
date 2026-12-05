import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { verifyAccess, isSameOrigin } from "../src/auth.js";

const env = {
  TEAM_DOMAIN: "https://team.cloudflareaccess.com",
  POLICY_AUD: "the-aud",
  ALLOWED_EMAIL: "me@example.com",
};
const { publicKey, privateKey } = await generateKeyPair("RS256");
const other = await generateKeyPair("RS256");

async function token({ iss = env.TEAM_DOMAIN, aud = env.POLICY_AUD, email = env.ALLOWED_EMAIL, exp = "5m", key = privateKey } = {}) {
  const jwt = new SignJWT(email ? { email } : {}).setProtectedHeader({ alg: "RS256" }).setIssuer(iss).setAudience(aud);
  if (exp !== null) jwt.setExpirationTime(exp);
  return jwt.sign(key);
}

const request = (jwt) => new Request("https://admin.example/", { headers: jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {} });
const check = async (options, config = env) => verifyAccess(request(await token(options)), config, publicKey);

test("accepts the allowed email, ignoring case", async () => {
  assert.equal(await check(), "me@example.com");
  assert.equal(await check({ email: "Me@Example.com" }), "me@example.com");
});

test("refuses a request with no token or a malformed one", async () => {
  assert.equal(await verifyAccess(request(), env, publicKey), null);
  assert.equal(await verifyAccess(request("not-a-token"), env, publicKey), null);
});

test("refuses a token that is wrong in any one way", async () => {
  const cases = {
    "another email": { email: "someone@example.com" },
    "no email": { email: null },
    "another audience": { aud: "another-app" },
    "another issuer": { iss: "https://evil.cloudflareaccess.com" },
    "expired": { exp: "-1m" },
    "no expiry": { exp: null },
    "another signing key": { key: other.privateKey },
  };
  for (const [name, options] of Object.entries(cases)) {
    assert.equal(await check(options), null, name);
  }
});

test("refuses everyone while any setting is empty", async () => {
  for (const name of Object.keys(env)) {
    assert.equal(await check({}, { ...env, [name]: "" }), null, name);
  }
});

test("only the admin's own origin may change data", () => {
  const post = (origin) => new Request("https://admin.example/api/x", { method: "POST", headers: origin ? { Origin: origin } : {} });
  assert.equal(isSameOrigin(post("https://admin.example")), true);
  assert.equal(isSameOrigin(post("https://evil.example")), false);
  assert.equal(isSameOrigin(post()), false);
  assert.equal(isSameOrigin(new Request("https://admin.example/")), true);
});

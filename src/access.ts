import { HttpError, type Env } from "./types.js";

/** How long Cloudflare's signing keys are kept before they are fetched again. */
const KEYS_MAX_AGE_MS = 60 * 60 * 1000;
const KEYS_MIN_AGE_MS = 60 * 1000;

interface AccessKey extends JsonWebKey {
  kid?: string;
}
let cached: { team: string; at: number; keys: AccessKey[] } | undefined;

async function signingKey(team: string, kid: string, now: number): Promise<AccessKey | undefined> {
  const find = () => cached?.keys.find((key) => key.kid === kid);
  const age = cached?.team === team ? now - cached.at : Infinity;
  // An unknown key ID can be a new key, but must not cause a fetch per request.
  if (age > KEYS_MAX_AGE_MS || (!find() && age > KEYS_MIN_AGE_MS)) {
    const response = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!response.ok) throw new HttpError(503, "access_unavailable", "Cannot check the sign-in right now");
    const body = (await response.json()) as { keys?: AccessKey[] };
    cached = { team, at: now, keys: body.keys ?? [] };
  }
  return find();
}

function base64Url(text: string): Uint8Array {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

const unauthorized = () => new HttpError(401, "unauthorized", "Sign in through Cloudflare Access");

/**
 * Requires a sign-in that Cloudflare Access accepted for this application.
 * Access already stops everyone else; checking its signature here means a
 * missing or changed Access rule closes the page instead of opening it.
 */
export async function requireAccess(request: Request, env: Env, now = Date.now()): Promise<void> {
  const team = env.ACCESS_TEAM_DOMAIN;
  const audience = env.ACCESS_AUD;
  if (!team || !audience) {
    throw new HttpError(503, "access_unconfigured", "Developer sign-in is not configured");
  }
  const parts = (request.headers.get("cf-access-jwt-assertion") ?? "").split(".");
  if (parts.length !== 3) throw unauthorized();
  let header: { alg?: unknown; kid?: unknown };
  let claims: { iss?: unknown; aud?: unknown; exp?: unknown; nbf?: unknown };
  let signature: Uint8Array;
  try {
    const decode = (part: string) => JSON.parse(new TextDecoder().decode(base64Url(part)));
    header = decode(parts[0]!);
    claims = decode(parts[1]!);
    signature = base64Url(parts[2]!);
  } catch {
    throw unauthorized();
  }
  if (header?.alg !== "RS256" || typeof header.kid !== "string") throw unauthorized();
  const jwk = await signingKey(team, header.kid, now);
  if (!jwk) throw unauthorized();
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey(
    "jwk", { kty: "RSA", n: jwk.n, e: jwk.e } as JsonWebKey, algorithm, false, ["verify"]);
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!(await crypto.subtle.verify(algorithm.name, key, signature, signed))) throw unauthorized();
  const audiences = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
  const seconds = now / 1000;
  if (
    claims?.iss !== `https://${team}` ||
    !audiences.includes(audience) ||
    typeof claims.exp !== "number" || claims.exp <= seconds ||
    (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > seconds + 60))
  ) {
    throw unauthorized();
  }
}

import { HttpError, type Env } from "./types.js";

let fallbackSalt: Uint8Array | null = null;

function getFallbackSalt(): Uint8Array {
  if (!fallbackSalt) {
    fallbackSalt = new Uint8Array(32);
    crypto.getRandomValues(fallbackSalt);
  }
  return fallbackSalt;
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Derive an opaque, daily-rotating keyed hash of the client IP purely for
 * ephemeral edge rate limiting. The raw IP is never logged or persisted.
 */
export async function deriveClientRateLimitKey(
  request: Request,
  env: Env,
  scope: string,
  now = new Date(),
): Promise<string> {
  const clientIp = request.headers.get("cf-connecting-ip") ?? "anonymous";
  const utcDay = now.toISOString().slice(0, 10);
  const encoder = new TextEncoder();

  const keyMaterial = env.RATE_LIMIT_SALT
    ? encoder.encode(`${env.RATE_LIMIT_SALT}:${utcDay}:${scope}`)
    : getFallbackSalt();

  const hmacKey = await crypto.subtle.importKey(
    "raw",
    keyMaterial,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    hmacKey,
    encoder.encode(`${utcDay}:${scope}:${clientIp}`),
  );
  const digestHex = toHex(new Uint8Array(signature).subarray(0, 16));
  return `${scope}:${digestHex}`;
}

export async function enforceIngestRateLimits(
  request: Request,
  env: Env,
  now = new Date(),
  scope: "ingest" | "installs" = "ingest",
): Promise<void> {
  const clientLimit =
    scope === "installs" ? env.INSTALL_RATE_LIMIT ?? env.CLIENT_RATE_LIMIT : env.CLIENT_RATE_LIMIT;
  if (clientLimit) {
    const clientKey = await deriveClientRateLimitKey(request, env, scope, now);
    const clientDecision = await clientLimit.limit({ key: clientKey });
    if (!clientDecision.success) {
      throw new HttpError(
        429,
        "rate_limited",
        "Too many telemetry submissions; retry later",
        { "Retry-After": "60" },
      );
    }
  }

  if (env.LOCATION_BURST_LIMIT) {
    const burstDecision = await env.LOCATION_BURST_LIMIT.limit({
      key: "location:ingest",
    });
    if (!burstDecision.success) {
      throw new HttpError(
        429,
        "rate_limited",
        "Service is busy; retry later",
        { "Retry-After": "60" },
      );
    }
  }
}

export async function recordFailedExportAuth(
  request: Request,
  env: Env,
  now = new Date(),
): Promise<void> {
  if (!env.CLIENT_RATE_LIMIT) {
    return;
  }
  const key = await deriveClientRateLimitKey(
    request,
    env,
    "export-auth-fail",
    now,
  );
  const decision = await env.CLIENT_RATE_LIMIT.limit({ key });
  if (!decision.success) {
    throw new HttpError(
      429,
      "rate_limited",
      "Too many failed authentication attempts; retry later",
      { "Retry-After": "60" },
    );
  }
}

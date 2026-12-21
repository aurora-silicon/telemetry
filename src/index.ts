import { ADMIN_HTML } from "./admin-ui.js";
import { computeAnalytics } from "./analytics.js";
import { verifyExportAuth } from "./auth.js";
import {
  computePublicInstalls,
  forgetReportIds,
  INSTALL_MAX_BODY_BYTES,
  recordInstall,
  validateInstallReport,
} from "./installs.js";
import { computePublicGpubench, computePublicStats } from "./public-stats.js";
import { PUBLIC_HTML } from "./public-ui.js";
import {
  enforceIngestRateLimits,
  recordFailedExportAuth,
} from "./rate-limit.js";
import { HttpError, type Env, type StoredEvent } from "./types.js";
import {
  assertJsonContentType,
  DEFAULT_MAX_BODY_BYTES,
  MAX_JSON_DEPTH,
  MAX_JSON_VALUES,
  parseLimit,
  parseUtf8Json,
  readBoundedBody,
  resolveMaxBodyBytes,
  validateExportKey,
  validateExportPrefix,
  validateIngestPayload,
} from "./validation.js";

const SERVICE_NAME = "aurora-telemetry";
const REPO_URL = "https://github.com/aurora-silicon/telemetry";
const NDJSON_FETCH_BATCH_SIZE = 10;

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(`${JSON.stringify(body)}\n`, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function generateEventId(now: Date): string {
  const iso = now.toISOString(); // YYYY-MM-DDTHH:MM:SS.mmmZ
  const compact = iso.replace(/[-:.]/g, ""); // YYYYMMDDTHHMMSSmmmZ
  const rand = new Uint8Array(8);
  crypto.getRandomValues(rand);
  let hex = "";
  for (let i = 0; i < rand.length; i += 1) {
    hex += rand[i]!.toString(16).padStart(2, "0");
  }
  return `${compact}-${hex}`;
}

function buildObjectKey(type: string, receivedAt: string, id: string): string {
  const datePart = receivedAt.slice(0, 10);
  return `events/${type}/${datePart}/${id}.json`;
}

async function handleIngest(request: Request, env: Env): Promise<Response> {
  const now = new Date();
  await enforceIngestRateLimits(request, env, now);
  assertJsonContentType(request.headers.get("content-type"));

  const maxBytes = resolveMaxBodyBytes(env.MAX_BODY_BYTES);
  const bytes = await readBoundedBody(request, maxBytes);
  const parsed = parseUtf8Json(bytes);
  const payload = validateIngestPayload(parsed);

  const receivedAt = now.toISOString();
  const id = generateEventId(now);
  const key = buildObjectKey(payload.type, receivedAt, id);

  const stored: StoredEvent = {
    id,
    received_at: receivedAt,
    type: payload.type,
    ...(payload.schema_version !== undefined
      ? { schema_version: payload.schema_version }
      : {}),
    ...(payload.source !== undefined ? { source: payload.source } : {}),
    data: payload.data,
  };

  await env.TELEMETRY_BUCKET.put(key, `${JSON.stringify(stored)}\n`, {
    httpMetadata: {
      contentType: "application/json; charset=utf-8",
    },
  });

  return jsonResponse(
    {
      ok: true,
      id,
      type: payload.type,
      received_at: receivedAt,
    },
    201,
  );
}

async function handleInstallReport(request: Request, env: Env): Promise<Response> {
  const now = new Date();
  await enforceIngestRateLimits(request, env, now, "installs");
  assertJsonContentType(request.headers.get("content-type"));
  const bytes = await readBoundedBody(request, INSTALL_MAX_BODY_BYTES);
  const report = validateInstallReport(parseUtf8Json(bytes));
  const result = await recordInstall(report, env, now);
  return jsonResponse({ ok: true, result }, result === "counted" ? 201 : 200);
}

/** Cached at the edge, so page views do not each read the database. */
async function handlePublicInstalls(url: URL, env: Env): Promise<Response> {
  const cache = typeof caches === "undefined" ? undefined : caches.default;
  const key = new Request(`${url.origin}${url.pathname}`);
  const hit = await cache?.match(key);
  if (hit) return hit;
  const response = new Response(`${JSON.stringify(await computePublicInstalls(env))}\n`, {
    headers: {
      ...PUBLIC_CORS_HEADERS,
      "Cache-Control": "public, max-age=300",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
  await cache?.put(key, response.clone());
  return response;
}

async function requireExportAuth(request: Request, env: Env): Promise<void> {
  const result = await verifyExportAuth(request, env.EXPORT_TOKEN);
  if (result === "ok") {
    return;
  }
  if (result === "unconfigured") {
    throw new HttpError(
      503,
      "export_disabled",
      "Private export is not configured on this deployment",
    );
  }
  await recordFailedExportAuth(request, env);
  throw new HttpError(401, "unauthorized", "Valid Bearer token required", {
    "WWW-Authenticate": 'Bearer realm="aurora-telemetry-export"',
  });
}

async function handleExportList(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  await requireExportAuth(request, env);

  const prefix = validateExportPrefix(
    url.searchParams.get("type"),
    url.searchParams.get("date"),
  );
  const limit = parseLimit(url.searchParams.get("limit"), 100, 1000);
  const cursor = url.searchParams.get("cursor") ?? undefined;

  const listing = await env.TELEMETRY_BUCKET.list({
    prefix,
    limit,
    cursor,
  });

  return jsonResponse({
    ok: true,
    prefix,
    events: listing.objects.map((obj) => ({
      key: obj.key,
      size: obj.size,
      uploaded: obj.uploaded.toISOString(),
    })),
    truncated: listing.truncated,
    cursor: listing.truncated ? listing.cursor : null,
  });
}

async function handleExportObject(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  await requireExportAuth(request, env);

  const key = validateExportKey(url.searchParams.get("key"));
  const object = await env.TELEMETRY_BUCKET.get(key);
  if (!object) {
    throw new HttpError(404, "not_found", "Event object not found");
  }

  return new Response(object.body, {
    status: 200,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function handleExportNdjson(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  await requireExportAuth(request, env);

  const prefix = validateExportPrefix(
    url.searchParams.get("type"),
    url.searchParams.get("date"),
  );
  const limit = parseLimit(url.searchParams.get("limit"), 100, 500);
  const cursor = url.searchParams.get("cursor") ?? undefined;

  const listing = await env.TELEMETRY_BUCKET.list({
    prefix,
    limit,
    cursor,
  });

  const keys = listing.objects.map((obj) => obj.key);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (let i = 0; i < keys.length; i += NDJSON_FETCH_BATCH_SIZE) {
          const batchKeys = keys.slice(i, i + NDJSON_FETCH_BATCH_SIZE);
          const objects = await Promise.all(
            batchKeys.map((key) => env.TELEMETRY_BUCKET.get(key)),
          );
          for (const obj of objects) {
            if (!obj) {
              continue;
            }
            const text = (await obj.text()).trim();
            if (text.length > 0) {
              controller.enqueue(encoder.encode(`${text}\n`));
            }
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  const headers: Record<string, string> = {
    ...SECURITY_HEADERS,
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "X-Event-Count": String(keys.length),
  };
  if (listing.truncated && listing.cursor) {
    headers["X-Next-Cursor"] = listing.cursor;
  }

  return new Response(stream, {
    status: 200,
    headers,
  });
}

const PUBLIC_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const PUBLIC_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Cache-Control": "public, max-age=60",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function handlePublicPage(method: string): Response {
  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=60",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": PUBLIC_CSP,
    "X-Frame-Options": "DENY",
    Vary: "Accept",
  };
  if (method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }
  return new Response(PUBLIC_HTML, { status: 200, headers });
}

async function handlePublicStats(url: URL, env: Env): Promise<Response> {
  const stats = await computePublicStats(url, env);
  return new Response(`${JSON.stringify(stats)}\n`, {
    status: 200,
    headers: {
      ...PUBLIC_CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function handlePublicGpubench(url: URL, env: Env): Promise<Response> {
  const feed = await computePublicGpubench(url, env);
  return new Response(`${JSON.stringify(feed)}\n`, {
    status: 200,
    headers: {
      ...PUBLIC_CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

const ADMIN_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function handleAdminAnalytics(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response> {
  await requireExportAuth(request, env);
  const analytics = await computeAnalytics(url, env);
  return jsonResponse(analytics);
}

function handleAdminPage(method: string): Response {
  const headers: Record<string, string> = {
    ...SECURITY_HEADERS,
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": ADMIN_CSP,
    "X-Frame-Options": "DENY",
  };
  if (method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }
  return new Response(ADMIN_HTML, { status: 200, headers });
}

function methodNotAllowed(allowed: string[]): Response {
  return jsonResponse(
    {
      ok: false,
      error: "method_not_allowed",
      message: `Allowed methods: ${allowed.join(", ")}`,
    },
    405,
    { Allow: allowed.join(", ") },
  );
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();

  try {
    if (pathname === "/health") {
      if (method !== "GET" && method !== "HEAD") {
        return methodNotAllowed(["GET", "HEAD"]);
      }
      return method === "HEAD"
        ? new Response(null, { status: 200, headers: SECURITY_HEADERS })
        : jsonResponse({ ok: true, service: SERVICE_NAME });
    }

    if (pathname === "/") {
      if (method !== "GET" && method !== "HEAD") {
        return methodNotAllowed(["GET", "HEAD"]);
      }
      const accept = request.headers.get("accept") ?? "";
      if (accept.includes("text/html")) {
        return handlePublicPage(method);
      }
      return method === "HEAD"
        ? new Response(null, { status: 200, headers: { ...SECURITY_HEADERS, Vary: "Accept" } })
        : jsonResponse(
            {
              ok: true,
              service: SERVICE_NAME,
              repository: REPO_URL,
              endpoints: {
                health: "GET /health",
                ingest: "POST /v1/events",
                public_stats: "GET /v1/public/stats",
                public_gpubench: "GET /v1/public/gpubench",
                install_report: "POST /v1/installs",
                public_installs: "GET /v1/public/installs",
                admin: "GET /admin",
              },
              limits: {
                max_body_bytes: resolveMaxBodyBytes(env.MAX_BODY_BYTES ?? String(DEFAULT_MAX_BODY_BYTES)),
                max_json_depth: MAX_JSON_DEPTH,
                max_json_values: MAX_JSON_VALUES,
              },
            },
            200,
            { Vary: "Accept" },
          );
    }

    if (pathname === "/v1/public/stats") {
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
      }
      if (method !== "GET" && method !== "HEAD") {
        return methodNotAllowed(["GET", "HEAD", "OPTIONS"]);
      }
      return method === "HEAD"
        ? new Response(null, { status: 200, headers: PUBLIC_CORS_HEADERS })
        : await handlePublicStats(url, env);
    }

    if (pathname === "/v1/public/gpubench") {
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
      }
      if (method !== "GET" && method !== "HEAD") {
        return methodNotAllowed(["GET", "HEAD", "OPTIONS"]);
      }
      return method === "HEAD"
        ? new Response(null, { status: 200, headers: PUBLIC_CORS_HEADERS })
        : await handlePublicGpubench(url, env);
    }

    if (pathname === "/v1/public/installs") {
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
      }
      if (method !== "GET" && method !== "HEAD") {
        return methodNotAllowed(["GET", "HEAD", "OPTIONS"]);
      }
      return method === "HEAD"
        ? new Response(null, { status: 200, headers: PUBLIC_CORS_HEADERS })
        : await handlePublicInstalls(url, env);
    }

    if (pathname === "/v1/installs") {
      if (method !== "POST") {
        return methodNotAllowed(["POST"]);
      }
      return await handleInstallReport(request, env);
    }

    if (pathname === "/v1/events") {
      if (method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            ...SECURITY_HEADERS,
            Allow: "POST, OPTIONS",
          },
        });
      }
      if (method !== "POST") {
        return methodNotAllowed(["POST", "OPTIONS"]);
      }
      return await handleIngest(request, env);
    }

    if (pathname === "/admin" || pathname === "/admin/") {
      if (method !== "GET" && method !== "HEAD") {
        return methodNotAllowed(["GET", "HEAD"]);
      }
      return handleAdminPage(method);
    }

    if (pathname === "/v1/admin/analytics") {
      if (method !== "GET") {
        return methodNotAllowed(["GET"]);
      }
      return await handleAdminAnalytics(request, url, env);
    }

    if (pathname === "/v1/export/events") {
      if (method !== "GET") {
        return methodNotAllowed(["GET"]);
      }
      return await handleExportList(request, url, env);
    }

    if (pathname === "/v1/export/object") {
      if (method !== "GET") {
        return methodNotAllowed(["GET"]);
      }
      return await handleExportObject(request, url, env);
    }

    if (pathname === "/v1/export/ndjson") {
      if (method !== "GET") {
        return methodNotAllowed(["GET"]);
      }
      return await handleExportNdjson(request, url, env);
    }

    return jsonResponse(
      { ok: false, error: "not_found", message: "Not found" },
      404,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse(
        {
          ok: false,
          error: err.code,
          message: err.message,
        },
        err.status,
        err.headers,
      );
    }
    return jsonResponse(
      {
        ok: false,
        error: "internal_error",
        message: "Internal server error",
      },
      500,
    );
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
  scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    return forgetReportIds(env);
  },
} satisfies ExportedHandler<Env>;

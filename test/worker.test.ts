import { describe, expect, it, vi } from "vitest";
import { handleRequest } from "../src/index.js";
import type { Env, RateLimitBinding } from "../src/types.js";

async function gzipBytes(text: string): Promise<Uint8Array> {
  const input = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(input);
      controller.close();
    },
  }).pipeThrough(
    new CompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>,
  );
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

interface StoredObject {
  body: Uint8Array;
  uploaded: Date;
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
}

class MemoryR2Bucket {
  readonly objects = new Map<string, StoredObject>();

  async put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream | Blob | null,
    options?: R2PutOptions,
  ): Promise<R2Object> {
    let bytes: Uint8Array;
    if (typeof value === "string") {
      bytes = new TextEncoder().encode(value);
    } else if (value instanceof Uint8Array) {
      bytes = value;
    } else if (value instanceof ArrayBuffer) {
      bytes = new Uint8Array(value);
    } else {
      throw new Error("Unsupported test put value");
    }
    const uploaded = new Date();
    this.objects.set(key, {
      body: bytes,
      uploaded,
      httpMetadata: options?.httpMetadata as R2HTTPMetadata | undefined,
      customMetadata: options?.customMetadata,
    });
    return {
      key,
      size: bytes.byteLength,
      uploaded,
    } as unknown as R2Object;
  }

  async get(key: string): Promise<R2ObjectBody | null> {
    const entry = this.objects.get(key);
    if (!entry) {
      return null;
    }
    const bytes = entry.body;
    return {
      key,
      size: bytes.byteLength,
      uploaded: entry.uploaded,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      async text() {
        return new TextDecoder().decode(bytes);
      },
      async json<T>() {
        return JSON.parse(new TextDecoder().decode(bytes)) as T;
      },
    } as unknown as R2ObjectBody;
  }

  async list(options?: R2ListOptions): Promise<R2Objects> {
    const prefix = options?.prefix ?? "";
    const limit = options?.limit ?? 1000;
    const startAfter = options?.cursor ? Number.parseInt(options.cursor, 10) : 0;

    const matched = [...this.objects.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b));

    const slice = matched.slice(startAfter, startAfter + limit);
    const truncated = startAfter + limit < matched.length;
    return {
      objects: slice.map(([key, entry]) => ({
        key,
        size: entry.body.byteLength,
        uploaded: entry.uploaded,
      })) as unknown as R2Object[],
      truncated,
      cursor: truncated ? String(startAfter + limit) : undefined,
      delimitedPrefixes: [],
    } as R2Objects;
  }
}

class MemoryRateLimiter implements RateLimitBinding {
  readonly counts = new Map<string, number>();
  readonly seenKeys: string[] = [];

  constructor(private readonly maxPerKey: number) {}

  async limit(options: { key: string }): Promise<{ success: boolean }> {
    this.seenKeys.push(options.key);
    const count = (this.counts.get(options.key) ?? 0) + 1;
    this.counts.set(options.key, count);
    return { success: count <= this.maxPerKey };
  }
}

function makeEnv(overrides: Partial<Env> = {}): {
  env: Env;
  bucket: MemoryR2Bucket;
  clientLimiter: MemoryRateLimiter;
  locationLimiter: MemoryRateLimiter;
} {
  const bucket = new MemoryR2Bucket();
  const clientLimiter = new MemoryRateLimiter(30);
  const locationLimiter = new MemoryRateLimiter(600);
  const env: Env = {
    TELEMETRY_BUCKET: bucket as unknown as R2Bucket,
    CLIENT_RATE_LIMIT: clientLimiter,
    LOCATION_BURST_LIMIT: locationLimiter,
    EXPORT_TOKEN: "test-export-token-0123456789abcdef",
    RATE_LIMIT_SALT: "test-salt-value-0123456789",
    ...overrides,
  };
  return { env, bucket, clientLimiter, locationLimiter };
}

async function getSignedIn(env: Env, path: string): Promise<any> {
  const headers = { Authorization: `Bearer ${env.EXPORT_TOKEN}` };
  const res = await handleRequest(new Request(`https://telemetry.aurorasilicon.org${path}`, { headers }), env);
  return res.json();
}

describe("aurora-telemetry worker", () => {
  it("serves health and service metadata without exposing stored data", async () => {
    const { env } = makeEnv();

    const healthRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/health"),
      env,
    );
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await healthRes.json()).toEqual({
      ok: true,
      service: "aurora-telemetry",
    });

    const rootRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/"),
      env,
    );
    expect(rootRes.status).toBe(200);
    const rootJson = (await rootRes.json()) as Record<string, unknown>;
    expect(rootJson["ok"]).toBe(true);
    expect(rootJson["service"]).toBe("aurora-telemetry");
  });

  it("ingests gpubench and installer events and stores zero client metadata", async () => {
    const { env, bucket, clientLimiter } = makeEnv();
    const logSpy = vi.spyOn(console, "log");
    const infoSpy = vi.spyOn(console, "info");
    const warnSpy = vi.spyOn(console, "warn");
    const errSpy = vi.spyOn(console, "error");

    const rawIp = "203.0.113.42";
    const gpubenchBody = {
      type: "gpubench",
      schema_version: 1,
      source: "gpubench/cli",
      data: {
        device: "m5-pro",
        os: "linux",
        api: "vulkan",
        scores: {
          "core-a.submit": 48210.5,
          "rt.scene.bvh": 124.9,
        },
        results: [
          { test: "compute.noop", median_us: 12.4, status: "ok" },
        ],
      },
    };

    const res = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "CF-Connecting-IP": rawIp,
          "User-Agent": "curl/8.10.0-secret-ua",
          "CF-Ray": "8abcdef123456789-EWR",
          "X-Forwarded-For": rawIp,
          Cookie: "session=secret",
        },
        body: JSON.stringify(gpubenchBody),
      }),
      env,
    );

    expect(res.status).toBe(201);
    const reply = (await res.json()) as Record<string, unknown>;
    expect(reply["ok"]).toBe(true);
    expect(reply["type"]).toBe("gpubench");
    expect(typeof reply["id"]).toBe("string");
    expect(typeof reply["received_at"]).toBe("string");

    // Rate-limit key must never contain raw IP.
    expect(clientLimiter.seenKeys.length).toBe(1);
    expect(clientLimiter.seenKeys[0]).not.toContain(rawIp);

    // No application logs emitted.
    expect(logSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();

    // Verify stored R2 object contains only event envelope + data.
    expect(bucket.objects.size).toBe(1);
    const firstEntry = [...bucket.objects.entries()][0];
    expect(firstEntry).toBeDefined();
    const [storedKey, storedObj] = firstEntry!;
    expect(storedKey).toMatch(/^events\/gpubench\/\d{4}-\d{2}-\d{2}\/.+\.json$/);
    expect(storedObj.customMetadata).toBeUndefined();

    const storedText = new TextDecoder().decode(storedObj.body);
    expect(storedText).not.toContain(rawIp);
    expect(storedText).not.toContain("secret-ua");
    expect(storedText).not.toContain("8abcdef123456789");
    expect(storedText).not.toContain("session=secret");

    const parsedStored = JSON.parse(storedText) as Record<string, unknown>;
    expect(Object.keys(parsedStored).sort()).toEqual([
      "data",
      "id",
      "received_at",
      "schema_version",
      "source",
      "type",
    ]);
    expect(parsedStored["data"]).toEqual(gpubenchBody.data);

    // Installer opt-in payload matching aurora-installer contract.
    const installerRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "installer",
          schema_version: 1,
          data: {
            profile: "fedora-gnome",
            stage: "recovery_handoff",
          },
        }),
      }),
      env,
    );
    expect(installerRes.status).toBe(201);
    expect(bucket.objects.size).toBe(2);
  });

  it("accepts gzip-compressed payloads and blocks gzip bombs", async () => {
    const { env, bucket } = makeEnv({ MAX_BODY_BYTES: "4096" });

    const validPayload = JSON.stringify({
      type: "gpubench",
      data: { compressed: true, score: 99.5 },
    });
    const compressed = await gzipBytes(validPayload);

    const okRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Encoding": "gzip",
        },
        body: compressed,
      }),
      env,
    );
    expect(okRes.status).toBe(201);
    expect(bucket.objects.size).toBe(1);

    // Gzip bomb: compresses to tiny size, expands past MAX_BODY_BYTES (4096).
    const hugeJson = JSON.stringify({
      type: "gpubench",
      data: { blob: "A".repeat(20_000) },
    });
    const bomb = await gzipBytes(hugeJson);
    expect(bomb.byteLength).toBeLessThan(1024);

    const bombRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Encoding": "gzip",
        },
        body: bomb,
      }),
      env,
    );
    expect(bombRes.status).toBe(413);
    expect(bucket.objects.size).toBe(1);
  });

  it("enforces content-type, payload bounds, nesting depth, and schema rules", async () => {
    const { env } = makeEnv({ MAX_BODY_BYTES: "2048" });

    // Wrong Content-Type
    const wrongCt = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: '{"type":"gpubench","data":{}}',
      }),
      env,
    );
    expect(wrongCt.status).toBe(415);

    // Oversized body
    const tooLarge = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "gpubench", data: { pad: "x".repeat(3000) } }),
      }),
      env,
    );
    expect(tooLarge.status).toBe(413);

    // Invalid event type (path traversal attempt)
    const badType = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "../etc/passwd", data: {} }),
      }),
      env,
    );
    expect(badType.status).toBe(400);

    // Unknown top-level field
    const unknownKey = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "gpubench", payload: {}, data: {} }),
      }),
      env,
    );
    expect(unknownKey.status).toBe(400);

    // Non-object data
    const arrayData = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "gpubench", data: [1, 2, 3] }),
      }),
      env,
    );
    expect(arrayData.status).toBe(400);

    // Excessive nesting depth (>32)
    let nested: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 35; i += 1) {
      nested = { child: nested };
    }
    const tooDeep = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "gpubench", data: nested }),
      }),
      env,
    );
    expect(tooDeep.status).toBe(400);
    const tooDeepBody = (await tooDeep.json()) as Record<string, unknown>;
    expect(tooDeepBody["error"]).toBe("max_depth_exceeded");

    // Wrong method on /v1/events
    const wrongMethod = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "GET",
      }),
      env,
    );
    expect(wrongMethod.status).toBe(405);

    // Invalid UTF-8 bytes
    const badUtf8 = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: new Uint8Array([0xff, 0xfe, 0xfd]),
      }),
      env,
    );
    expect(badUtf8.status).toBe(400);
    expect(((await badUtf8.json()) as Record<string, unknown>)["error"]).toBe(
      "invalid_utf8",
    );

    // OPTIONS on /v1/events
    const optionsRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "OPTIONS",
      }),
      env,
    );
    expect(optionsRes.status).toBe(204);
    expect(optionsRes.headers.get("allow")).toBe("POST, OPTIONS");

    // Exceeds MAX_JSON_VALUES (50,000)
    const { env: bigEnv } = makeEnv({ MAX_BODY_BYTES: "2097152" });
    const tooManyValues = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "gpubench",
          data: { arr: new Array(50_005).fill(0) },
        }),
      }),
      bigEnv,
    );
    expect(tooManyValues.status).toBe(400);
    expect(
      ((await tooManyValues.json()) as Record<string, unknown>)["error"],
    ).toBe("max_values_exceeded");
  });

  it("enforces per-client and per-location burst rate limits", async () => {
    const clientLimiter = new MemoryRateLimiter(2);
    const { env } = makeEnv({ CLIENT_RATE_LIMIT: clientLimiter });

    const req = () =>
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "198.51.100.10",
        },
        body: JSON.stringify({ type: "gpubench", data: { ok: true } }),
      });

    expect((await handleRequest(req(), env)).status).toBe(201);
    expect((await handleRequest(req(), env)).status).toBe(201);
    const limited = await handleRequest(req(), env);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
  });

  it("counts one IPv6 network as one client", async () => {
    const { env } = makeEnv({ CLIENT_RATE_LIMIT: new MemoryRateLimiter(2) });
    const from = async (address: string) =>
      (await handleRequest(
        new Request("https://telemetry.aurorasilicon.org/v1/events", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": address },
          body: JSON.stringify({ type: "gpubench", data: { ok: true } }),
        }),
        env,
      )).status;

    expect(await from("2001:db8:1:2::1")).toBe(201);
    expect(await from("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(201);
    expect(await from("2001:db8:1:2:3::")).toBe(429);
    expect(await from("2001:db8:1:3::1")).toBe(201);
    expect(await from("2001:db8::1")).toBe(201);
    expect(await from("2001:db8:0:0:5::1")).toBe(201);
    expect(await from("2001:db8::2")).toBe(429);
    // IPv4 addresses stay separate.
    expect(await from("198.51.100.10")).toBe(201);
    expect(await from("198.51.100.11")).toBe(201);
    expect(await from("198.51.100.10")).toBe(201);
    expect(await from("198.51.100.10")).toBe(429);
  });

  it("protects private export endpoints and supports listing, object fetch, and NDJSON", async () => {
    const { env } = makeEnv();
    const authHeader = {
      Authorization: "Bearer test-export-token-0123456789abcdef",
    };

    // Fail closed when EXPORT_TOKEN is unset
    const { env: unconfiguredEnv } = makeEnv({ EXPORT_TOKEN: undefined });
    const disabled = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/export/events"),
      unconfiguredEnv,
    );
    expect(disabled.status).toBe(503);

    // Reject missing or wrong Bearer token
    const missingAuth = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/export/events"),
      env,
    );
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/export/events", {
        headers: { Authorization: "Bearer wrong-token-0123456789abcdef" },
      }),
      env,
    );
    expect(wrongAuth.status).toBe(401);

    // Ingest two events of different types
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "gpubench", data: { score: 1 } }),
      }),
      env,
    );
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "installer", data: { step: "done" } }),
      }),
      env,
    );

    // List filtered by type
    const listRes = await handleRequest(
      new Request(
        "https://telemetry.aurorasilicon.org/v1/export/events?type=gpubench",
        { headers: authHeader },
      ),
      env,
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      ok: boolean;
      events: Array<{ key: string }>;
    };
    expect(listBody.ok).toBe(true);
    expect(listBody.events).toHaveLength(1);
    const key = listBody.events[0]!.key;

    // Fetch single object
    const objRes = await handleRequest(
      new Request(
        `https://telemetry.aurorasilicon.org/v1/export/object?key=${encodeURIComponent(key)}`,
        { headers: authHeader },
      ),
      env,
    );
    expect(objRes.status).toBe(200);
    const objBody = (await objRes.json()) as { type: string; data: { score: number } };
    expect(objBody.type).toBe("gpubench");
    expect(objBody.data.score).toBe(1);

    // Reject invalid/traversal object key
    const traversal = await handleRequest(
      new Request(
        "https://telemetry.aurorasilicon.org/v1/export/object?key=events/gpubench/2026-12-13/../../secret.json",
        { headers: authHeader },
      ),
      env,
    );
    expect(traversal.status).toBe(400);

    // Reject impossible calendar date
    const badDate = await handleRequest(
      new Request(
        "https://telemetry.aurorasilicon.org/v1/export/events?type=gpubench&date=2026-02-31",
        { headers: authHeader },
      ),
      env,
    );
    expect(badDate.status).toBe(400);

    // Export all as NDJSON
    const ndjsonRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/export/ndjson", {
        headers: authHeader,
      }),
      env,
    );
    expect(ndjsonRes.status).toBe(200);
    expect(ndjsonRes.headers.get("content-type")).toContain("application/x-ndjson");
    const lines = (await ndjsonRes.text()).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => (JSON.parse(line) as { type: string }).type).sort()).toEqual([
      "gpubench",
      "installer",
    ]);
  });

  it("serves admin UI shell without private data and computes auth-protected analytics", async () => {
    const { env } = makeEnv();
    const authHeader = {
      Authorization: "Bearer test-export-token-0123456789abcdef",
    };

    // Admin HTML shell loads with strict CSP and contains zero telemetry data.
    const pageRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/admin"),
      env,
    );
    expect(pageRes.status).toBe(200);
    expect(pageRes.headers.get("content-type")).toContain("text/html");
    expect(pageRes.headers.get("x-frame-options")).toBe("DENY");
    expect(pageRes.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const html = await pageRes.text();
    expect(html).toContain("Aurora Telemetry");
    expect(html).not.toContain("test-export-token");

    // Analytics API requires auth and fails closed when unconfigured.
    const unauth = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/admin/analytics"),
      env,
    );
    expect(unauth.status).toBe(401);

    const { env: unconfigured } = makeEnv({ EXPORT_TOKEN: undefined });
    const disabled = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/admin/analytics"),
      unconfigured,
    );
    expect(disabled.status).toBe(503);

    // Ingest one of each domain event type.
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "gpubench",
          schema_version: 1,
          source: "gpubench/upload",
          data: {
            device: "m5-pro",
            os: "linux",
            api: "vulkan",
            summary: { total: 82, ok: 70, skip: 12, fail: 0 },
          },
        }),
      }),
      env,
    );
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "installer",
          schema_version: 1,
          data: { profile: "fedora-gnome", stage: "recovery_handoff" },
        }),
      }),
      env,
    );
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "device-qualification",
          schema_version: 1,
          source: "aurora-diag",
          data: {
            device: "j714s",
            results: {
              j714s: {
                Boot: { state: "works", note: "Linux reached userspace." },
                "Wi-Fi": { state: "partial", note: "Link up." },
              },
            },
          },
        }),
      }),
      env,
    );

    const res = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/admin/analytics?days=7", {
        headers: authHeader,
      }),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      totals: { events: number; types: number };
      daily: Array<{ total: number }>;
      breakdowns: {
        installer: { sampled: number; by_profile: Record<string, number> };
        gpubench: { sampled: number; by_device: Record<string, number>; results: { ok: number; skip: number } };
        device_qualification: { sampled: number; by_board: Record<string, number>; feature_states: Record<string, number> };
      };
      recent: Array<{ type: string; summary: string }>;
    };

    expect(body.ok).toBe(true);
    expect(body.totals.events).toBe(3);
    expect(body.totals.types).toBe(3);
    expect(body.daily).toHaveLength(7);
    expect(body.breakdowns.installer.sampled).toBe(1);
    expect(body.breakdowns.installer.by_profile["fedora-gnome"]).toBe(1);
    expect(body.breakdowns.gpubench.sampled).toBe(1);
    expect(body.breakdowns.gpubench.by_device["m5-pro"]).toBe(1);
    expect(body.breakdowns.gpubench.results.ok).toBe(70);
    expect(body.breakdowns.gpubench.results.skip).toBe(12);
    expect(body.breakdowns.device_qualification.sampled).toBe(1);
    expect(body.breakdowns.device_qualification.by_board["j714s"]).toBe(1);
    expect(body.breakdowns.device_qualification.feature_states["works"]).toBe(1);
    expect(body.breakdowns.device_qualification.feature_states["partial"]).toBe(1);
    expect(body.recent).toHaveLength(3);
  });

  it("serves public transparency page, aggregated public stats, and crowdsourced gpubench feed", async () => {
    const { env } = makeEnv();

    // Browser Accept: text/html on / returns the public transparency page.
    const htmlRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/", {
        headers: { Accept: "text/html,application/xhtml+xml" },
      }),
      env,
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    expect(htmlRes.headers.get("vary")).toBe("Accept");
    expect(await htmlRes.text()).toContain("Aurora Silicon Telemetry");

    // Ingest one of each type (including a detailed gpubench row).
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "gpubench",
          schema_version: 1,
          source: "gpubench/upload",
          data: {
            device: "m5-pro",
            os: "linux",
            api: "vulkan",
            meta: {
              kernel: "7.3.0-aurora",
              mesa_sha: "abc1234",
              gpu: { name: "Apple M5 Pro" },
            },
            summary: { total: 2, ok: 1, skip: 1, fail: 0 },
            results: [
              {
                test: "submit.empty",
                status: "ok",
                primary: "us_per_submit",
                metrics: {
                  us_per_submit: { unit: "us", better: "lower", median: 11.5 },
                },
              },
              { test: "rt.pipe", status: "skip" },
            ],
          },
        }),
      }),
      env,
    );
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "installer",
          schema_version: 1,
          data: { profile: "fedora-gnome", stage: "recovery_handoff" },
        }),
      }),
      env,
    );
    await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "device-qualification",
          schema_version: 1,
          source: "aurora-diag",
          data: {
            device: "j700",
            software: { kernel: { release: "7.3.0-58.fc44.aurora.aarch64" } },
            results: {
              j700: {
                Boot: { state: "works" },
                "Wi-Fi": { state: "works" },
              },
            },
          },
        }),
      }),
      env,
    );

    // Public stats exposes aggregates only (no R2 keys, no event IDs).
    const statsRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/public/stats"),
      env,
    );
    expect(statsRes.status).toBe(200);
    expect(statsRes.headers.get("access-control-allow-origin")).toBe("*");
    const statsText = await statsRes.text();
    expect(statsText).not.toContain("events/gpubench/");
    const stats = JSON.parse(statsText) as {
      ok: boolean;
      totals: { events: number };
      device_qualification: { boards: Array<{ board: string; works: number; latest_kernel: string }> };
      installer: { by_profile: Record<string, number> };
    };
    expect(stats.ok).toBe(true);
    expect(stats.totals.events).toBe(3);
    expect(stats.installer.by_profile["fedora-gnome"]).toBe(1);
    expect(stats.device_qualification.boards[0]).toMatchObject({
      board: "j700",
      works: 2,
      latest_kernel: "7.3.0-58.fc44.aurora.aarch64",
    });

    // Public gpubench feed exposes sanitized device/os/api groups and median highlights.
    const gpuRes = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/public/gpubench"),
      env,
    );
    expect(gpuRes.status).toBe(200);
    expect(gpuRes.headers.get("access-control-allow-origin")).toBe("*");
    const gpuFeed = (await gpuRes.json()) as {
      ok: boolean;
      totals: { submissions: number; ok_rows: number };
      groups: Array<{
        device: string;
        api: string;
        highlights: Array<{ test: string; median: number }>;
      }>;
      recent_runs: Array<{ device: string; mesa_sha: string }>;
    };
    expect(gpuFeed.ok).toBe(true);
    expect(gpuFeed.totals.submissions).toBe(1);
    expect(gpuFeed.totals.ok_rows).toBe(1);
    expect(gpuFeed.groups[0]?.device).toBe("m5-pro");
    expect(gpuFeed.groups[0]?.highlights[0]).toMatchObject({
      test: "submit.empty",
      median: 11.5,
    });
    expect(gpuFeed.recent_runs[0]?.mesa_sha).toBe("abc1234");
  });

  it("keeps incompatible gpubench measurements out of the same median", async () => {
    const { env, bucket } = makeEnv();
    const row = (test: string, primary: string, median: number, unit: string, better = "lower") => ({
      test, primary, status: "ok", metrics: { [primary]: { median, unit, better } },
    });
    const results = [
      row("draw:small", "time", 2, "ms"),
      row("draw:small", "time", 2000, "us"),
      row("draw:small", "time", 7, "ms", "higher"),
      row("draw", "small:time", 9, "ms"),
    ];
    const prefix = "events/gpubench/2026-12-13/";
    for (const [name, os, api, rows] of [
      ["a", "linux|gl", "zink", results],
      ["b", "linux|gl", "zink", [row("draw:small", "time", 4, "ms")]],
      ["c", "linux", "gl|zink", [row("draw:small", "time", 12, "ms")]],
    ] as const) {
      await bucket.put(prefix + name + ".json", JSON.stringify({ data: { device: "m5-pro", os, api, results: rows } }));
    }

    const res = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/public/gpubench"),
      env,
    );
    expect(await res.json()).toMatchObject({
      groups: [
        {
          device: "m5-pro", os: "linux|gl", api: "zink", submissions: 2,
          highlights: [
            { test: "draw:small", metric: "time", unit: "ms", better: "lower", median: 3, samples: 2 },
            { unit: "us", median: 2000, samples: 1 },
            { better: "higher", median: 7, samples: 1 },
            { test: "draw", metric: "small:time", median: 9, samples: 1 },
          ],
        },
        { device: "m5-pro", os: "linux", api: "gl|zink", submissions: 1, highlights: [{ median: 12, samples: 1 }] },
      ],
    });
  });

  it("publishes only known gpubench device labels, and shows developers what was sent", async () => {
    const { env, bucket } = makeEnv();
    const linux = "Apple M2 (G14G B0)";
    // [device, GPU name, published label]
    const uploads: Array<[unknown, unknown, string]> = [
      ["m2-mini", linux, "m2-mini"],
      ["m5-pro", "Apple M5 Pro", "m5-pro"],
      [" J614s ", "Apple M4 Pro", "J614s"],
      ["anna-macbook", linux, linux],
      ["Bert's Mac mini", linux, linux],
      ["<img src=x onerror=alert(1)>", linux, linux],
      ["m5-pro".repeat(2000), linux, linux],
      ["", linux, linux],
      [undefined, linux, linux],
      ["anna-macbook", undefined, "unknown"],
      ["anna-macbook", "anna's GPU", "unknown"],
      [undefined, undefined, "unknown"],
    ];
    for (const [device, name] of uploads) {
      const res = await handleRequest(
        new Request("https://telemetry.aurorasilicon.org/v1/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "gpubench",
            data: { device, os: "linux", api: "vulkan", meta: { device, gpu: { name } }, summary: { ok: 1 } },
          }),
        }),
        env,
      );
      expect(res.status).toBe(201);
    }
    const published = { [linux]: 6, unknown: 3, "m2-mini": 1, "m5-pro": 1, J614s: 1 };
    // Of the three unknown ones, two have no GPU name and one has a name that is not known.
    const groups = [[linux, 6], ["unknown", 2], ["J614s", 1], ["m2-mini", 1], ["m5-pro", 1], ["unknown", 1]];

    const feed = await getSignedIn(env, "/v1/public/gpubench");
    expect(feed.recent_runs.map((run: { device: string }) => run.device).sort())
      .toEqual(uploads.map(([, , label]) => label).sort());
    expect(feed.groups.map((group: any) => [group.device, group.submissions])).toEqual(groups);
    expect(feed.totals).toMatchObject({ submissions: 12, sampled: 12, devices: 6, ok_rows: 12 });

    const stats = await getSignedIn(env, "/v1/public/stats");
    expect(stats.gpubench).toMatchObject({ sampled: 12, by_device: published });
    expect(JSON.stringify(stats)).not.toMatch(/anna|Bert|<img/);

    // Stored events and the signed-in view keep the sender's text.
    const admin = await getSignedIn(env, "/v1/admin/analytics");
    expect(admin.breakdowns.gpubench.by_device).toMatchObject({ "anna-macbook": 3, "Bert's Mac mini": 1 });
    const stored = [...bucket.objects.values()].map(({ body }) => JSON.parse(new TextDecoder().decode(body)));
    expect(stored.map(({ data }) => data.device)).toEqual(uploads.map(([device]) => device));
  });

  it("never mixes the medians of two GPUs without a known label", async () => {
    const { env, bucket } = makeEnv();
    const m1 = "zink Vulkan 1.4(Apple M1 (G13G B1) (AURORA_BOREALIS))";
    const m5 = "zink Vulkan 1.4(Apple M5 Pro (G17S B1) (AURORA_BOREALIS))";
    const rtx = "NVIDIA GeForce RTX 5070";
    const cpu = "llvmpipe (LLVM 21.1.0, 128 bits)";
    // [API, GPU name, median]. Each GPU has two uploads.
    const uploads = [
      ["gl", m1, 100], ["gl", m5, 20], ["vulkan", rtx, 1], ["vulkan", cpu, 1000],
      ["gl", m1, 102], ["gl", m5, 22], ["vulkan", rtx, 3], ["vulkan", cpu, 1002],
    ] as const;
    for (const [i, [api, name, median]] of uploads.entries()) {
      const metrics = { us: { unit: "us", better: "lower", median } };
      await bucket.put(`events/gpubench/2026-12-13/${i}.json`, JSON.stringify({
        type: "gpubench",
        data: {
          device: "anna-macbook", os: "linux", api, meta: { gpu: { name } },
          results: [{ test: "submit.empty", status: "ok", primary: "us", metrics }],
        },
      }));
    }

    const feed = await getSignedIn(env, "/v1/public/gpubench");
    const row = (group: any) =>
      [group.device, group.gpu_name, group.submissions, group.highlights[0].median, group.highlights[0].samples];
    expect(feed.groups.map(row).sort()).toEqual([
      ["unknown", rtx, 2, 2, 2],
      ["unknown", cpu, 2, 1001, 2],
      [m1, m1, 2, 101, 2],
      [m5, m5, 2, 21, 2],
    ]);
    expect(feed.totals.devices).toBe(4);
    const stats = await getSignedIn(env, "/v1/public/stats");
    expect(stats.gpubench.by_device).toEqual({ unknown: 4, [m1]: 2, [m5]: 2 });
  });

  it("publishes only known board labels of device reports", async () => {
    const { env, bucket } = makeEnv();
    const reports = [
      ["anna-macbook", undefined],
      ["j714s", undefined],
      ["j714s", undefined],
      [undefined, "J614s"],
      ["anna-macbook", "j704"],
      ["<b>Bert</b>", undefined],
    ];
    for (const [i, [device, board]] of reports.entries()) {
      const key = `events/device-qualification/2026-12-13/${i}.json`;
      const results = { [String(device ?? board)]: { Boot: { state: "works" }, "Wi-Fi": { state: "partial" } } };
      await bucket.put(key, JSON.stringify({ type: "device-qualification", data: { device, board, results } }));
    }

    const stats = await getSignedIn(env, "/v1/public/stats");
    expect(stats.device_qualification).toMatchObject({
      sampled: 6,
      by_board: { j714s: 2, unknown: 2, J614s: 1, j704: 1 },
      feature_states: { works: 6, partial: 6 },
    });
    const boards = stats.device_qualification.boards;
    expect(boards).toHaveLength(4);
    expect(Object.fromEntries(boards.map((row: any) => [row.board, row.reports])))
      .toEqual({ j714s: 2, unknown: 2, J614s: 1, j704: 1 });
    // The features are found under the name that was sent.
    for (const row of boards) expect(row).toMatchObject({ works: 1, partial: 1, broken: 0 });
    expect(JSON.stringify(stats)).not.toMatch(/anna|Bert/);

    const admin = await getSignedIn(env, "/v1/admin/analytics");
    expect(admin.breakdowns.device_qualification.by_board).toMatchObject({ "anna-macbook": 2, "<b>Bert</b>": 1 });
  });

  it("selects the newest gpubench uploads across R2 pages before fetching bodies", async () => {
    const { env, bucket } = makeEnv();
    const prefix = "events/gpubench/2026-12-13/";
    for (let i = 0; i < 1001; i += 1) {
      const key = prefix + String(i).padStart(4, "0") + ".json";
      await bucket.put(key, JSON.stringify({ data: { kernel: String(i) } }));
      bucket.objects.get(key)!.uploaded = new Date(i === 1 ? 2000 : i);
    }
    await bucket.put("events/installer/2026-12-13/other.json", "{}");
    const get = vi.spyOn(bucket, "get");
    const res = await handleRequest(
      new Request(
        "https://telemetry.aurorasilicon.org/v1/public/gpubench?limit=2",
      ),
      env,
    );
    expect(await res.json()).toMatchObject({
      totals: { submissions: 1001, sampled: 2 },
      recent_runs: [{ kernel: "1" }, { kernel: "1000" }],
      list_truncated: false,
    });
    expect(get.mock.calls).toEqual([
      [prefix + "0001.json"],
      [prefix + "1000.json"],
    ]);
  });

  it("bounds public gpubench listings and flags partial totals on short R2 pages", async () => {
    const { env, bucket } = makeEnv();
    const list = bucket.list.bind(bucket);
    const calls = vi
      .spyOn(bucket, "list")
      .mockImplementation((options) => list({ ...options, limit: 1 }));
    for (let i = 0; i < 6; i += 1) {
      const key = `events/gpubench/2026-12-13/${i}.json`;
      await bucket.put(key, JSON.stringify({ data: { kernel: String(i) } }));
      bucket.objects.get(key)!.uploaded = new Date(0);
    }
    const res = await handleRequest(
      new Request(
        "https://telemetry.aurorasilicon.org/v1/public/gpubench?limit=1",
      ),
      env,
    );
    expect(await res.json()).toMatchObject({
      totals: { submissions: 5, sampled: 1 },
      recent_runs: [{ kernel: "4" }],
      list_truncated: true,
    });
    expect(calls).toHaveBeenCalledTimes(5);
  });

  it("keeps filtered analytics complete when the fifth page is the last", async () => {
    const { env, bucket } = makeEnv();
    const list = bucket.list.bind(bucket);
    vi.spyOn(bucket, "list").mockImplementation((options) =>
      list({ ...options, limit: 1 }),
    );
    for (let i = 0; i < 5; i += 1) {
      await bucket.put(`events/installer/2026-12-13/${i}.json`, "{}");
    }
    await bucket.put("events/gpubench/2026-12-13/other.json", "{}");
    const res = await handleRequest(
      new Request(
        "https://telemetry.aurorasilicon.org/v1/admin/analytics?type=installer&sample=0",
        {
          headers: { Authorization: `Bearer ${env.EXPORT_TOKEN}` },
        },
      ),
      env,
    );
    expect(await res.json()).toMatchObject({
      totals: { events: 5, types: 1 },
      recent: [],
      list_truncated: false,
    });
  });
});

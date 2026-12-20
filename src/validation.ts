import { HttpError, type IngestRequest } from "./types.js";

export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024; // 1 MiB uncompressed
export const MAX_JSON_DEPTH = 32;
export const MAX_JSON_VALUES = 50_000;
export const MAX_SCHEMA_VERSION = 1000;

export const TYPE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const SOURCE_RE = /^[A-Za-z0-9._:/@-]{1,64}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const EXPORT_KEY_RE =
  /^events\/[a-z0-9][a-z0-9._-]{0,63}\/\d{4}-\d{2}-\d{2}\/[A-Za-z0-9._-]{1,128}\.json$/;

const ALLOWED_ENVELOPE_KEYS = new Set([
  "type",
  "data",
  "schema_version",
  "source",
]);

export function resolveMaxBodyBytes(configured: string | undefined): number {
  if (!configured) {
    return DEFAULT_MAX_BODY_BYTES;
  }
  const parsed = Number.parseInt(configured, 10);
  if (!Number.isFinite(parsed) || parsed < 1024 || parsed > 10 * 1024 * 1024) {
    return DEFAULT_MAX_BODY_BYTES;
  }
  return parsed;
}

export function assertJsonContentType(contentType: string | null): void {
  if (!contentType) {
    throw new HttpError(
      415,
      "unsupported_media_type",
      "Content-Type must be application/json",
    );
  }
  const mediaType = contentType.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new HttpError(
      415,
      "unsupported_media_type",
      "Content-Type must be application/json",
    );
  }
}

async function readStreamBounded(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  onTooLargeMessage: string,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new HttpError(413, "payload_too_large", onTooLargeMessage);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readBoundedBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new HttpError(400, "invalid_content_length", "Invalid Content-Length header");
    }
    const contentLength = Number.parseInt(trimmed, 10);
    if (contentLength > maxBytes) {
      throw new HttpError(
        413,
        "payload_too_large",
        `Request body exceeds limit of ${maxBytes} bytes`,
      );
    }
  }

  const rawEncoding = request.headers.get("content-encoding")?.trim().toLowerCase();
  if (rawEncoding && rawEncoding !== "identity" && rawEncoding !== "gzip") {
    throw new HttpError(
      415,
      "unsupported_encoding",
      "Supported Content-Encoding values are identity and gzip",
    );
  }

  if (!request.body) {
    throw new HttpError(400, "empty_body", "Request body must not be empty");
  }

  const rawBytes = await readStreamBounded(
    request.body,
    maxBytes,
    `Request body exceeds limit of ${maxBytes} bytes`,
  );

  if (rawBytes.byteLength === 0) {
    throw new HttpError(400, "empty_body", "Request body must not be empty");
  }

  if (rawEncoding !== "gzip") {
    return rawBytes;
  }

  let decompressed: Uint8Array;
  try {
    const compressedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(rawBytes);
        controller.close();
      },
    });
    const gunzipStream = compressedStream.pipeThrough(
      new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>,
    );
    decompressed = await readStreamBounded(
      gunzipStream,
      maxBytes,
      `Decompressed request body exceeds limit of ${maxBytes} bytes`,
    );
  } catch (err) {
    if (err instanceof HttpError) {
      throw err;
    }
    throw new HttpError(400, "invalid_encoding", "Invalid gzip payload");
  }

  if (decompressed.byteLength === 0) {
    throw new HttpError(400, "empty_body", "Request body must not be empty");
  }

  return decompressed;
}

export function parseUtf8Json(bytes: Uint8Array): unknown {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new HttpError(400, "invalid_utf8", "Request body must be valid UTF-8");
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be valid JSON");
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateJsonStructure(
  root: unknown,
  maxDepth = MAX_JSON_DEPTH,
  maxValues = MAX_JSON_VALUES,
): void {
  const stack: Array<{ value: unknown; depth: number }> = [
    { value: root, depth: 0 },
  ];
  let visited = 0;

  while (stack.length > 0) {
    const current = stack.pop()!;
    visited += 1;
    if (visited > maxValues) {
      throw new HttpError(
        400,
        "max_values_exceeded",
        `JSON payload exceeds maximum of ${maxValues} values`,
      );
    }
    if (current.depth > maxDepth) {
      throw new HttpError(
        400,
        "max_depth_exceeded",
        `JSON nesting exceeds maximum depth of ${maxDepth}`,
      );
    }

    const val = current.value;
    if (Array.isArray(val)) {
      const nextDepth = current.depth + 1;
      for (let i = 0; i < val.length; i += 1) {
        stack.push({ value: val[i], depth: nextDepth });
      }
    } else if (isPlainObject(val)) {
      const nextDepth = current.depth + 1;
      for (const entryValue of Object.values(val)) {
        stack.push({ value: entryValue, depth: nextDepth });
      }
    }
  }
}

export function validateIngestPayload(raw: unknown): IngestRequest {
  if (!isPlainObject(raw)) {
    throw new HttpError(
      400,
      "invalid_payload",
      "JSON root must be an object",
    );
  }

  const unknownKeys = Object.keys(raw).filter(
    (key) => !ALLOWED_ENVELOPE_KEYS.has(key),
  );
  if (unknownKeys.length > 0) {
    throw new HttpError(
      400,
      "unknown_fields",
      `Unknown top-level field(s): ${unknownKeys.slice(0, 5).join(", ")}; put custom fields inside "data"`,
    );
  }

  const eventType = raw["type"];
  if (typeof eventType !== "string" || !TYPE_RE.test(eventType)) {
    throw new HttpError(
      400,
      "invalid_type",
      'Field "type" must match ^[a-z0-9][a-z0-9._-]{0,63}$',
    );
  }

  const data = raw["data"];
  if (!isPlainObject(data)) {
    throw new HttpError(
      400,
      "invalid_data",
      'Field "data" must be a JSON object',
    );
  }

  const schemaVersion = raw["schema_version"];
  if (schemaVersion !== undefined) {
    if (
      typeof schemaVersion !== "number" ||
      !Number.isInteger(schemaVersion) ||
      schemaVersion < 1 ||
      schemaVersion > MAX_SCHEMA_VERSION
    ) {
      throw new HttpError(
        400,
        "invalid_schema_version",
        `Field "schema_version" must be an integer between 1 and ${MAX_SCHEMA_VERSION}`,
      );
    }
  }

  const source = raw["source"];
  if (source !== undefined) {
    if (typeof source !== "string" || !SOURCE_RE.test(source)) {
      throw new HttpError(
        400,
        "invalid_source",
        'Field "source" must match ^[A-Za-z0-9._:/@-]{1,64}$',
      );
    }
  }

  validateJsonStructure(raw);

  const normalized: IngestRequest = {
    type: eventType,
    data,
  };
  if (schemaVersion !== undefined) {
    normalized.schema_version = schemaVersion;
  }
  if (source !== undefined) {
    normalized.source = source;
  }
  return normalized;
}

export function validateExportPrefix(
  typeParam: string | null,
  dateParam: string | null,
): string {
  if (dateParam && !typeParam) {
    throw new HttpError(
      400,
      "invalid_query",
      'Query parameter "date" requires "type"',
    );
  }

  if (!typeParam) {
    return "events/";
  }

  if (!TYPE_RE.test(typeParam)) {
    throw new HttpError(
      400,
      "invalid_type",
      'Query parameter "type" must match ^[a-z0-9][a-z0-9._-]{0,63}$',
    );
  }

  if (!dateParam) {
    return `events/${typeParam}/`;
  }

  if (!DATE_RE.test(dateParam)) {
    throw new HttpError(
      400,
      "invalid_date",
      'Query parameter "date" must be a valid YYYY-MM-DD UTC date',
    );
  }
  const parsedDate = new Date(`${dateParam}T00:00:00Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== dateParam
  ) {
    throw new HttpError(
      400,
      "invalid_date",
      'Query parameter "date" must be a valid YYYY-MM-DD UTC date',
    );
  }

  return `events/${typeParam}/${dateParam}/`;
}

export function validateExportKey(key: string | null): string {
  // Event types can contain consecutive dots. Keep the extra restriction on filenames.
  if (!key || !EXPORT_KEY_RE.test(key) || key.slice(key.lastIndexOf("/") + 1).includes("..")) {
    throw new HttpError(
      400,
      "invalid_key",
      'Query parameter "key" must be a valid event object key under events/',
    );
  }
  return key;
}

export function parseLimit(
  raw: string | null,
  defaultValue: number,
  maxValue: number,
): number {
  if (raw === null || raw === "") {
    return defaultValue;
  }
  if (!/^\d+$/.test(raw)) {
    throw new HttpError(
      400,
      "invalid_limit",
      `Query parameter "limit" must be an integer between 1 and ${maxValue}`,
    );
  }
  const value = Number.parseInt(raw, 10);
  if (value < 1 || value > maxValue) {
    throw new HttpError(
      400,
      "invalid_limit",
      `Query parameter "limit" must be an integer between 1 and ${maxValue}`,
    );
  }
  return value;
}

import { publicLabel } from "./labels.js";
import type { Env, StoredEvent } from "./types.js";
import { parseLimit, validateExportPrefix } from "./validation.js";

const LIST_PAGE_LIMIT = 1000;
const MAX_LIST_PAGES = 5;
const FETCH_BATCH_SIZE = 10;

interface ParsedKey {
  key: string;
  type: string;
  date: string;
  id: string;
  size: number;
  uploaded: Date;
}

export interface AnalyticsResponse {
  ok: true;
  generated_at: string;
  filter: {
    type: string | null;
    days: number;
    sample: number;
  };
  list_truncated: boolean;
  totals: {
    events: number;
    bytes: number;
    types: number;
    last_24h: number;
    last_7d: number;
    latest_at: string | null;
  };
  by_type: Array<{
    type: string;
    count: number;
    bytes: number;
    latest_at: string;
  }>;
  daily: Array<{
    date: string;
    total: number;
    by_type: Record<string, number>;
  }>;
  breakdowns: {
    sampled_events: number;
    sources: Record<string, number>;
    installer: {
      sampled: number;
      by_profile: Record<string, number>;
      by_stage: Record<string, number>;
    };
    gpubench: {
      sampled: number;
      by_device: Record<string, number>;
      by_os: Record<string, number>;
      by_api: Record<string, number>;
      results: {
        ok: number;
        skip: number;
        fail: number;
      };
    };
    device_qualification: {
      sampled: number;
      by_board: Record<string, number>;
      feature_states: Record<string, number>;
    };
  };
  recent: Array<{
    key: string;
    id: string;
    type: string;
    received_at: string;
    source: string | null;
    schema_version: number | null;
    size: number;
    summary: string;
  }>;
}

function parseEventKey(obj: {
  key: string;
  size: number;
  uploaded: Date;
}): ParsedKey | null {
  const parts = obj.key.split("/");
  if (parts.length !== 4 || parts[0] !== "events") {
    return null;
  }
  const type = parts[1];
  const date = parts[2];
  const filename = parts[3];
  if (!type || !date || !filename || !filename.endsWith(".json")) {
    return null;
  }
  return {
    key: obj.key,
    type,
    date,
    id: filename.slice(0, -5),
    size: obj.size,
    uploaded: obj.uploaded,
  };
}

function increment(map: Record<string, number>, rawKey: unknown, fallback = "unknown"): void {
  const key =
    typeof rawKey === "string" && rawKey.trim().length > 0
      ? rawKey.trim().slice(0, 80)
      : fallback;
  map[key] = (map[key] ?? 0) + 1;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function summarizeEvent(event: StoredEvent): string {
  const data = asRecord(event.data) ?? {};

  if (event.type === "installer") {
    const profile = typeof data["profile"] === "string" ? data["profile"] : "?";
    const stage = typeof data["stage"] === "string" ? data["stage"] : "?";
    return `profile=${profile} stage=${stage}`;
  }

  if (event.type === "gpubench") {
    const meta = asRecord(data["meta"]);
    const driver = asRecord(meta?.["driver"]);
    const device =
      (typeof data["device"] === "string" && data["device"]) ||
      (typeof meta?.["device"] === "string" && meta["device"]) ||
      "unknown";
    const os =
      (typeof data["os"] === "string" && data["os"]) ||
      (typeof meta?.["os"] === "string" && meta["os"]) ||
      "?";
    const api =
      (typeof data["api"] === "string" && data["api"]) ||
      (typeof driver?.["api"] === "string" && driver["api"]) ||
      "?";
    const summary = asRecord(data["summary"]);
    const results = Array.isArray(data["results"]) ? data["results"] : null;
    if (summary && typeof summary["ok"] === "number") {
      return `${device} · ${os}/${api} · ok=${summary["ok"]} skip=${Number(summary["skip"] ?? 0)} fail=${Number(summary["fail"] ?? 0)}`;
    }
    if (results) {
      return `${device} · ${os}/${api} · ${results.length} rows`;
    }
    return `${device} · ${os}/${api}`;
  }

  if (event.type === "device-qualification") {
    const board =
      (typeof data["device"] === "string" && data["device"]) ||
      (typeof data["board"] === "string" && data["board"]) ||
      "unknown";
    const results = asRecord(data["results"]);
    const boardRows = asRecord(results?.[board]) ?? results;
    const count = boardRows ? Object.keys(boardRows).length : 0;
    return `board=${board} · ${count} feature(s)`;
  }

  const keys = Object.keys(data).slice(0, 4);
  return keys.length > 0 ? `keys: ${keys.join(", ")}` : "empty data";
}

function buildDateWindow(now: Date, days: number): string[] {
  const result: string[] = [];
  const utcMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = new Date(utcMidnight - i * 86_400_000);
    result.push(dt.toISOString().slice(0, 10));
  }
  return result;
}

export async function* listEventPages(bucket: R2Bucket, prefix: string) {
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const listing = await bucket.list({
      prefix,
      limit: LIST_PAGE_LIMIT,
      cursor,
    });
    yield listing;
    if (!listing.truncated || !listing.cursor) break;
    cursor = listing.cursor;
  }
}

/** `forPublic` gives known labels only. Developers see the device as it was sent. */
export async function computeAnalytics(
  url: URL,
  env: Env,
  now: Date,
  forPublic: boolean,
): Promise<AnalyticsResponse> {
  const typeFilter = url.searchParams.get("type");
  const prefix = validateExportPrefix(typeFilter, null);
  const days = parseLimit(url.searchParams.get("days"), 30, 365);
  const sampleRaw = url.searchParams.get("sample");
  const sample =
    sampleRaw === "0" ? 0 : parseLimit(sampleRaw, 35, 40);

  const items: ParsedKey[] = [];
  let listTruncated = false;
  for await (const listing of listEventPages(env.TELEMETRY_BUCKET, prefix)) {
    listTruncated = listing.truncated;
    for (const obj of listing.objects) {
      const parsed = parseEventKey(obj);
      if (parsed) {
        items.push(parsed);
      }
    }
  }

  const nowMs = now.getTime();
  const cutoff24h = nowMs - 86_400_000;
  const cutoff7d = nowMs - 7 * 86_400_000;

  let totalBytes = 0;
  let last24h = 0;
  let last7d = 0;
  let latestMs = -1;

  const typeStats = new Map<
    string,
    { count: number; bytes: number; latestMs: number }
  >();
  const dateWindow = buildDateWindow(now, days);
  const dailyMap = new Map<
    string,
    { date: string; total: number; by_type: Record<string, number> }
  >();
  for (const date of dateWindow) {
    dailyMap.set(date, { date, total: 0, by_type: {} });
  }

  for (const item of items) {
    totalBytes += item.size;
    const uploadedMs = item.uploaded.getTime();
    if (uploadedMs >= cutoff24h) last24h += 1;
    if (uploadedMs >= cutoff7d) last7d += 1;
    if (uploadedMs > latestMs) latestMs = uploadedMs;

    const existing = typeStats.get(item.type);
    if (existing) {
      existing.count += 1;
      existing.bytes += item.size;
      if (uploadedMs > existing.latestMs) existing.latestMs = uploadedMs;
    } else {
      typeStats.set(item.type, {
        count: 1,
        bytes: item.size,
        latestMs: uploadedMs,
      });
    }

    const bucket = dailyMap.get(item.date);
    if (bucket) {
      bucket.total += 1;
      bucket.by_type[item.type] = (bucket.by_type[item.type] ?? 0) + 1;
    }
  }

  const sortedRecent = [...items]
    .sort((a, b) => {
      const diff = b.uploaded.getTime() - a.uploaded.getTime();
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    })
    .slice(0, sample);

  const sources: Record<string, number> = {};
  const installer = {
    sampled: 0,
    by_profile: {} as Record<string, number>,
    by_stage: {} as Record<string, number>,
  };
  const gpubench = {
    sampled: 0,
    by_device: {} as Record<string, number>,
    by_os: {} as Record<string, number>,
    by_api: {} as Record<string, number>,
    results: { ok: 0, skip: 0, fail: 0 },
  };
  const deviceQualification = {
    sampled: 0,
    by_board: {} as Record<string, number>,
    feature_states: {} as Record<string, number>,
  };
  const recent: AnalyticsResponse["recent"] = [];

  for (let i = 0; i < sortedRecent.length; i += FETCH_BATCH_SIZE) {
    const batch = sortedRecent.slice(i, i + FETCH_BATCH_SIZE);
    const objects = await Promise.all(
      batch.map((item) => env.TELEMETRY_BUCKET.get(item.key)),
    );

    for (let j = 0; j < batch.length; j += 1) {
      const metaItem = batch[j]!;
      const obj = objects[j];
      if (!obj) continue;

      let parsed: StoredEvent | null = null;
      try {
        parsed = (await obj.json()) as StoredEvent;
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== "object") continue;

      increment(sources, parsed.source, "(unspecified)");

      const data = asRecord(parsed.data) ?? {};
      if (parsed.type === "installer") {
        installer.sampled += 1;
        increment(installer.by_profile, data["profile"]);
        increment(installer.by_stage, data["stage"]);
      } else if (parsed.type === "gpubench") {
        gpubench.sampled += 1;
        const meta = asRecord(data["meta"]);
        const driver = asRecord(meta?.["driver"]);
        const gpu = asRecord(meta?.["gpu"]);
        increment(
          gpubench.by_device,
          forPublic
            ? publicLabel(data["device"], meta?.["device"], gpu?.["name"], driver?.["device_name"])
            : data["device"] ?? meta?.["device"],
        );
        increment(gpubench.by_os, data["os"] ?? meta?.["os"]);
        increment(gpubench.by_api, data["api"] ?? driver?.["api"]);

        const summary = asRecord(data["summary"]);
        if (summary && typeof summary["ok"] === "number") {
          gpubench.results.ok += Number(summary["ok"] ?? 0);
          gpubench.results.skip += Number(summary["skip"] ?? 0);
          gpubench.results.fail += Number(summary["fail"] ?? 0);
        } else if (Array.isArray(data["results"])) {
          for (const row of data["results"]) {
            const rec = asRecord(row);
            const status = rec?.["status"];
            if (status === "ok") gpubench.results.ok += 1;
            else if (status === "skip") gpubench.results.skip += 1;
            else if (typeof status === "string") gpubench.results.fail += 1;
          }
        }
      } else if (parsed.type === "device-qualification") {
        deviceQualification.sampled += 1;
        const board =
          (typeof data["device"] === "string" && data["device"]) ||
          (typeof data["board"] === "string" && data["board"]) ||
          "unknown";
        increment(
          deviceQualification.by_board,
          forPublic ? publicLabel(data["device"], data["board"]) : board,
        );
        const results = asRecord(data["results"]);
        const boardRows = asRecord(results?.[board]) ?? results;
        if (boardRows) {
          for (const val of Object.values(boardRows)) {
            const row = asRecord(val);
            if (row && typeof row["state"] === "string") {
              increment(deviceQualification.feature_states, row["state"]);
            } else if (typeof val === "string") {
              increment(deviceQualification.feature_states, val);
            }
          }
        }
      }

      recent.push({
        key: metaItem.key,
        id: parsed.id ?? metaItem.id,
        type: parsed.type ?? metaItem.type,
        received_at: parsed.received_at ?? metaItem.uploaded.toISOString(),
        source: typeof parsed.source === "string" ? parsed.source : null,
        schema_version:
          typeof parsed.schema_version === "number"
            ? parsed.schema_version
            : null,
        size: metaItem.size,
        summary: summarizeEvent(parsed),
      });
    }
  }

  const byType = [...typeStats.entries()]
    .map(([type, stat]) => ({
      type,
      count: stat.count,
      bytes: stat.bytes,
      latest_at: new Date(stat.latestMs).toISOString(),
    }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));

  return {
    ok: true,
    generated_at: now.toISOString(),
    filter: {
      type: typeFilter || null,
      days,
      sample,
    },
    list_truncated: listTruncated,
    totals: {
      events: items.length,
      bytes: totalBytes,
      types: byType.length,
      last_24h: last24h,
      last_7d: last7d,
      latest_at: latestMs >= 0 ? new Date(latestMs).toISOString() : null,
    },
    by_type: byType,
    daily: [...dailyMap.values()],
    breakdowns: {
      sampled_events: recent.length,
      sources,
      installer,
      gpubench,
      device_qualification: deviceQualification,
    },
    recent,
  };
}

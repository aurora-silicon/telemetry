import { computeAnalytics, listEventPages } from "./analytics.js";
import { publicLabel } from "./labels.js";
import type { Env, StoredEvent } from "./types.js";
import { parseLimit } from "./validation.js";

const GPUBENCH_SAMPLE_MAX = 40;
const FETCH_BATCH_SIZE = 10;

export interface PublicBoardSummary {
  board: string;
  reports: number;
  works: number;
  partial: number;
  broken: number;
  latest_kernel: string | null;
}

export interface PublicStatsResponse {
  ok: true;
  generated_at: string;
  totals: {
    events: number;
    types: number;
    last_24h: number;
    last_7d: number;
    latest_at: string | null;
  };
  by_type: Array<{
    type: string;
    count: number;
    latest_at: string;
  }>;
  daily: Array<{
    date: string;
    total: number;
    by_type: Record<string, number>;
  }>;
  installer: {
    sampled: number;
    by_profile: Record<string, number>;
    by_stage: Record<string, number>;
  };
  device_qualification: {
    sampled: number;
    by_board: Record<string, number>;
    feature_states: Record<string, number>;
    boards: PublicBoardSummary[];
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
}

export interface PublicGpubenchMetric {
  test: string;
  metric: string;
  unit: string;
  better: string;
  median: number;
  samples: number;
}

export interface PublicGpubenchGroup {
  device: string;
  os: string;
  api: string;
  gpu_name: string | null;
  submissions: number;
  latest_at: string;
  ok: number;
  skip: number;
  fail: number;
  kernel: string | null;
  mesa_sha: string | null;
  highlights: PublicGpubenchMetric[];
}

export interface PublicGpubenchRun {
  submitted_at: string;
  device: string;
  os: string;
  api: string;
  gpu_name: string | null;
  kernel: string | null;
  mesa_sha: string | null;
  suite_sha: string | null;
  ok: number;
  skip: number;
  fail: number;
}

export interface PublicGpubenchResponse {
  ok: true;
  generated_at: string;
  list_truncated: boolean;
  totals: {
    submissions: number;
    sampled: number;
    devices: number;
    ok_rows: number;
    skip_rows: number;
    fail_rows: number;
  };
  groups: PublicGpubenchGroup[];
  recent_runs: PublicGpubenchRun[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function shortStr(value: unknown, maxLen = 80): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function medianOf(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export async function computePublicStats(
  url: URL,
  env: Env,
  now = new Date(),
): Promise<PublicStatsResponse> {
  const days = parseLimit(url.searchParams.get("days"), 30, 90);
  const synthUrl = new URL(url.toString());
  synthUrl.searchParams.delete("type");
  synthUrl.searchParams.set("days", String(days));
  synthUrl.searchParams.set("sample", "35");

  const analytics = await computeAnalytics(synthUrl, env, now, true);

  // Hydrate per-board qualification breakdown from sampled device-qualification recent keys
  const boardMap = new Map<string, PublicBoardSummary>();
  const qualKeys = analytics.recent
    .filter((r) => r.type === "device-qualification")
    .slice(0, 15);

  for (let i = 0; i < qualKeys.length; i += FETCH_BATCH_SIZE) {
    const batch = qualKeys.slice(i, i + FETCH_BATCH_SIZE);
    const objects = await Promise.all(
      batch.map((item) => env.TELEMETRY_BUCKET.get(item.key)),
    );
    for (const obj of objects) {
      if (!obj) continue;
      let parsed: StoredEvent | null = null;
      try {
        parsed = (await obj.json()) as StoredEvent;
      } catch {
        continue;
      }
      const data = asRecord(parsed?.data);
      if (!data) continue;
      const board =
        shortStr(data["device"], 40) ??
        shortStr(data["board"], 40) ??
        "unknown";
      const software = asRecord(data["software"]);
      const kernelObj = asRecord(software?.["kernel"]);
      const provenance = asRecord(data["provenance"]);
      const kernel =
        shortStr(kernelObj?.["release"], 64) ??
        shortStr(provenance?.["kernel"], 64);

      let works = 0;
      let partial = 0;
      let broken = 0;
      const results = asRecord(data["results"]);
      const boardRows = asRecord(results?.[board]) ?? results;
      if (boardRows) {
        for (const val of Object.values(boardRows)) {
          const row = asRecord(val);
          const st = row ? shortStr(row["state"], 20) : shortStr(val, 20);
          if (st === "works" || st === "pass") works += 1;
          else if (st === "partial") partial += 1;
          else if (st === "broken" || st === "none" || st === "fail") broken += 1;
        }
      }

      const label = publicLabel(data["device"], data["board"]);
      const cur = boardMap.get(label);
      if (cur) {
        cur.reports += 1;
        // Keep latest (objects are iterated newest-first) for works/partial/broken/kernel
      } else {
        boardMap.set(label, {
          board: label,
          reports: 1,
          works,
          partial,
          broken,
          latest_kernel: kernel,
        });
      }
    }
  }

  return {
    ok: true,
    generated_at: analytics.generated_at,
    totals: {
      events: analytics.totals.events,
      types: analytics.totals.types,
      last_24h: analytics.totals.last_24h,
      last_7d: analytics.totals.last_7d,
      latest_at: analytics.totals.latest_at,
    },
    by_type: analytics.by_type.map((t) => ({
      type: t.type,
      count: t.count,
      latest_at: t.latest_at,
    })),
    daily: analytics.daily,
    installer: analytics.breakdowns.installer,
    device_qualification: {
      ...analytics.breakdowns.device_qualification,
      boards: [...boardMap.values()].sort(
        (a, b) => b.reports - a.reports || a.board.localeCompare(b.board),
      ),
    },
    gpubench: analytics.breakdowns.gpubench,
  };
}

export async function computePublicGpubench(
  url: URL,
  env: Env,
  now = new Date(),
): Promise<PublicGpubenchResponse> {
  const sample = parseLimit(url.searchParams.get("limit"), 35, GPUBENCH_SAMPLE_MAX);
  let submissions = 0;
  let listTruncated = false;
  let selected: R2Object[] = [];
  for await (const listing of listEventPages(
    env.TELEMETRY_BUCKET,
    "events/gpubench/",
  )) {
    submissions += listing.objects.length;
    listTruncated = listing.truncated;
    // R2 lists by key. Keep only the newest candidates between pages.
    selected = selected
      .concat(listing.objects)
      .sort((a, b) => {
        const diff = b.uploaded.getTime() - a.uploaded.getTime();
        return diff !== 0 ? diff : b.key.localeCompare(a.key);
      })
      .slice(0, sample);
  }

  interface GroupAcc {
    device: string;
    os: string;
    api: string;
    gpu_name: string | null;
    submissions: number;
    latest_at: string;
    ok: number;
    skip: number;
    fail: number;
    kernel: string | null;
    mesa_sha: string | null;
    metrics: Map<
      string,
      { test: string; metric: string; unit: string; better: string; values: number[] }
    >;
  }

  const groups = new Map<string, GroupAcc>();
  const recentRuns: PublicGpubenchRun[] = [];
  const devices = new Set<string>();
  let totalOk = 0;
  let totalSkip = 0;
  let totalFail = 0;

  for (let i = 0; i < selected.length; i += FETCH_BATCH_SIZE) {
    const batch = selected.slice(i, i + FETCH_BATCH_SIZE);
    const objects = await Promise.all(
      batch.map((obj) => env.TELEMETRY_BUCKET.get(obj.key)),
    );

    for (let j = 0; j < batch.length; j += 1) {
      const obj = objects[j];
      const metaObj = batch[j]!;
      if (!obj) continue;

      let parsed: StoredEvent | null = null;
      try {
        parsed = (await obj.json()) as StoredEvent;
      } catch {
        continue;
      }
      const data = asRecord(parsed?.data);
      if (!data) continue;

      const meta = asRecord(data["meta"]);
      const driver = asRecord(meta?.["driver"]);
      const gpu = asRecord(meta?.["gpu"]);

      const device = publicLabel(
        data["device"], meta?.["device"], gpu?.["name"], driver?.["device_name"]);
      const os =
        shortStr(data["os"], 24) ?? shortStr(meta?.["os"], 24) ?? "unknown";
      const api =
        shortStr(data["api"], 24) ?? shortStr(driver?.["api"], 24) ?? "unknown";
      const gpuName =
        shortStr(gpu?.["name"], 64) ?? shortStr(driver?.["device_name"], 64);
      const kernel = shortStr(meta?.["kernel"] ?? data["kernel"], 64);
      const mesaSha = shortStr(meta?.["mesa_sha"] ?? data["mesa"], 32);
      const suiteSha = shortStr(meta?.["suite_sha"], 32);
      const submittedAt =
        shortStr(parsed?.received_at, 40) ?? metaObj.uploaded.toISOString();

      let ok = 0;
      let skip = 0;
      let fail = 0;
      const summary = asRecord(data["summary"]);
      const results = Array.isArray(data["results"]) ? data["results"] : [];
      if (summary && typeof summary["ok"] === "number") {
        ok = Number(summary["ok"] ?? 0);
        skip = Number(summary["skip"] ?? 0);
        fail = Number(summary["fail"] ?? 0);
      } else {
        for (const row of results) {
          const rec = asRecord(row);
          const st = rec?.["status"];
          if (st === "ok") ok += 1;
          else if (st === "skip") skip += 1;
          else if (typeof st === "string") fail += 1;
        }
      }

      // Without a label only the GPU tells devices apart. Never mix two GPUs.
      const deviceKey = JSON.stringify([device, device === "unknown" ? gpuName : null]);
      devices.add(deviceKey);
      totalOk += ok;
      totalSkip += skip;
      totalFail += fail;

      recentRuns.push({
        submitted_at: submittedAt,
        device,
        os,
        api,
        gpu_name: gpuName,
        kernel,
        mesa_sha: mesaSha,
        suite_sha: suiteSha,
        ok,
        skip,
        fail,
      });

      const groupKey = JSON.stringify([deviceKey, os, api]);
      let acc = groups.get(groupKey);
      if (!acc) {
        acc = {
          device,
          os,
          api,
          gpu_name: gpuName,
          submissions: 0,
          latest_at: submittedAt,
          ok: 0,
          skip: 0,
          fail: 0,
          kernel,
          mesa_sha: mesaSha,
          metrics: new Map(),
        };
        groups.set(groupKey, acc);
      }
      acc.submissions += 1;
      acc.ok += ok;
      acc.skip += skip;
      acc.fail += fail;
      if (!acc.gpu_name && gpuName) acc.gpu_name = gpuName;

      // Collect primary metrics from ok rows for compact highlights
      for (const row of results) {
        const rec = asRecord(row);
        if (!rec || rec["status"] !== "ok") continue;
        const testName = shortStr(rec["test"], 64);
        if (!testName) continue;
        const metricsObj = asRecord(rec["metrics"]);
        if (!metricsObj) continue;
        const primaryName =
          shortStr(rec["primary"], 40) ?? Object.keys(metricsObj)[0] ?? null;
        if (!primaryName) continue;
        const mObj = asRecord(metricsObj[primaryName]);
        const med = mObj?.["median"];
        if (typeof med !== "number" || !Number.isFinite(med)) continue;
        const unit = shortStr(mObj?.["unit"], 24) ?? "";
        const better = shortStr(mObj?.["better"], 12) ?? "lower";
        const mKey = JSON.stringify([testName, primaryName, unit, better]);
        let entry = acc.metrics.get(mKey);
        if (!entry) {
          if (acc.metrics.size >= 16) continue;
          entry = { test: testName, metric: primaryName, unit, better, values: [] };
          acc.metrics.set(mKey, entry);
        }
        entry.values.push(med);
      }
    }
  }

  const groupList: PublicGpubenchGroup[] = [...groups.values()]
    .map((acc) => ({
      device: acc.device,
      os: acc.os,
      api: acc.api,
      gpu_name: acc.gpu_name,
      submissions: acc.submissions,
      latest_at: acc.latest_at,
      ok: acc.ok,
      skip: acc.skip,
      fail: acc.fail,
      kernel: acc.kernel,
      mesa_sha: acc.mesa_sha,
      highlights: [...acc.metrics.values()]
        .slice(0, 8)
        .map((m) => ({
          test: m.test,
          metric: m.metric,
          unit: m.unit,
          better: m.better,
          median: Number(medianOf(m.values).toFixed(4)),
          samples: m.values.length,
        })),
    }))
    .sort((a, b) => b.submissions - a.submissions || a.device.localeCompare(b.device));

  return {
    ok: true,
    generated_at: now.toISOString(),
    list_truncated: listTruncated,
    totals: {
      submissions,
      sampled: recentRuns.length,
      devices: devices.size,
      ok_rows: totalOk,
      skip_rows: totalSkip,
      fail_rows: totalFail,
    },
    groups: groupList,
    recent_runs: recentRuns,
  };
}

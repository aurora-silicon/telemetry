/// <reference types="node" />
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import {
  computePublicInstalls,
  forgetReportIds,
  type InstallReport,
  recordInstall,
  validateInstallReport,
} from "../src/installs.js";
import worker, { handleRequest } from "../src/index.js";
import type { Env } from "../src/types.js";

const migration = readFileSync(new URL("../migrations/0001_install_counts.sql", import.meta.url), "utf8");

/** The D1 calls the Worker makes, on real SQLite with the real migration. */
class SqliteD1 {
  readonly sqlite = new DatabaseSync(":memory:");
  constructor() {
    this.sqlite.exec(migration);
  }
  prepare(sql: string) {
    const make = (args: string[]) => ({
      bind: (...next: string[]) => make(next),
      exec: () => {
        const statement = this.sqlite.prepare(sql);
        return { results: statement.all(...args) };
      },
      run: async () => ({ results: this.sqlite.prepare(sql).all(...args) }),
    });
    return make([]);
  }
  async batch(statements: Array<{ exec(): unknown }>) {
    this.sqlite.exec("BEGIN");
    try {
      const out = statements.map((s) => s.exec());
      this.sqlite.exec("COMMIT");
      return out;
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw new Error(`D1_ERROR: ${(err as Error).message}`);
    }
  }
}

const base: InstallReport = {
  schema: 1,
  report_id: "3f0a1f6e-98d4-4c43-9f0a-0c5c0b6f7a11",
  outcome: "completed",
  installer: "0.2.0",
  channel: "rc",
  release: 1797819938,
  profile: "fedora-gnome",
  model: "Mac16,7",
  chip: "M4 Pro",
  macos: "27.2",
  disk_gb: 200,
  seconds: 540,
  phase_seconds: { getting_ready: 60, copying: 300 },
};
const uuid = () => crypto.randomUUID();

let db: SqliteD1;
let env: Env;
beforeEach(() => {
  db = new SqliteD1();
  env = { INSTALLS_DB: db as unknown as D1Database } as Env;
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return handleRequest(
    new Request("https://telemetry.aurorasilicon.org/v1/installs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "203.0.113.77",
        "User-Agent": "leaky-agent",
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

describe("install report validation", () => {
  it("accepts the documented report unchanged", () => {
    expect(validateInstallReport(base)).toEqual(base);
    const failed = { ...base, outcome: "failed", failed_phase: "copying" };
    expect(validateInstallReport(failed)).toEqual(failed);
  });

  it.each([
    ["serial", { serial: "C02XXXXXXXXX" }],
    ["hostname", { hostname: "someones-mac" }],
    ["ecid", { ecid: "0x1" }],
    ["exact disk size", { disk_gb: 494 }],
    ["exact time", { seconds: 541 }],
    ["exact phase time", { phase_seconds: { copying: 301 } }],
    ["unknown phase", { phase_seconds: { secret: 10 } }],
    ["macOS build", { macos: "27.2 (26B123)" }],
    ["free text model", { model: "Someone's Mac" }],
    ["free text chip", { chip: "M4 Pro for Sam" }],
    ["unknown profile", { profile: "fedora-sam" }],
    ["unknown channel", { channel: "private" }],
    ["developer version", { installer: "0.2.0-sam" }],
    ["non-random ID", { report_id: "00000000-0000-1000-8000-000000000000" }],
    ["phase on success", { failed_phase: "copying" }],
    ["failure without phase", { outcome: "failed" }],
    ["failure with an error message", { outcome: "failed", failed_phase: "disk /Users/sam full" }],
  ])("refuses %s", (_name, change) => {
    expect(() => validateInstallReport({ ...base, ...change })).toThrow();
  });
});

describe("install counters", () => {
  it("stores counters and the short-lived ID, and nothing else", async () => {
    const res = await post(base);
    expect(res.status).toBe(201);
    const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    expect(tables.map((t) => t["name"])).toEqual(["install_counts", "install_seen"]);
    const dump = JSON.stringify([
      db.sqlite.prepare("SELECT * FROM install_counts").all(),
      db.sqlite.prepare("SELECT * FROM install_seen").all(),
    ]);
    expect(dump).not.toContain("203.0.113.77");
    expect(dump).not.toContain("leaky-agent");
    // Only the total is per day; what was installed is per month.
    const daily = db.sqlite.prepare("SELECT dim FROM install_counts WHERE length(bucket) = 10").all();
    expect(daily).toEqual([{ dim: "outcome" }]);
  });

  it("counts a retried report once, with no partial counters", async () => {
    expect(await (await post(base)).json()).toEqual({ ok: true, result: "counted" });
    const before = db.sqlite.prepare("SELECT * FROM install_counts").all();
    const retry = await post(base);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ ok: true, result: "duplicate" });
    expect(db.sqlite.prepare("SELECT * FROM install_counts").all()).toEqual(before);
  });

  it("forgets report IDs after 7 days and keeps the counts", async () => {
    const start = new Date("2026-12-21T10:00:00Z");
    await recordInstall(base, env, start);
    const ids = () => db.sqlite.prepare("SELECT count(*) AS n FROM install_seen").get()!["n"];
    await forgetReportIds(env, new Date("2026-12-28T10:00:00Z"));
    expect(ids()).toBe(1);
    await forgetReportIds(env, new Date("2026-12-29T10:00:00Z"));
    expect(ids()).toBe(0);
    expect((await computePublicInstalls(env, start)).installs).toBe(1);
  });

  it("runs the cleanup from the schedule", async () => {
    await recordInstall(base, env, new Date("2026-01-01T00:00:00Z"));
    await worker.scheduled({} as ScheduledController, env);
    expect(db.sqlite.prepare("SELECT count(*) AS n FROM install_seen").get()!["n"]).toBe(0);
  });

  it("limits each client, refuses large bodies and fails closed without a database", async () => {
    const keys: string[] = [];
    env.INSTALL_RATE_LIMIT = {
      limit: async ({ key }) => ({ success: keys.push(key) <= 1 }),
    };
    expect((await post({ ...base, report_id: uuid() })).status).toBe(201);
    expect((await post({ ...base, report_id: uuid() })).status).toBe(429);
    expect(keys.join()).not.toContain("203.0.113.77");
    delete env.INSTALL_RATE_LIMIT;
    expect((await post({ ...base, padding: "x".repeat(5000) })).status).toBe(413);
    delete env.INSTALLS_DB;
    expect((await post(base)).status).toBe(503);
  });

  it("does not echo a refused value", async () => {
    const res = await post({ ...base, model: "secret-value" });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("secret-value");
  });
});

describe("public install summary", () => {
  it("is empty but valid before the first report", async () => {
    const res = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/public/installs"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await res.json()).toMatchObject({
      installs: 0, failed: 0, since: null, success_rate: null, median_minutes: null,
      by_chip: [], daily: [],
    });
  });

  it("aggregates, computes the rate and median, and folds small groups", async () => {
    const day1 = new Date("2026-12-21T10:00:00Z");
    const day2 = new Date("2027-01-02T10:00:00Z");
    for (let i = 0; i < 12; i += 1) {
      await recordInstall({ ...base, report_id: uuid(), seconds: 300 }, env, day1);
    }
    for (let i = 0; i < 6; i += 1) {
      await recordInstall(
        { ...base, report_id: uuid(), profile: "debian-kde", chip: "M1", model: "MacBookAir10,1", seconds: 1200 },
        env, day2);
    }
    await recordInstall(
      { ...base, report_id: uuid(), profile: "arch-minimal", chip: "M2 Ultra", model: "Mac14,8" }, env, day2);
    await recordInstall(
      { ...base, report_id: uuid(), outcome: "failed", failed_phase: "making_room" }, env, day2);

    const stats = await computePublicInstalls(env, day2);
    expect(stats.since).toBe("2026-12-21");
    expect(stats.installs).toBe(19);
    expect(stats.failed).toBe(1);
    expect(stats.success_rate).toBe(0.95);
    expect(stats.median_minutes).toBeNull(); // 19 completed is below the minimum sample
    expect(stats.by_chip).toEqual([
      { value: "M4 Pro", count: 12 },
      { value: "M1", count: 6 },
      { value: "other", count: 1 },
    ]);
    expect(stats.by_distro).toEqual([
      { value: "fedora", count: 12 },
      { value: "debian", count: 6 },
      { value: "other", count: 1 },
    ]);
    expect(stats.failed_phases).toEqual([{ value: "other", count: 1 }]);
    expect(stats.daily).toEqual([
      { date: "2026-12-21", installs: 12, failed: 0 },
      { date: "2027-01-02", installs: 7, failed: 1 },
    ]);
    expect(JSON.stringify(stats)).not.toContain("Mac14,8");

    await recordInstall({ ...base, report_id: uuid(), seconds: 300 }, env, day2);
    expect((await computePublicInstalls(env, day2)).median_minutes).toBe(5);
  });
});

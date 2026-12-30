/// <reference types="node" />
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import {
  computeLiveStats,
  computePublicStats,
  forgetReportIds,
  type ErrorReport,
  FAILURE_REASONS,
  type FirstBootReport,
  type InstallReport,
  publishStats,
  recordReport,
  type Report,
  STUB_POLICY_MODES,
  STUB_UPGRADE_REASONS,
  type StubUpgradeReport,
  UPGRADE_REASONS,
  UPGRADE_SOURCES,
  UPGRADE_TARGETS,
  type UpgradeReport,
  validateReport,
} from "../src/reports.js";
import worker, { handleRequest } from "../src/index.js";
import type { Env } from "../src/types.js";

const migration = readFileSync(new URL("../migrations/0001_report_counts.sql", import.meta.url), "utf8");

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
  type: "install",
  schema: 1,
  report_id: "3f0a1f6e-98d4-4c43-9f0a-0c5c0b6f7a11",
  outcome: "completed",
  installer: "0.2.0",
  channel: "rc",
  release: 1797819938,
  distro: "fedora",
  desktop: "gnome",
  mode: "alongside",
  encrypted: true,
  model: "Mac16,7",
  chip: "M4 Pro",
  macos: "27.2",
  disk_gb: 200,
  seconds: 540,
  phase_seconds: { getting_ready: 60, copying: 300 },
};
const boot: FirstBootReport = {
  type: "firstboot",
  schema: 1,
  report_id: "8f0a1f6e-98d4-4c43-9f0a-0c5c0b6f7a11",
  distro: "arch",
  desktop: "kde",
  model: "Mac14,2",
  chip: "M2",
  result: "desktop",
  channel: "rc",
  encrypted: true,
  seconds: 30,
  failed_units: 0,
  setup_failures: [],
  stage1: "1.0.0b20+179",
  stage2: "1.0.0b23",
  uboot: "2026.07-20261220",
  stub_firmware: "27.2",
  system_firmware: "27.2",
};
const { result: _r, encrypted: _e, seconds: _s, failed_units: _u, setup_failures: _f, ...common } = boot;
const error: ErrorReport = {
  ...common, type: "error", report_id: "9f0a1f6e-98d4-4c43-9f0a-0c5c0b6f7a11", step: "disk",
};
const upgrade: UpgradeReport = {
  type: "upgrade",
  schema: 1,
  report_id: "af0a1f6e-98d4-4c43-9f0a-0c5c0b6f7a11",
  source: "asahi-fedora",
  source_version: "45",
  target: "fedora",
  model: "MacBookPro18,3",
  boot_firmware_before: "13.5",
  result: "finished",
};
const stubUpgrade: StubUpgradeReport = {
  type: "stub_upgrade",
  schema: 1,
  report_id: "bf0a1f6e-98d4-4c43-9f0a-0c5c0b6f7a11",
  model: "Mac14,2",
  boot_firmware_before: "13.5",
  target: "27.2",
  policy_mode: "full_main_and_recovery",
  result: "finished",
};
const uuid = () => crypto.randomUUID();

let db: SqliteD1;
let env: Env;
beforeEach(() => {
  db = new SqliteD1();
  const TELEMETRY_BUCKET = { list: async () => ({ objects: [], truncated: false }) } as unknown as R2Bucket;
  env = { REPORTS_DB: db as unknown as D1Database, TELEMETRY_BUCKET } as Env;
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return handleRequest(
    new Request("https://telemetry.aurorasilicon.org/api/report", {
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
    expect(validateReport(base)).toEqual(base);
    const failed = { ...base, outcome: "failed", failed_phase: "copying" };
    expect(validateReport(failed)).toEqual(failed);
    for (const failed_reason of FAILURE_REASONS) {
      expect(validateReport({ ...failed, failed_reason })).toEqual({ ...failed, failed_reason });
    }
  });

  it("accepts a continued installation, whose step times aren't known", async () => {
    const continued = { ...base, phase_seconds: {} };
    expect(validateReport(continued)).toEqual(continued);
    const response = await post(continued);
    expect(response.status).toBeLessThan(300);
  });

  it("takes encryption with every mode but a boot loader update", () => {
    const { encrypted: _, ...rest } = base;
    const update = { ...rest, mode: "boot_update" };
    expect(validateReport(update)).toEqual(update);
    expect(() => validateReport({ ...update, encrypted: true })).toThrow();
    expect(() => validateReport(rest)).toThrow();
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
    ["unknown distribution", { distro: "sam-linux" }],
    ["desktop the distribution doesn't offer", { distro: "omarchy", desktop: "kde" }],
    ["unknown mode", { mode: "secret" }],
    ["text for a flag", { encrypted: "yes" }],
    ["unknown type", { type: "crash" }],
    ["first-boot field in an install", { stage2: "1.0.0b23" }],
    ["no release", { release: undefined }],
    ["unknown channel", { channel: "private" }],
    ["developer version", { installer: "0.2.0-sam" }],
    ["non-random ID", { report_id: "00000000-0000-1000-8000-000000000000" }],
    ["phase on success", { failed_phase: "copying" }],
    ["reason on success", { failed_reason: "source_owner" }],
    ["unknown reason", { outcome: "failed", failed_phase: "copying", failed_reason: "sams_disk" }],
    ["text for a reason", { outcome: "failed", failed_phase: "copying", failed_reason: "/Users/sam full" }],
    ["reason without phase", { outcome: "failed", failed_reason: "source_owner" }],
    ["failure without phase", { outcome: "failed" }],
    ["failure with an error message", { outcome: "failed", failed_phase: "disk /Users/sam full" }],
  ])("refuses %s", (_name, change) => {
    expect(() => validateReport({ ...base, ...change })).toThrow();
  });
});

describe("first boot and error validation", () => {
  it("accepts the documented reports unchanged", () => {
    expect(validateReport(boot)).toEqual(boot);
    expect(validateReport(error)).toEqual(error);
    const failed = { ...boot, result: "failed", seconds: undefined, setup_failures: ["disk", "account"] };
    expect(validateReport(failed)).toEqual({ ...failed, seconds: undefined });
  });

  it.each([
    ["a private build's commit", { stage2: "dev-8785b07e4bf4" }],
    ["a commit in a Stage 1 version", { stage1: "1.0.0b20-179-gb8c198bd" }],
    ["a commit in a maintenance release", { stage2: "1.0.0b23.1-1-g839d6986" }],
    ["a commit in a U-Boot version", { uboot: "2026.07-g5c0d5fe1a222" }],
    ["unit names", { failed_units: ["sams-backup.service"] }],
    ["unknown step", { setup_failures: ["cryptsetup /dev/nvme0n1p6"] }],
    ["repeated step", { setup_failures: ["disk", "disk"] }],
    ["a message", { message: "mount failed" }],
    ["a host name", { hostname: "sams-mac" }],
  ])("refuses %s", (_name, change) => {
    expect(() => validateReport({ ...boot, ...change })).toThrow();
  });

  it("refuses an error with a message or a free-text step", () => {
    expect(() => validateReport({ ...error, message: "x" })).toThrow();
    expect(() => validateReport({ ...error, step: "useradd sam" })).toThrow();
  });
});

describe("install counters", () => {
  it("stores counters and the short-lived ID, and nothing else", async () => {
    const res = await post(base);
    expect(res.status).toBe(201);
    const tables = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    expect(tables.map((t) => t["name"])).toEqual(["report_counts", "report_public", "report_seen"]);
    const dump = JSON.stringify([
      db.sqlite.prepare("SELECT * FROM report_counts").all(),
      db.sqlite.prepare("SELECT * FROM report_seen").all(),
    ]);
    expect(dump).not.toContain("203.0.113.77");
    expect(dump).not.toContain("leaky-agent");
    // Only the total is per day; what was installed is per month.
    const daily = db.sqlite.prepare("SELECT dim FROM report_counts WHERE length(bucket) = 10").all();
    expect(daily).toEqual([{ dim: "outcome" }]);
  });

  it("counts a retried report once, with no partial counters", async () => {
    expect(await (await post(base)).json()).toEqual({ ok: true, result: "counted" });
    const before = db.sqlite.prepare("SELECT * FROM report_counts").all();
    const retry = await post(base);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ ok: true, result: "duplicate" });
    expect(db.sqlite.prepare("SELECT * FROM report_counts").all()).toEqual(before);
  });

  it("forgets report IDs after 7 days and keeps the counts", async () => {
    const start = new Date("2026-12-21T10:00:00Z");
    await recordReport(base, env, start);
    const ids = () => db.sqlite.prepare("SELECT count(*) AS n FROM report_seen").get()!["n"];
    await forgetReportIds(env, new Date("2026-12-28T10:00:00Z"));
    expect(ids()).toBe(1);
    await forgetReportIds(env, new Date("2026-12-29T10:00:00Z"));
    expect(ids()).toBe(0);
    expect((await computePublicStats(env, start)).installs).toBe(1);
  });

  it("runs the cleanup from the schedule", async () => {
    await recordReport(base, env, new Date("2026-01-01T00:00:00Z"));
    await worker.scheduled({} as ScheduledController, env);
    expect(db.sqlite.prepare("SELECT count(*) AS n FROM report_seen").get()!["n"]).toBe(0);
  });

  it("limits each client, refuses large bodies and fails closed without a database", async () => {
    const keys: string[] = [];
    env.REPORT_RATE_LIMIT = {
      limit: async ({ key }) => ({ success: keys.push(key) <= 1 }),
    };
    expect((await post({ ...base, report_id: uuid() })).status).toBe(201);
    expect((await post({ ...base, report_id: uuid() })).status).toBe(429);
    expect(keys.join()).not.toContain("203.0.113.77");
    delete env.REPORT_RATE_LIMIT;
    expect((await post({ ...base, padding: "x".repeat(5000) })).status).toBe(413);
    delete env.REPORTS_DB;
    expect((await post(base)).status).toBe(503);
  });

  it("does not echo a refused value", async () => {
    const res = await post({ ...base, model: "secret-value" });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("secret-value");
  });
});

describe("failure reasons", () => {
  it("shows them to developers, and never in public", async () => {
    const failed = { ...base, outcome: "failed", failed_phase: "getting_ready" } as InstallReport;
    for (let i = 0; i < 6; i += 1) {
      await recordReport({ ...failed, report_id: uuid(), failed_reason: "source_owner" as const }, env);
    }
    await recordReport({ ...failed, report_id: uuid() }, env); // An older installer.
    const live = await computeLiveStats(env);
    expect(live.failed).toBe(7);
    expect(live.details["failed.reason"]).toEqual([{ value: "source_owner", count: 6 }]);
    expect(JSON.stringify(await computePublicStats(env))).not.toContain("source_owner");
  });
});

describe("other report types", () => {
  it("counts first boots and errors apart from installs", async () => {
    for (const report of [boot, error]) expect((await post(report)).status).toBe(201);
    const now = new Date();
    expect((await computePublicStats(env, now)).installs).toBe(0);
    for (let i = 0; i < 19; i += 1) {
      await recordReport({ ...boot, report_id: uuid(), stage1: i < 6 ? "1.0.0b14" : boot.stage1 }, env, now);
    }
    await recordReport(
      { ...boot, report_id: uuid(), result: "failed", failed_units: 3, setup_failures: ["disk"] }, env, now);
    for (let i = 0; i < 4; i += 1) await recordReport({ ...error, report_id: uuid() }, env, now);
    const { first_boot } = await computePublicStats(env, now);
    expect(first_boot).toMatchObject({
      reports: 21, reached_rate: 0.952, clean_rate: 0.952, median_seconds: 30,
      by_stage1: [{ value: "1.0.0b20+179", count: 15 }, { value: "1.0.0b14", count: 6 }],
      by_boot_set: [
        { value: "1.0.0b20+179|1.0.0b23|2026.07-20261220", count: 15 },
        { value: "1.0.0b14|1.0.0b23|2026.07-20261220", count: 6 },
      ],
      setup_errors: [{ value: "disk", count: 5 }],
    });
  });

  it("counts a maintenance release of the boot loader under its own version", async () => {
    // Stage 2 in Beta 3: the release itself, and Fedora's build with one more commit.
    const versions = ["1.0.0b23.1", "1.0.0b23.1+1"];
    for (const stage2 of versions) {
      expect((await post({ ...boot, report_id: uuid(), stage2 })).status, stage2).toBe(201);
    }
    const { first_boot } = await computeLiveStats(env);
    expect(first_boot.by_stage2).toEqual(versions.map((value) => ({ value, count: 1 })));
  });

  it("keeps a boot loader update out of the install totals", async () => {
    for (let i = 0; i < 5; i += 1) {
      await recordReport({ ...base, report_id: uuid(), mode: "boot_update" } as Report, env);
    }
    const stats = await computePublicStats(env);
    expect(stats.installs).toBe(0);
    expect(stats.by_chip).toEqual([]);
    expect(stats.by_mode).toEqual([{ value: "boot_update", count: 5 }]);
  });
});

describe("public install summary", () => {
  it("is empty but valid before the first report", async () => {
    const res = await handleRequest(
      new Request("https://telemetry.aurorasilicon.org/v1/public/stats"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await res.json()).toMatchObject({
      totals: { events: 0 },
      install_reports: {
        installs: 0, failed: 0, since: null, success_rate: null, median_minutes: null, by_chip: [], daily: [],
      },
    });
    delete env.REPORTS_DB; // The other public statistics don't depend on it.
    const without = await handleRequest(new Request("https://telemetry.aurorasilicon.org/v1/public/stats"), env);
    expect(await without.json()).toMatchObject({ ok: true, totals: { events: 0 }, install_reports: null });
  });

  it("publishes from the schedule, and only once 5 new reports hide each other", async () => {
    const read = async () => {
      const res = await handleRequest(new Request("https://telemetry.aurorasilicon.org/v1/public/stats"), env);
      return ((await res.json()) as { install_reports: { installs: number; first_boot: { reports: number } } })
        .install_reports;
    };
    const add = async (n: number, report: Report) => {
      for (let i = 0; i < n; i += 1) await recordReport({ ...report, report_id: uuid() }, env);
    };
    await add(4, base);
    await add(5, boot);
    expect((await read()).first_boot.reports).toBe(0); // Counted, not published.
    await worker.scheduled({} as ScheduledController, env);
    expect(await read()).toMatchObject({ installs: 0, first_boot: { reports: 5 } });

    await add(1, base);
    await publishStats(env, new Date("2026-12-22T03:17:00Z"));
    expect(await read()).toMatchObject({ installs: 5, generated_at: "2026-12-22T03:17:00.000Z" });
    await add(4, base);
    await add(4, boot);
    await publishStats(env, new Date("2026-12-23T03:17:00Z"));
    expect(await read()).toMatchObject({
      installs: 5, generated_at: "2026-12-22T03:17:00.000Z", first_boot: { reports: 5 } });
    await add(1, base);
    await publishStats(env, new Date("2026-12-24T03:17:00Z"));
    expect(await read()).toMatchObject({ installs: 10, first_boot: { reports: 5 } });
  });

  it("aggregates, computes the rate and median, and folds small groups", async () => {
    const day1 = new Date("2026-12-21T10:00:00Z");
    const day2 = new Date("2027-01-02T10:00:00Z");
    for (let i = 0; i < 12; i += 1) {
      await recordReport({ ...base, report_id: uuid(), seconds: 300 }, env, day1);
    }
    for (let i = 0; i < 6; i += 1) {
      await recordReport(
        { ...base, report_id: uuid(), distro: "debian", desktop: "kde", chip: "M1", model: "MacBookAir10,1", seconds: 1200 },
        env, day2);
    }
    await recordReport(
      { ...base, report_id: uuid(), distro: "arch", desktop: "minimal", chip: "M2 Ultra", model: "Mac14,8" }, env, day2);
    await recordReport(
      { ...base, report_id: uuid(), outcome: "failed", failed_phase: "making_room" } as Report, env, day2);

    const stats = await computePublicStats(env, day2);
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
    expect(stats.by_system).toEqual([
      { value: "M4|fedora|gnome", count: 12 },
      { value: "M1|debian|kde", count: 6 },
      { value: "other", count: 1 },
    ]);
    expect(stats.by_encryption).toEqual([{ value: "true", count: 19 }]);
    expect(stats.failed_phases).toEqual([{ value: "other", count: 1 }]);
    expect(stats.daily).toEqual([
      { date: "2026-12-21", installs: 12, failed: 0 },
      { date: "2027-01-02", installs: 7, failed: 1 },
    ]);
    expect(JSON.stringify(stats)).not.toContain("Mac14,8");

    await recordReport({ ...base, report_id: uuid(), seconds: 300 }, env, day2);
    expect((await computePublicStats(env, day2)).median_minutes).toBe(5);
  });
});

describe("upgrade and stub_upgrade reports", () => {
  it("accepts all valid upgrade sources, targets, versions, models and failure reasons", () => {
    expect(validateReport(upgrade)).toEqual(upgrade);
    for (const source of UPGRADE_SOURCES) {
      expect(validateReport({ ...upgrade, source }).type).toBe("upgrade");
    }
    for (const target of UPGRADE_TARGETS) {
      expect(validateReport({ ...upgrade, target }).type).toBe("upgrade");
    }
    for (const source_version of ["44", "45", "rolling", "12", "13", "trixie", "sid", "24.04", "25.11", "unknown"]) {
      expect(validateReport({ ...upgrade, source_version }).type).toBe("upgrade");
    }
    for (const model of ["Mac16,7", "MacBookPro18,3", "j413", "j616s", "k114s", "unknown"]) {
      expect(validateReport({ ...upgrade, model }).type).toBe("upgrade");
    }
    for (const reason of UPGRADE_REASONS) {
      expect(validateReport({ ...upgrade, result: "failed", reason })).toEqual({
        ...upgrade, result: "failed", reason,
      });
    }
  });

  it("accepts all valid stub_upgrade policy modes and failure reasons", () => {
    expect(validateReport(stubUpgrade)).toEqual(stubUpgrade);
    for (const policy_mode of STUB_POLICY_MODES) {
      expect(validateReport({ ...stubUpgrade, policy_mode }).type).toBe("stub_upgrade");
    }
    for (const reason of STUB_UPGRADE_REASONS) {
      expect(validateReport({ ...stubUpgrade, result: "failed", reason })).toEqual({
        ...stubUpgrade, result: "failed", reason,
      });
    }
  });

  it.each([
    ["unknown source", { source: "my-custom-linux" }],
    ["unknown target", { target: "gentoo" }],
    ["free text source_version", { source_version: "45 (Sam's Build)" }],
    ["path in source_version", { source_version: "/etc/os-release" }],
    ["free text model", { model: "Sam's MacBook" }],
    ["serial in extra field", { serial: "C02XXXXXXXXX" }],
    ["hostname in extra field", { hostname: "sams-mac" }],
    ["logs in extra field", { log: "dnf failed at /tmp/x" }],
    ["build ID in boot_firmware_before", { boot_firmware_before: "13.5 (22G74)" }],
    ["unknown result", { result: "completed" }],
    ["reason on finished", { reason: "package_upgrade" }],
    ["missing reason on failed", { result: "failed" }],
    ["unknown reason on failed", { result: "failed", reason: "dnf_error_on_sam" }],
    ["path in reason", { result: "failed", reason: "/boot/efi full" }],
    ["non-v4 report_id", { report_id: "00000000-0000-1000-8000-000000000000" }],
  ])("refuses upgrade with %s", (_name, change) => {
    expect(() => validateReport({ ...upgrade, ...change })).toThrow();
  });

  it.each([
    ["free text model", { model: "Sam's Mac" }],
    ["build ID in target", { target: "27.2 (26B123)" }],
    ["unknown policy_mode", { policy_mode: "custom" }],
    ["unknown result", { result: "completed" }],
    ["reason on finished", { reason: "space_short" }],
    ["missing reason on failed", { result: "failed" }],
    ["unknown reason on failed", { result: "failed", reason: "my_custom_reason" }],
    ["extra path field", { path: "/dev/nvme0n1p4" }],
  ])("refuses stub_upgrade with %s", (_name, change) => {
    expect(() => validateReport({ ...stubUpgrade, ...change })).toThrow();
  });

  it("never counts upgrades or stub_upgrades as installs, deduplicates by report_id, and hides reasons from public", async () => {
    expect((await post(upgrade)).status).toBe(201);
    expect((await post(upgrade)).status).toBe(200); // duplicate
    expect((await post(stubUpgrade)).status).toBe(201);
    expect((await post(stubUpgrade)).status).toBe(200); // duplicate
    for (let i = 0; i < 5; i += 1) {
      expect((await post({ ...upgrade, report_id: uuid(), result: "failed", reason: "package_upgrade" })).status).toBe(201);
      expect((await post({ ...stubUpgrade, report_id: uuid(), result: "failed", reason: "space_short" })).status).toBe(201);
    }

    const live = await computeLiveStats(env);
    expect(live.installs).toBe(0);
    expect(live.failed).toBe(0);
    expect(live.upgrades).toMatchObject({
      finished: 1,
      failed: 5,
      by_source: [{ value: "asahi-fedora", count: 1 }],
      by_target: [{ value: "fedora", count: 1 }],
      by_model: [{ value: "MacBookPro18,3", count: 1 }],
      by_boot_firmware_before: [{ value: "13.5", count: 1 }],
    });
    expect(live.details["upgrade.finished.source_version"]).toEqual([{ value: "asahi-fedora|45", count: 1 }]);
    expect(live.details["upgrade.failed.reason"]).toEqual([{ value: "package_upgrade", count: 5 }]);
    expect(live.stub_upgrades).toMatchObject({
      finished: 1,
      failed: 5,
      by_model: [{ value: "Mac14,2", count: 1 }],
      by_boot_firmware_before: [{ value: "13.5", count: 1 }],
      by_target: [{ value: "27.2", count: 1 }],
      by_policy_mode: [{ value: "full_main_and_recovery", count: 1 }],
    });
    expect(live.details["stub_upgrade.failed.reason"]).toEqual([{ value: "space_short", count: 5 }]);

    const pub = await computePublicStats(env);
    expect(pub.installs).toBe(0);
    expect(pub.failed).toBe(0);
    expect(pub.upgrades.finished).toBe(1);
    expect(pub.upgrades.failed).toBe(5);
    expect(pub.stub_upgrades.finished).toBe(1);
    expect(pub.stub_upgrades.failed).toBe(5);
    expect(JSON.stringify(pub)).not.toContain("package_upgrade");
    expect(JSON.stringify(pub)).not.toContain("space_short");

    // Publishing holds each section independently until MIN_PUBLIC_GROUP (5) reports arrive.
    await publishStats(env, new Date("2026-12-31T03:17:00Z"));
    const pubRes = await handleRequest(new Request("https://telemetry.aurorasilicon.org/v1/public/stats"), env);
    const pubJson = (await pubRes.json()) as {
      install_reports: { installs: number; upgrades: { finished: number; failed: number }; stub_upgrades: { finished: number; failed: number } };
    };
    expect(pubJson.install_reports.installs).toBe(0);
    expect(pubJson.install_reports.upgrades).toMatchObject({ finished: 1, failed: 5 });
    expect(pubJson.install_reports.stub_upgrades).toMatchObject({ finished: 1, failed: 5 });
  });

  it("holds upgrades and stub_upgrades back from public stats until 5 reports arrive", async () => {
    for (let i = 0; i < 4; i += 1) {
      await recordReport({ ...upgrade, report_id: uuid() }, env);
      await recordReport({ ...stubUpgrade, report_id: uuid() }, env);
    }
    await publishStats(env, new Date("2026-12-31T03:17:00Z"));
    const before = (await (await handleRequest(new Request("https://telemetry.aurorasilicon.org/v1/public/stats"), env)).json()) as {
      install_reports: { upgrades: { finished: number }; stub_upgrades: { finished: number } };
    };
    expect(before.install_reports.upgrades.finished).toBe(0);
    expect(before.install_reports.stub_upgrades.finished).toBe(0);

    await recordReport({ ...upgrade, report_id: uuid() }, env);
    await recordReport({ ...stubUpgrade, report_id: uuid() }, env);
    await publishStats(env, new Date("2027-01-01T03:17:00Z"));
    const after = (await (await handleRequest(new Request("https://telemetry.aurorasilicon.org/v1/public/stats"), env)).json()) as {
      install_reports: { upgrades: { finished: number }; stub_upgrades: { finished: number } };
    };
    expect(after.install_reports.upgrades.finished).toBe(5);
    expect(after.install_reports.stub_upgrades.finished).toBe(5);
  });

  it("shows dedicated upgrade and stub upgrade lines on the admin page", async () => {
    const res = await handleRequest(new Request("https://telemetry.aurorasilicon.org/admin"), env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('"Upgrades"');
    expect(html).toContain('"Stub upgrades"');
    expect(html).toContain('"Upgrades failed: reason"');
    expect(html).toContain('"Stub upgrades failed: reason"');
  });
});

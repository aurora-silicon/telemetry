import { HttpError, type Env } from "./types.js";

export const INSTALL_MAX_BODY_BYTES = 4096;
/** Groups smaller than this are folded into "other" in public output. */
export const MIN_PUBLIC_GROUP = 5;
/** Rates and medians need at least this many reports. */
export const MIN_PUBLIC_SAMPLE = 20;
const SEEN_DAYS = 7;
const DAILY_DAYS = 180;

export const INSTALL_PHASES = [
  "getting_ready",
  "checking_mac",
  "making_room",
  "copying",
  "first_startup",
] as const;
type InstallPhase = (typeof INSTALL_PHASES)[number];

const PROFILES = new Set([
  ...["fedora", "arch", "nixos", "debian"].flatMap((d) => [`${d}-kde`, `${d}-gnome`, `${d}-minimal`]),
  "ubuntu-gnome",
  "ubuntu-minimal",
  "omarchy-hyprland",
]);
const CHANNELS = new Set(["stable", "rc", "testing", "edge"]);

export interface InstallReport {
  schema: 1;
  report_id: string;
  outcome: "completed" | "failed";
  failed_phase?: InstallPhase;
  installer: string;
  channel: string;
  release?: number;
  profile: string;
  model: string;
  chip: string;
  macos: string;
  disk_gb: number;
  seconds: number;
  phase_seconds: Partial<Record<InstallPhase, number>>;
}

function bad(field: string): never {
  // The field name only: a rejected value is never echoed.
  throw new HttpError(400, "invalid_report", `Field "${field}" is missing or not allowed`);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(raw: Record<string, unknown>, field: string, pattern: RegExp): string {
  const value = raw[field];
  return typeof value === "string" && pattern.test(value) ? value : bad(field);
}

function rounded(value: unknown, field: string, max: number, min = 0): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max &&
    value % 10 === 0
    ? value
    : bad(field);
}

const FIELDS = new Set([
  "schema", "report_id", "outcome", "failed_phase", "installer", "channel", "release",
  "profile", "model", "chip", "macos", "disk_gb", "seconds", "phase_seconds",
]);

/** Every field is an allowlist or a tight pattern; anything else is refused whole. */
export function validateInstallReport(raw: unknown): InstallReport {
  if (!isObject(raw)) bad("report");
  if (Object.keys(raw).some((key) => !FIELDS.has(key))) {
    throw new HttpError(400, "unknown_fields", "The report has a field this service does not accept");
  }
  if (raw["schema"] !== 1) bad("schema");
  const outcome = raw["outcome"];
  if (outcome !== "completed" && outcome !== "failed") bad("outcome");
  const failedPhase = raw["failed_phase"];
  if (outcome === "failed") {
    if (!INSTALL_PHASES.includes(failedPhase as InstallPhase)) bad("failed_phase");
  } else if (failedPhase !== undefined) {
    bad("failed_phase");
  }
  const channel = raw["channel"];
  if (typeof channel !== "string" || !CHANNELS.has(channel)) bad("channel");
  const profile = raw["profile"];
  if (typeof profile !== "string" || !PROFILES.has(profile)) bad("profile");
  const release = raw["release"];
  if (
    release !== undefined &&
    !(typeof release === "number" && Number.isSafeInteger(release) && release > 0 && release < 1e11)
  ) {
    bad("release");
  }
  const phases = raw["phase_seconds"];
  if (!isObject(phases)) bad("phase_seconds");
  const phaseSeconds: InstallReport["phase_seconds"] = {};
  for (const [phase, value] of Object.entries(phases)) {
    if (!INSTALL_PHASES.includes(phase as InstallPhase)) bad("phase_seconds");
    phaseSeconds[phase as InstallPhase] = rounded(value, "phase_seconds", 86_400);
  }
  return {
    schema: 1,
    report_id: text(
      raw, "report_id",
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
    outcome,
    ...(outcome === "failed" ? { failed_phase: failedPhase as InstallPhase } : {}),
    installer: text(raw, "installer", /^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
    channel,
    ...(release !== undefined ? { release: release as number } : {}),
    profile,
    model: text(raw, "model", /^(Mac|MacBookAir|MacBookPro|Macmini|iMac)\d{1,2},\d{1,2}$/),
    chip: text(raw, "chip", /^(M[1-9]( Pro| Max| Ultra)?|A\d{2} Pro)$/),
    macos: text(raw, "macos", /^\d{2}(\.\d{1,2}){0,2}$/),
    disk_gb: rounded(raw["disk_gb"], "disk_gb", 20_000, 10),
    seconds: rounded(raw["seconds"], "seconds", 86_400),
    phase_seconds: phaseSeconds,
  };
}

/** The counters one report adds to: [bucket, dim, value]. */
export function countersFor(report: InstallReport, now: Date): Array<[string, string, string]> {
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const o = report.outcome;
  const rows: Array<[string, string, string]> = [
    [day, "outcome", o],
    [month, `${o}.chip`, report.chip],
    [month, `${o}.model`, report.model],
    [month, `${o}.profile`, report.profile],
    [month, `${o}.channel`, report.channel],
    [month, `${o}.macos`, report.macos],
    [month, `${o}.installer`, report.installer],
    [month, `${o}.disk_gb`, String(report.disk_gb)],
    [month, `${o}.seconds`, String(report.seconds)],
  ];
  if (report.release !== undefined) rows.push([month, `${o}.release`, String(report.release)]);
  if (report.failed_phase) rows.push([month, "failed_phase", report.failed_phase]);
  for (const [phase, seconds] of Object.entries(report.phase_seconds)) {
    rows.push([month, `${o}.phase.${phase}`, String(seconds)]);
  }
  return rows;
}

function database(env: Env): D1Database {
  if (!env.INSTALLS_DB) {
    throw new HttpError(503, "installs_disabled", "Install statistics are not configured");
  }
  return env.INSTALLS_DB;
}

/**
 * Adds a report to the counters and forgets it. The batch is one transaction:
 * a repeated ID breaks the primary key and rolls back every counter with it.
 */
export async function recordInstall(
  report: InstallReport,
  env: Env,
  now = new Date(),
): Promise<"counted" | "duplicate"> {
  const db = database(env);
  const add = db.prepare(
    "INSERT INTO install_counts (bucket, dim, value, n) VALUES (?1, ?2, ?3, 1) " +
      "ON CONFLICT (bucket, dim, value) DO UPDATE SET n = n + 1",
  );
  try {
    await db.batch([
      db
        .prepare("INSERT INTO install_seen (report_id, day) VALUES (?1, ?2)")
        .bind(report.report_id, now.toISOString().slice(0, 10)),
      ...countersFor(report, now).map((row) => add.bind(...row)),
    ]);
  } catch (err) {
    if (/UNIQUE constraint failed: install_seen/.test(String(err))) return "duplicate";
    throw err;
  }
  return "counted";
}

export async function forgetReportIds(env: Env, now = new Date()): Promise<void> {
  if (!env.INSTALLS_DB) return;
  const cutoff = new Date(now.getTime() - SEEN_DAYS * 86_400_000).toISOString().slice(0, 10);
  await env.INSTALLS_DB.prepare("DELETE FROM install_seen WHERE day < ?1").bind(cutoff).run();
}

export interface PublicCount {
  value: string;
  count: number;
}

export interface PublicInstalls {
  ok: true;
  generated_at: string;
  since: string | null;
  installs: number;
  failed: number;
  success_rate: number | null;
  median_minutes: number | null;
  by_chip: PublicCount[];
  by_model: PublicCount[];
  by_distro: PublicCount[];
  by_desktop: PublicCount[];
  by_channel: PublicCount[];
  by_macos: PublicCount[];
  failed_phases: PublicCount[];
  daily: Array<{ date: string; installs: number; failed: number }>;
}

/** Largest first, with every group under the minimum merged into "other". */
export function publicGroups(counts: Map<string, number>): PublicCount[] {
  let other = 0;
  const out: PublicCount[] = [];
  for (const [value, count] of counts) {
    if (count < MIN_PUBLIC_GROUP) other += count;
    else out.push({ value, count });
  }
  out.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  if (other > 0) out.push({ value: "other", count: other });
  return out;
}

export function histogramMedian(histogram: Map<string, number>): number | null {
  const rows = [...histogram].map(([v, n]) => [Number(v), n] as const).sort((a, b) => a[0] - b[0]);
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  if (total < MIN_PUBLIC_SAMPLE) return null;
  let seen = 0;
  for (const [value, n] of rows) {
    seen += n;
    if (seen * 2 >= total) return value;
  }
  return null;
}

export async function computePublicInstalls(env: Env, now = new Date()): Promise<PublicInstalls> {
  const db = database(env);
  const cutoff = new Date(now.getTime() - (DAILY_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  const [totals, daily] = await db.batch<{ dim: string; value: string; n: number; since: string }>([
    db.prepare(
      "SELECT dim, value, SUM(n) AS n, MIN(bucket) AS since FROM install_counts " +
        "WHERE dim IN ('outcome', 'failed_phase', 'completed.chip', 'completed.model', " +
        "'completed.profile', 'completed.channel', 'completed.macos', 'completed.seconds') " +
        "GROUP BY dim, value",
    ),
    db
      .prepare(
        "SELECT bucket AS since, dim, value, n FROM install_counts " +
          "WHERE dim = 'outcome' AND bucket >= ?1 ORDER BY bucket",
      )
      .bind(cutoff),
  ]);

  const dims = new Map<string, Map<string, number>>();
  let since: string | null = null;
  for (const row of totals!.results) {
    if (!dims.has(row.dim)) dims.set(row.dim, new Map());
    dims.get(row.dim)!.set(row.value, row.n);
    if (row.dim === "outcome" && (since === null || row.since < since)) since = row.since;
  }
  const dim = (name: string) => dims.get(name) ?? new Map<string, number>();

  const distros = new Map<string, number>();
  const desktops = new Map<string, number>();
  for (const [profile, n] of dim("completed.profile")) {
    const [distro, desktop] = profile.split("-") as [string, string];
    distros.set(distro, (distros.get(distro) ?? 0) + n);
    desktops.set(desktop, (desktops.get(desktop) ?? 0) + n);
  }

  const days = new Map<string, { date: string; installs: number; failed: number }>();
  for (const row of daily!.results) {
    const entry = days.get(row.since) ?? { date: row.since, installs: 0, failed: 0 };
    entry[row.value === "completed" ? "installs" : "failed"] = row.n;
    days.set(row.since, entry);
  }

  const installs = dim("outcome").get("completed") ?? 0;
  const failed = dim("outcome").get("failed") ?? 0;
  const reports = installs + failed;
  const median = histogramMedian(dim("completed.seconds"));
  return {
    ok: true,
    generated_at: now.toISOString(),
    since,
    installs,
    failed,
    success_rate: reports >= MIN_PUBLIC_SAMPLE ? Number((installs / reports).toFixed(3)) : null,
    median_minutes: median === null ? null : Math.round(median / 60),
    by_chip: publicGroups(dim("completed.chip")),
    by_model: publicGroups(dim("completed.model")),
    by_distro: publicGroups(distros),
    by_desktop: publicGroups(desktops),
    by_channel: publicGroups(dim("completed.channel")),
    by_macos: publicGroups(dim("completed.macos")),
    failed_phases: publicGroups(dim("failed_phase")),
    daily: [...days.values()],
  };
}

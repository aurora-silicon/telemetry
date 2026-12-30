import { HttpError, type Env } from "./types.js";

export const REPORT_MAX_BODY_BYTES = 4096;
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

/**
 * Why an installation stopped. The same list as `InstallStatsFailureReason`
 * in aurora-installer: a word added there has to be accepted here first.
 */
export const FAILURE_REASONS = [
  // What the installer's helper knows about the failure.
  "approved_space_changed", "disk_layout_changed", "device_unsupported", "plan_integrity",
  "firmware_preparation", "recovery_preparation", "macos_update_required", "network_unavailable",
  "start_over_required", "macos_space_required", "reinstall_required", "boot_loader_update_refused",
  "peripheral_inputs", "apfs_verification_failed", "apfs_resize_failed", "earlier_installation_present",
  // Stopped before the helper started, or cut short by a restart.
  "download", "handoff", "interrupted",
  // Otherwise, the check it was on before the first disk change.
  "credential_validation", "helper_import", "recovery_template", "restore_helper_check", "source_owner",
  "owner_device", "owner_snapshot", "owner_resolve", "owner_recheck", "payload_preflight",
  "apfs_preflight", "stub_files_preflight", "os_partitions_preflight", "payload_images_preflight",
  "esp_files_preflight", "finishing_preflight",
  "other",
] as const;
type FailureReason = (typeof FAILURE_REASONS)[number];

/** Steps of the setup that runs the first time Linux starts. */
export const SETUP_STEPS = [
  "prepare",
  "disk",
  "account",
  "recovery_key",
  "sign_in",
  "startup_files",
  "desktop",
  "other",
] as const;
type SetupStep = (typeof SETUP_STEPS)[number];

/** Sources that `upgrade.sh` can upgrade to Aurora Linux. */
export const UPGRADE_SOURCES = [
  "asahi-fedora",
  "asahi-alarm",
  "asahi-omarchy",
  "asahi-debian",
  "asahi-ubuntu",
  "asahi-nixos",
  "gravity-fedora",
  "gravity-alarm",
  "gravity-debian",
  "aurora-fedora",
  "aurora-alarm",
  "aurora-omarchy",
  "aurora-debian",
  "aurora-ubuntu",
  "aurora-nixos",
  "unknown",
] as const;
type UpgradeSource = (typeof UPGRADE_SOURCES)[number];

/** Target Aurora distributions that `upgrade.sh` upgrades into. */
export const UPGRADE_TARGETS = [
  "fedora",
  "arch",
  "omarchy",
  "debian",
  "ubuntu",
  "nixos",
  "unknown",
] as const;
type UpgradeTarget = (typeof UPGRADE_TARGETS)[number];

/**
 * Why `upgrade.sh` stopped. Closed list only: a word added to `upgrade.sh`
 * has to be accepted here first.
 */
export const UPGRADE_REASONS = [
  "not_apple_silicon",
  "unsupported_distro",
  "unsupported_version",
  "missing_tool",
  "custom_boot_pin",
  "package_manager_locked",
  "esp_not_mounted",
  "disk_space",
  "repo_unreachable",
  "stage2_missing",
  "grub_missing",
  "key_download",
  "key_mismatch",
  "repo_config",
  "package_upgrade",
  "nixos_config",
  "nixos_rebuild",
  "initramfs",
  "kernel_missing",
  "boot_loader",
  "stage2_update",
  "stage2_verify",
  "interrupted",
  "other",
] as const;
type UpgradeReason = (typeof UPGRADE_REASONS)[number];

/** Policy transition modes for `aurora-stub upgrade-stub`. */
export const STUB_POLICY_MODES = [
  "full_main_and_recovery",
  "one_trip",
  "two_trip",
] as const;
type StubPolicyMode = (typeof STUB_POLICY_MODES)[number];

/**
 * Why `aurora-stub upgrade-stub` stopped. Closed list only: a word added to
 * `aurora-stub` has to be accepted here first.
 */
export const STUB_UPGRADE_REASONS = [
  "not_root",
  "stub_discovery",
  "unqualified",
  "sysfw_too_old",
  "already_in_progress",
  "power_check",
  "space_short",
  "stage1_source",
  "owner_missing",
  "fallback_missing",
  "ipsw_media",
  "backup_failed",
  "grow_failed",
  "staging_failed",
  "tss_failed",
  "policy_retire",
  "policy_commit",
  "policy_ambiguous",
  "verify_failed",
  "finalize_failed",
  "apfs_error",
  "io_error",
  "interrupted",
  "other",
] as const;
type StubUpgradeReason = (typeof STUB_UPGRADE_REASONS)[number];

const DESKTOPS: Record<string, readonly string[]> = {
  fedora: ["kde", "gnome", "minimal"],
  arch: ["kde", "gnome", "minimal"],
  nixos: ["kde", "gnome", "minimal"],
  debian: ["kde", "gnome", "minimal"],
  ubuntu: ["gnome", "minimal"],
  omarchy: ["hyprland"],
};
const CHANNELS = ["stable", "rc", "testing", "edge"] as const;
/**
 * `alongside` made room by shrinking another system, `free_space` used space
 * that was already free, `reinstall` replaced an Aurora installation, and
 * `boot_update` only updated one's boot loader.
 */
const MODES = ["alongside", "free_space", "reinstall", "boot_update"] as const;

/** Apple's model identifier and chip name. */
export const MODEL = String.raw`(Mac|MacBookAir|MacBookPro|Macmini|iMac)\d{1,2},\d{1,2}`;
export const CHIP = String.raw`(M[1-9]( Pro| Max| Ultra)?|A\d{2} Pro)`;

interface System {
  distro: string;
  desktop: string;
  model: string;
  chip: string;
}

export interface InstallReport extends System {
  type: "install";
  schema: 1;
  report_id: string;
  outcome: "completed" | "failed";
  failed_phase?: InstallPhase;
  /** Older installers name only the phase. */
  failed_reason?: FailureReason;
  mode: (typeof MODES)[number];
  /** Absent for `boot_update`, which leaves the disk as it is. */
  encrypted?: boolean;
  installer: string;
  channel: (typeof CHANNELS)[number];
  release: number;
  macos: string;
  disk_gb: number;
  seconds: number;
  phase_seconds: Partial<Record<InstallPhase, number>>;
}

/** The boot pieces that actually started this system. */
interface BootVersions {
  stage1: string;
  stage2: string;
  uboot: string;
  stub_firmware: string;
  system_firmware: string;
}

export interface FirstBootReport extends System, BootVersions {
  type: "firstboot";
  schema: 1;
  report_id: string;
  result: "desktop" | "console" | "failed";
  channel?: (typeof CHANNELS)[number];
  encrypted: boolean;
  /** Power-on of Linux to the sign-in screen or console. */
  seconds?: number;
  failed_units: number;
  setup_failures: SetupStep[];
}

export interface ErrorReport extends System, BootVersions {
  type: "error";
  schema: 1;
  report_id: string;
  step: SetupStep;
  channel?: (typeof CHANNELS)[number];
}

export interface UpgradeReport {
  type: "upgrade";
  schema: 1;
  report_id: string;
  source: UpgradeSource;
  source_version: string;
  target: UpgradeTarget;
  model: string;
  boot_firmware_before: string;
  result: "finished" | "failed";
  reason?: UpgradeReason;
}

export interface StubUpgradeReport {
  type: "stub_upgrade";
  schema: 1;
  report_id: string;
  model: string;
  boot_firmware_before: string;
  target: string;
  policy_mode: StubPolicyMode;
  result: "finished" | "failed";
  reason?: StubUpgradeReason;
}

export type Report =
  | InstallReport
  | FirstBootReport
  | ErrorReport
  | UpgradeReport
  | StubUpgradeReport;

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

function oneOf<T extends string>(raw: Record<string, unknown>, field: string, allowed: readonly T[]): T {
  return allowed.includes(raw[field] as T) ? (raw[field] as T) : bad(field);
}

function flag(raw: Record<string, unknown>, field: string): boolean {
  const value = raw[field];
  return typeof value === "boolean" ? value : bad(field);
}

function onlyKeys(raw: Record<string, unknown>, names: string): void {
  const allowed = new Set(names.split(" "));
  if (Object.keys(raw).some((key) => !allowed.has(key))) {
    throw new HttpError(400, "unknown_fields", "The report has a field this service does not accept");
  }
}

function onlyFields(raw: Record<string, unknown>, names: string): void {
  onlyKeys(raw, `type schema report_id distro desktop model chip ${names}`);
}

const REPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const UPGRADE_MODEL = new RegExp(`^(${MODEL}|[jk]\\d{3}[a-z]{0,2}|unknown)$`);
const UPGRADE_SOURCE_VERSION = /^(\d{1,2}(\.\d{1,2})?|rolling|bookworm|trixie|forky|duke|sid|unknown)$/;

function system(raw: Record<string, unknown>): System & { schema: 1; report_id: string } {
  if (raw["schema"] !== 1) bad("schema");
  const distro = oneOf(raw, "distro", Object.keys(DESKTOPS));
  return {
    schema: 1,
    report_id: text(raw, "report_id", REPORT_ID),
    distro,
    desktop: oneOf(raw, "desktop", DESKTOPS[distro]!),
    model: text(raw, "model", new RegExp(`^${MODEL}$`)),
    chip: text(raw, "chip", new RegExp(`^${CHIP}$`)),
  };
}

/**
 * Only published versions, and commits counted past one. A build with
 * anything else in its version says `custom`: a private build's name or
 * commit could point at a person.
 */
const AURA = /^(\d{1,2}\.\d{1,2}\.\d{1,2}(b\d{1,3}(\.\d{1,2})?)?(\+\d{1,4})?|custom|unknown)$/;
const UBOOT = /^(20\d{2}\.\d{2}(-20\d{6})?|custom|unknown)$/;
const APPLE = /^(\d{2}(\.\d{1,2}){0,2}|unknown)$/;
const BOOT_FIELDS = "stage1 stage2 uboot stub_firmware system_firmware";

function bootVersions(raw: Record<string, unknown>): BootVersions {
  return {
    stage1: text(raw, "stage1", AURA),
    stage2: text(raw, "stage2", AURA),
    uboot: text(raw, "uboot", UBOOT),
    stub_firmware: text(raw, "stub_firmware", APPLE),
    system_firmware: text(raw, "system_firmware", APPLE),
  };
}

function optionalChannel(raw: Record<string, unknown>) {
  return raw["channel"] === undefined ? {} : { channel: oneOf(raw, "channel", CHANNELS) };
}

function installReport(raw: Record<string, unknown>): InstallReport {
  onlyFields(raw,
    "outcome failed_phase failed_reason mode encrypted installer channel release macos disk_gb seconds phase_seconds");
  const outcome = oneOf(raw, "outcome", ["completed", "failed"]);
  if (outcome === "completed" && raw["failed_phase"] !== undefined) bad("failed_phase");
  if (outcome === "completed" && raw["failed_reason"] !== undefined) bad("failed_reason");
  const mode = oneOf(raw, "mode", MODES);
  if (mode === "boot_update" && raw["encrypted"] !== undefined) bad("encrypted");
  const release = raw["release"];
  if (typeof release !== "number" || !Number.isSafeInteger(release) || release <= 0 || release >= 1e11) {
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
    type: "install",
    ...system(raw),
    outcome,
    ...(outcome === "failed" ? { failed_phase: oneOf(raw, "failed_phase", INSTALL_PHASES) } : {}),
    ...(raw["failed_reason"] === undefined
      ? {}
      : { failed_reason: oneOf(raw, "failed_reason", FAILURE_REASONS) }),
    mode,
    ...(mode === "boot_update" ? {} : { encrypted: flag(raw, "encrypted") }),
    installer: text(raw, "installer", /^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
    channel: oneOf(raw, "channel", CHANNELS),
    release,
    macos: text(raw, "macos", /^\d{2}(\.\d{1,2}){0,2}$/),
    disk_gb: rounded(raw["disk_gb"], "disk_gb", 20_000, 10),
    seconds: rounded(raw["seconds"], "seconds", 86_400),
    phase_seconds: phaseSeconds,
  };
}

function firstBootReport(raw: Record<string, unknown>): FirstBootReport {
  onlyFields(raw, `result channel encrypted seconds failed_units setup_failures ${BOOT_FIELDS}`);
  const units = raw["failed_units"];
  if (typeof units !== "number" || !Number.isInteger(units) || units < 0 || units > 20) bad("failed_units");
  const steps = raw["setup_failures"];
  if (
    !Array.isArray(steps) ||
    new Set(steps).size !== steps.length ||
    !steps.every((step) => SETUP_STEPS.includes(step))
  ) {
    bad("setup_failures");
  }
  return {
    type: "firstboot",
    ...system(raw),
    ...bootVersions(raw),
    result: oneOf(raw, "result", ["desktop", "console", "failed"]),
    ...optionalChannel(raw),
    encrypted: flag(raw, "encrypted"),
    ...(raw["seconds"] === undefined ? {} : { seconds: rounded(raw["seconds"], "seconds", 86_400) }),
    failed_units: units,
    setup_failures: steps,
  };
}

function errorReport(raw: Record<string, unknown>): ErrorReport {
  onlyFields(raw, `step channel ${BOOT_FIELDS}`);
  return {
    type: "error",
    ...system(raw),
    ...bootVersions(raw),
    step: oneOf(raw, "step", SETUP_STEPS),
    ...optionalChannel(raw),
  };
}

function upgradeReport(raw: Record<string, unknown>): UpgradeReport {
  onlyKeys(
    raw,
    "type schema report_id source source_version target model boot_firmware_before result reason",
  );
  if (raw["schema"] !== 1) bad("schema");
  const result = oneOf(raw, "result", ["finished", "failed"]);
  if (result === "finished" && raw["reason"] !== undefined) bad("reason");
  if (result === "failed" && raw["reason"] === undefined) bad("reason");
  return {
    type: "upgrade",
    schema: 1,
    report_id: text(raw, "report_id", REPORT_ID),
    source: oneOf(raw, "source", UPGRADE_SOURCES),
    source_version: text(raw, "source_version", UPGRADE_SOURCE_VERSION),
    target: oneOf(raw, "target", UPGRADE_TARGETS),
    model: text(raw, "model", UPGRADE_MODEL),
    boot_firmware_before: text(raw, "boot_firmware_before", APPLE),
    result,
    ...(result === "failed" ? { reason: oneOf(raw, "reason", UPGRADE_REASONS) } : {}),
  };
}

function stubUpgradeReport(raw: Record<string, unknown>): StubUpgradeReport {
  onlyKeys(
    raw,
    "type schema report_id model boot_firmware_before target policy_mode result reason",
  );
  if (raw["schema"] !== 1) bad("schema");
  const result = oneOf(raw, "result", ["finished", "failed"]);
  if (result === "finished" && raw["reason"] !== undefined) bad("reason");
  if (result === "failed" && raw["reason"] === undefined) bad("reason");
  return {
    type: "stub_upgrade",
    schema: 1,
    report_id: text(raw, "report_id", REPORT_ID),
    model: text(raw, "model", UPGRADE_MODEL),
    boot_firmware_before: text(raw, "boot_firmware_before", APPLE),
    target: text(raw, "target", APPLE),
    policy_mode: oneOf(raw, "policy_mode", STUB_POLICY_MODES),
    result,
    ...(result === "failed" ? { reason: oneOf(raw, "reason", STUB_UPGRADE_REASONS) } : {}),
  };
}

/** Every field is an allowlist or a tight pattern; anything else is refused whole. */
export function validateReport(raw: unknown): Report {
  if (!isObject(raw)) bad("report");
  switch (raw["type"]) {
    case "install": return installReport(raw);
    case "firstboot": return firstBootReport(raw);
    case "error": return errorReport(raw);
    case "upgrade": return upgradeReport(raw);
    case "stub_upgrade": return stubUpgradeReport(raw);
    default: return bad("type");
  }
}

const systemKey = (r: System) => `${r.chip}|${r.distro}|${r.desktop}`;

/** The counters one report adds to: [bucket, dim, value]. */
export function countersFor(report: Report, now: Date): Array<[string, string, string]> {
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const monthly = (prefix: string, values: Record<string, string | number | undefined>) =>
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([dim, value]): [string, string, string] => [month, `${prefix}.${dim}`, String(value)]);

  if (report.type === "error") {
    return monthly("error", {
      step: report.step, system: systemKey(report), channel: report.channel, stage2: report.stage2,
    });
  }
  if (report.type === "upgrade") {
    return [
      [day, "upgrade.result", report.result],
      ...monthly(`upgrade.${report.result}`, {
        source: report.source,
        source_version: `${report.source}|${report.source_version}`,
        target: report.target,
        model: report.model,
        boot_firmware_before: report.boot_firmware_before,
        reason: report.reason,
      }),
    ];
  }
  if (report.type === "stub_upgrade") {
    return [
      [day, "stub_upgrade.result", report.result],
      ...monthly(`stub_upgrade.${report.result}`, {
        model: report.model,
        boot_firmware_before: report.boot_firmware_before,
        target: report.target,
        policy_mode: report.policy_mode,
        reason: report.reason,
      }),
    ];
  }
  if (report.type === "firstboot") {
    const { stage1, stage2, uboot } = report;
    return [
      ...monthly("boot", {
        result: report.result, system: systemKey(report), model: report.model, channel: report.channel,
        encrypted: String(report.encrypted), stage1, stage2, uboot,
        boot_set: `${stage1}|${stage2}|${uboot}`, stub_firmware: report.stub_firmware,
        system_firmware: report.system_firmware, seconds: report.seconds,
        failed_units: report.failed_units,
      }),
      ...report.setup_failures.map((step): [string, string, string] => [month, "boot.setup_failure", step]),
    ];
  }
  const o = report.outcome;
  // A boot loader update is not an install, so it stays out of the totals.
  if (report.mode === "boot_update") return monthly(o, { mode: report.mode });
  return [
    [day, "outcome", o],
    ...monthly(o, {
      system: systemKey(report), model: report.model, mode: report.mode,
      encrypted: String(report.encrypted), channel: report.channel, macos: report.macos,
      installer: report.installer, release: report.release, disk_gb: report.disk_gb,
      seconds: report.seconds, phase: report.failed_phase, reason: report.failed_reason,
    }),
    ...monthly(`${o}.phase_seconds`, report.phase_seconds),
  ];
}

function database(env: Env): D1Database {
  if (!env.REPORTS_DB) {
    throw new HttpError(503, "reports_disabled", "Statistics are not configured");
  }
  return env.REPORTS_DB;
}

/**
 * Adds a report to the counters and forgets it. The batch is one transaction:
 * a repeated ID breaks the primary key and rolls back every counter with it.
 */
export async function recordReport(
  report: Report,
  env: Env,
  now = new Date(),
): Promise<"counted" | "duplicate"> {
  const db = database(env);
  const add = db.prepare(
    "INSERT INTO report_counts (bucket, dim, value, n) VALUES (?1, ?2, ?3, 1) " +
      "ON CONFLICT (bucket, dim, value) DO UPDATE SET n = n + 1",
  );
  try {
    await db.batch([
      db
        .prepare("INSERT INTO report_seen (report_id, day) VALUES (?1, ?2)")
        .bind(report.report_id, now.toISOString().slice(0, 10)),
      ...countersFor(report, now).map((row) => add.bind(...row)),
    ]);
  } catch (err) {
    if (/UNIQUE constraint failed: report_seen/.test(String(err))) return "duplicate";
    throw err;
  }
  return "counted";
}

export async function forgetReportIds(env: Env, now = new Date()): Promise<void> {
  if (!env.REPORTS_DB) return;
  const cutoff = new Date(now.getTime() - SEEN_DAYS * 86_400_000).toISOString().slice(0, 10);
  await env.REPORTS_DB.prepare("DELETE FROM report_seen WHERE day < ?1").bind(cutoff).run();
}

export interface PublicCount {
  value: string;
  count: number;
}

export interface PublicStats {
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
  /** `family|distro|desktop`, where M4, M4 Pro and M4 Max are one family. */
  by_system: PublicCount[];
  by_channel: PublicCount[];
  by_mode: PublicCount[];
  by_encryption: PublicCount[];
  by_macos: PublicCount[];
  failed_phases: PublicCount[];
  daily: Array<{ date: string; installs: number; failed: number }>;
  first_boot: {
    reports: number;
    reached_rate: number | null;
    median_seconds: number | null;
    clean_rate: number | null;
    by_stage1: PublicCount[];
    by_stage2: PublicCount[];
    by_uboot: PublicCount[];
    /** `stage1|stage2|uboot` */
    by_boot_set: PublicCount[];
    by_stub_firmware: PublicCount[];
    by_system_firmware: PublicCount[];
    setup_errors: PublicCount[];
  };
  upgrades: {
    finished: number;
    failed: number;
    success_rate: number | null;
    by_source: PublicCount[];
    by_target: PublicCount[];
    by_model: PublicCount[];
    by_boot_firmware_before: PublicCount[];
  };
  stub_upgrades: {
    finished: number;
    failed: number;
    success_rate: number | null;
    by_model: PublicCount[];
    by_boot_firmware_before: PublicCount[];
    by_target: PublicCount[];
    by_policy_mode: PublicCount[];
  };
}

/** Largest first, with every group under the minimum merged into "other". */
export function publicGroups(counts: Map<string, number>, minimum = MIN_PUBLIC_GROUP): PublicCount[] {
  let other = 0;
  const out: PublicCount[] = [];
  for (const [value, count] of counts) {
    if (count < minimum) other += count;
    else out.push({ value, count });
  }
  out.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  if (other > 0) out.push({ value: "other", count: other });
  return out;
}

export function histogramMedian(histogram: Map<string, number>, minimum = MIN_PUBLIC_SAMPLE): number | null {
  const rows = [...histogram].map(([v, n]) => [Number(v), n] as const).sort((a, b) => a[0] - b[0]);
  const total = rows.reduce((sum, [, n]) => sum + n, 0);
  if (total === 0 || total < minimum) return null;
  let seen = 0;
  for (const [value, n] of rows) {
    seen += n;
    if (seen * 2 >= total) return value;
  }
  return null;
}

const PUBLIC_DIMS = [
  "outcome", "failed.phase",
  ...["system", "model", "mode", "encrypted", "channel", "macos", "seconds"].map((d) => `completed.${d}`),
  ...["result", "stage1", "stage2", "uboot", "boot_set", "stub_firmware", "system_firmware", "seconds",
    "failed_units"].map((d) => `boot.${d}`),
  "error.step",
  "upgrade.result",
  ...["source", "target", "model", "boot_firmware_before"].map((d) => `upgrade.finished.${d}`),
  "stub_upgrade.result",
  ...["model", "boot_firmware_before", "target", "policy_mode"].map((d) => `stub_upgrade.finished.${d}`),
];

const total = (counts: Map<string, number>) => [...counts.values()].reduce((sum, n) => sum + n, 0);

/** The smallest group and the smallest sample for a rate that are shown. */
interface Minimums { group: number; sample: number }
const PUBLIC: Minimums = { group: MIN_PUBLIC_GROUP, sample: MIN_PUBLIC_SAMPLE };
const LIVE: Minimums = { group: 1, sample: 1 };

/** More counters for developers: what fails where, and on which build. */
const LIVE_DIMS = [
  "failed.reason", "failed.system", "failed.model", "failed.channel", "failed.macos", "failed.mode",
  "completed.installer", "failed.installer", "completed.release", "failed.release",
  "boot.system", "boot.channel", "boot.failed_units", "boot.setup_failure",
  "error.system", "error.channel", "error.stage2",
  "upgrade.finished.source_version",
  ...["source", "source_version", "target", "model", "boot_firmware_before", "reason"].map(
    (d) => `upgrade.failed.${d}`,
  ),
  ...["model", "boot_firmware_before", "target", "policy_mode", "reason"].map(
    (d) => `stub_upgrade.failed.${d}`,
  ),
];

/** Counts added up under a new key. */
function regroup(counts: Map<string, number>, name: (key: string) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [key, n] of counts) {
    const group = name(key);
    out.set(group, (out.get(group) ?? 0) + n);
  }
  return out;
}

/** Current totals. Only ever published through publishStats. */
export async function computePublicStats(env: Env, now = new Date()): Promise<PublicStats> {
  const { totals, daily } = await countRows(env, now, PUBLIC_DIMS);
  return summarize(totals, daily, now);
}

export interface LiveStats extends PublicStats {
  details: Record<string, PublicCount[]>;
}

/** Totals up to this moment, with small groups. For signed-in developers only. */
export async function computeLiveStats(env: Env, now = new Date()): Promise<LiveStats> {
  const { totals, daily } = await countRows(env, now, [...PUBLIC_DIMS, ...LIVE_DIMS]);
  const details = LIVE_DIMS.map((dim): [string, PublicCount[]] => [
    dim,
    publicGroups(new Map(totals.filter((row) => row.dim === dim).map((row) => [row.value, row.n])), LIVE.group),
  ]);
  return { ...summarize(totals, daily, now, LIVE), details: Object.fromEntries(details) };
}

async function countRows(env: Env, now: Date, dims: string[]) {
  const db = database(env);
  const cutoff = new Date(now.getTime() - (DAILY_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  const [totals, daily] = await db.batch<CountRow>([
    db.prepare(
      "SELECT dim, value, SUM(n) AS n, MIN(bucket) AS since FROM report_counts " +
        `WHERE dim IN (${dims.map((d) => `'${d}'`).join(", ")}) GROUP BY dim, value`,
    ),
    db
      .prepare(
        "SELECT bucket AS since, dim, value, n FROM report_counts " +
          "WHERE dim = 'outcome' AND bucket >= ?1 ORDER BY bucket",
      )
      .bind(cutoff),
  ]);

  return { totals: totals!.results, daily: daily!.results };
}

type CountRow = { dim: string; value: string; n: number; since: string };

function summarize(totals: CountRow[], daily: CountRow[], now: Date, minimum = PUBLIC): PublicStats {
  const groups = (counts: Map<string, number>) => publicGroups(counts, minimum.group);
  const median = (counts: Map<string, number>) => histogramMedian(counts, minimum.sample);
  const rate = (part: number, whole: number) =>
    whole >= minimum.sample ? Number((part / whole).toFixed(3)) : null;
  const dims = new Map<string, Map<string, number>>();
  let since: string | null = null;
  for (const row of totals) {
    if (!dims.has(row.dim)) dims.set(row.dim, new Map());
    dims.get(row.dim)!.set(row.value, row.n);
    if (row.dim === "outcome" && (since === null || row.since < since)) since = row.since;
  }
  const dim = (name: string) => dims.get(name) ?? new Map<string, number>();

  const days = new Map<string, { date: string; installs: number; failed: number }>();
  for (const row of daily) {
    const entry = days.get(row.since) ?? { date: row.since, installs: 0, failed: 0 };
    entry[row.value === "completed" ? "installs" : "failed"] = row.n;
    days.set(row.since, entry);
  }

  const installs = dim("outcome").get("completed") ?? 0;
  const failed = dim("outcome").get("failed") ?? 0;
  const installSeconds = median(dim("completed.seconds"));
  const systems = dim("completed.system");
  const results = dim("boot.result");
  const boots = total(results);
  const upgradesFinished = dim("upgrade.result").get("finished") ?? 0;
  const upgradesFailed = dim("upgrade.result").get("failed") ?? 0;
  const stubUpgradesFinished = dim("stub_upgrade.result").get("finished") ?? 0;
  const stubUpgradesFailed = dim("stub_upgrade.result").get("failed") ?? 0;
  return {
    ok: true,
    generated_at: now.toISOString(),
    since,
    installs,
    failed,
    success_rate: rate(installs, installs + failed),
    median_minutes: installSeconds === null ? null : Math.round(installSeconds / 60),
    by_chip: groups(regroup(systems, (key) => key.split("|")[0]!)),
    by_model: groups(dim("completed.model")),
    by_distro: groups(regroup(systems, (key) => key.split("|")[1]!)),
    by_desktop: groups(regroup(systems, (key) => key.split("|")[2]!)),
    by_system: groups(regroup(systems, (key) => key.replace(/ [^|]*/, ""))),
    by_channel: groups(dim("completed.channel")),
    by_mode: groups(dim("completed.mode")),
    by_encryption: groups(dim("completed.encrypted")),
    by_macos: groups(dim("completed.macos")),
    failed_phases: groups(dim("failed.phase")),
    daily: [...days.values()],
    first_boot: {
      reports: boots,
      reached_rate: rate(boots - (results.get("failed") ?? 0), boots),
      median_seconds: median(dim("boot.seconds")),
      clean_rate: rate(dim("boot.failed_units").get("0") ?? 0, boots),
      by_stage1: groups(dim("boot.stage1")),
      by_stage2: groups(dim("boot.stage2")),
      by_uboot: groups(dim("boot.uboot")),
      by_boot_set: groups(dim("boot.boot_set")),
      by_stub_firmware: groups(dim("boot.stub_firmware")),
      by_system_firmware: groups(dim("boot.system_firmware")),
      setup_errors: groups(dim("error.step")),
    },
    upgrades: {
      finished: upgradesFinished,
      failed: upgradesFailed,
      success_rate: rate(upgradesFinished, upgradesFinished + upgradesFailed),
      by_source: groups(dim("upgrade.finished.source")),
      by_target: groups(dim("upgrade.finished.target")),
      by_model: groups(dim("upgrade.finished.model")),
      by_boot_firmware_before: groups(dim("upgrade.finished.boot_firmware_before")),
    },
    stub_upgrades: {
      finished: stubUpgradesFinished,
      failed: stubUpgradesFailed,
      success_rate: rate(stubUpgradesFinished, stubUpgradesFinished + stubUpgradesFailed),
      by_model: groups(dim("stub_upgrade.finished.model")),
      by_boot_firmware_before: groups(dim("stub_upgrade.finished.boot_firmware_before")),
      by_target: groups(dim("stub_upgrade.finished.target")),
      by_policy_mode: groups(dim("stub_upgrade.finished.policy_mode")),
    },
  };
}

/**
 * Publishes new totals, from the daily schedule. If they followed every
 * report, comparing two copies would show what one person installed. So each
 * section also waits until it covers at least MIN_PUBLIC_GROUP new reports.
 */
export async function publishStats(env: Env, now = new Date()): Promise<void> {
  if (!env.REPORTS_DB) return;
  const { first_boot, upgrades, stub_upgrades, ...installs } = await computePublicStats(env, now);
  const upsert = env.REPORTS_DB.prepare(
    "INSERT INTO report_public (section, reports, published_at, body) VALUES (?1, ?2, ?3, ?4) " +
      "ON CONFLICT (section) DO UPDATE SET reports = excluded.reports, " +
      "published_at = excluded.published_at, body = excluded.body " +
      `WHERE excluded.reports >= report_public.reports + ${MIN_PUBLIC_GROUP}`,
  );
  const sections: Array<[string, number, object]> = [
    ["installs", installs.installs + installs.failed, installs],
    ["first_boot", first_boot.reports, first_boot],
    ["upgrades", upgrades.finished + upgrades.failed, upgrades],
    ["stub_upgrades", stub_upgrades.finished + stub_upgrades.failed, stub_upgrades],
  ];
  const ready = sections
    .filter(([, reports]) => reports >= MIN_PUBLIC_GROUP)
    .map(([name, reports, body]) => upsert.bind(name, reports, now.toISOString(), JSON.stringify(body)));
  if (ready.length > 0) await env.REPORTS_DB.batch(ready);
}

/** The totals as last published, or empty ones before that. */
export async function publishedStats(env: Env, now = new Date()): Promise<PublicStats> {
  const { results } = await database(env)
    .prepare("SELECT section, body FROM report_public")
    .run<{ section: string; body: string }>();
  const body = (section: string) =>
    JSON.parse(results.find((row) => row.section === section)?.body ?? "{}") as object;
  const empty = summarize([], [], now);
  return {
    ...empty,
    ...body("installs"),
    first_boot: { ...empty.first_boot, ...body("first_boot") },
    upgrades: { ...empty.upgrades, ...body("upgrades") },
    stub_upgrades: { ...empty.stub_upgrades, ...body("stub_upgrades") },
  };
}

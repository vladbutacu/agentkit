import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installPaths, isTool, type InstallPaths, type Tool } from "./tool-paths.mts";
import { assertVaultToolRemovalSafe, readVaultProfiles, vaultEvidence, vaultOwnerConflict } from "../../src/installer/vault-profile.mts";
import { ReportableError } from "../../src/installer/files.mts";
import { vaultProjectionSignature } from "../../src/installer/vault-rollback.mts";
import { isRecord } from "./value.mts";

export type VaultChoice = { tool: Tool; enabled: boolean; dream?: "none" | "codex" | "claude" };
export type InstallerChoice = { tool: Tool; action: "install" | "repair" | "remove" | "delivery"; value?: "native" | "links" };
export type ControlChoice = VaultChoice | InstallerChoice;
type Context = { state: string; revision: (choice: ControlChoice) => string; profiles?: (tools: string[], legacy: string[]) => Record<string, boolean | undefined>; removalSafe?: (tool: Tool) => void };
type Plan = { id: string; choice: ControlChoice; revision: string; expiresAt: number; warnings?: string[] };
type VaultPlan = Omit<Plan, "choice"> & { choice: VaultChoice };
type InstallerPlan = Omit<Plan, "choice"> & { choice: InstallerChoice; sharedScope?: "kiro" };
type Job = { id: string; status: "queued" | "running" | "succeeded" | "failed"; outcome?: "stale" | "partial" | "interrupted"; message?: string };
type Outcome = { verified: boolean; changed: boolean };

const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validity = 10 * 60_000;

export class VaultJobError extends Error {
  readonly dreamRequired: boolean;

  constructor(message: string, dreamRequired = false) {
    super(message);
    this.dreamRequired = dreamRequired;
  }
}

export function vaultJobContext(repo: string, state?: string, paths = installPaths(repo)): Context {
  const local = { ...paths, state: state ?? paths.state };
  return {
    state: local.state,
    removalSafe: (tool) => assertVaultToolRemovalSafe(local, tool),
    revision: (choice) => "action" in choice ? actionRevision(local, choice) : vaultRevision(local, choice),
    profiles: (keys, legacy) => {
      const tools = keys.filter(isTool);
      return readVaultProfiles(local.state, tools, legacy, vaultEvidence(local, tools));
    },
  };
}

function actionRevision(paths: InstallPaths, choice: InstallerChoice): string {
  const hash = createHash("sha256");
  const home = paths.tools[choice.tool as keyof typeof paths.tools];
  hash.update(vaultProjectionSignature(join(home, "skills", "vault")) ?? "missing-vault");
  const watched = [join(paths.repo, ".codex-plugin", "plugin.json"),
    ...["installation.json", "delivery.json", "plugins.json", "vault-profiles.json", "checkouts.json"].map((name) => join(paths.state, name)),
    join(home, "config.toml"), join(home, "settings.json"), join(home, "skills")];
  for (const path of watched) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    hash.update(JSON.stringify([path, stat?.dev, stat?.ino, stat?.size, stat?.mtimeMs, stat?.ctimeMs]));
  }
  return hash.digest("hex");
}

function vaultRevision(paths: InstallPaths, choice: VaultChoice): string {
  const home = paths.tools[choice.tool as keyof typeof paths.tools];
  const stateFiles = ["installation.json", "delivery.json", "plugins.json", "vault-profiles.json", "dream.json", "dream-schedule.json", "dream-runner.json"];
  const hostFiles = choice.tool === "codex" ? ["config.toml", "AGENTS.md"]
    : choice.tool === "claude" ? ["settings.json", "CLAUDE.md"]
    : choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi" ? ["AGENTS.md"] : choice.tool === "crew" ? ["config.json"] : [];
  const watched = [
    join(paths.repo, ".codex-plugin", "plugin.json"),
    ...stateFiles.map((name) => join(paths.state, name)),
    ...hostFiles.map((name) => join(home, name)),
    join(home, "skills", "vault"),
    join(home, "skills", "vault", ".agentkit-source"),
  ];
  const hash = createHash("sha256");
  hash.update(vaultProjectionSignature(join(home, "skills", "vault")) ?? "missing-vault");
  for (const path of watched) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    hash.update(JSON.stringify([path, stat?.dev, stat?.ino, stat?.size, stat?.mtimeMs, stat?.ctimeMs]));
  }
  return hash.digest("hex");
}

export function parseVaultChoice(value: unknown): VaultChoice | undefined {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== "tool" && key !== "enabled" && key !== "dream")) return;
  const { tool, enabled, dream } = value;
  if (!isTool(tool) || typeof enabled !== "boolean") return;
  if (dream !== undefined && dream !== "none" && dream !== "codex" && dream !== "claude") return;
  return { tool, enabled, ...(dream === undefined ? {} : { dream }) };
}

export function parseInstallerChoice(value: unknown): InstallerChoice | undefined {
  if (!isRecord(value) || Object.keys(value).some((key) => !["tool", "action", "value"].includes(key))) return;
  const { tool, action, value: delivery } = value;
  if (!isTool(tool) || !["install", "repair", "remove", "delivery"].includes(String(action))) return;
  if (action === "delivery") {
    if (delivery !== "native" && delivery !== "links") return;
    return { tool, action, value: delivery };
  }
  if (delivery !== undefined) return;
  return { tool, action: action as InstallerChoice["action"] };
}

export function parseControlChoice(value: unknown): ControlChoice | undefined {
  return parseVaultChoice(value) ?? parseInstallerChoice(value);
}

function readRecord(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > 64 * 1024) return;
  const record: unknown = JSON.parse(readFileSync(path, "utf8"));
  return isRecord(record) ? record : undefined;
}

function controlDirectory(context: Context, create: boolean) {
  const directory = join(context.state, "control");
  if (create) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory() || (process.platform !== "win32" && (stat.mode & 0o077))) throw new Error("Agentkit Control state is not private.");
  return directory;
}

function file(context: Context, id: string, type: "plan" | "job", create = false) {
  if (!validId.test(id)) throw new VaultJobError("Invalid operation ID.");
  const directory = controlDirectory(context, create);
  return directory ? join(directory, `${id}.${type}.json`) : undefined;
}

function planFor(context: Context, id: string): Plan | undefined {
  const path = file(context, id, "plan");
  if (!path) return;
  const record = readRecord(path);
  const choice = parseControlChoice(record?.choice);
  if (!choice || typeof record?.revision !== "string" || typeof record.expiresAt !== "number") return;
  return { id, choice, revision: record.revision, expiresAt: record.expiresAt };
}

export function createVaultPlan(context: Context, choice: VaultChoice): VaultPlan {
  if (choice.tool === "kiro-cli" || choice.tool === "kiro-ide") {
    throw new VaultJobError("Kiro CLI and Kiro IDE share Agentkit's skill root. Change both together through setup.");
  }
  const receipt = readRecord(join(context.state, "delivery.json"));
  if (receipt?.complete === false || !isRecord(receipt?.resolved) ||
    !["links", "plugin"].includes(String(receipt.resolved[choice.tool]))) throw new VaultJobError("This tool has no verified Agentkit enrollment.");
  const dream = readRecord(join(context.state, "dream.json"));
  const schedule = readRecord(join(context.state, "dream-schedule.json"))?.config;
  const runner = isRecord(schedule) && typeof schedule.runner === "string" ? schedule.runner : dream?.runner;
  const profiles = readRecord(join(context.state, "vault-profiles.json"))?.tools;
  const selection = readRecord(join(context.state, "plugins.json"))?.selected;
  const legacy = Array.isArray(selection) ? selection.filter((item): item is string => typeof item === "string") : [];
  const effective = context.profiles?.(Object.keys(receipt.resolved), legacy);
  const configured = (tool: string) => {
    const explicit = effective?.[tool] ?? (isRecord(profiles) ? profiles[tool] : undefined);
    return explicit === true || (explicit !== false && legacy.includes("obsidian"));
  };
  if (choice.enabled) {
    const owners = Object.fromEntries(Object.keys(receipt.resolved).filter(isTool).map(tool => [tool, configured(tool)]));
    const conflict = vaultOwnerConflict(owners, choice.tool);
    if (conflict) throw new VaultJobError(conflict);
  }
  const relevant = !choice.enabled && typeof runner === "string" && runner !== "none" &&
    (runner === choice.tool || !Object.keys(receipt.resolved).some((tool) => tool !== choice.tool && configured(tool)));
  if (relevant) {
    if (!choice.dream || choice.dream === choice.tool) throw new VaultJobError("Choose what happens to the nightly dream.", true);
    if (choice.dream !== "none" && (!receipt.resolved[choice.dream] || !configured(choice.dream))) {
      throw new VaultJobError("Choose a runner with Vault enabled.", true);
    }
  }
  const plan = { id: randomUUID(), choice, revision: context.revision(choice), expiresAt: Date.now() + validity };
  writeFileSync(file(context, plan.id, "plan", true)!, JSON.stringify(plan), { flag: "wx", mode: 0o600 });
  return plan;
}

export function createInstallerPlan(context: Context, choice: InstallerChoice): InstallerPlan {
  const receipt = readRecord(join(context.state, "delivery.json"));
  const resolved = isRecord(receipt?.resolved) ? receipt.resolved : {};
  const enrolled = ["plugin", "links"].includes(String(resolved[choice.tool])) && receipt?.complete !== false;
  if (choice.action === "install" && enrolled) throw new VaultJobError("This tool is already enrolled. Choose repair or delivery.");
  if (choice.action !== "install" && !enrolled) throw new VaultJobError("This tool has no verified Agentkit enrollment.");
  if (choice.tool === "kiro-cli" && resolved["kiro-ide"] || choice.tool === "kiro-ide" && resolved["kiro-cli"]) {
    throw new VaultJobError("Kiro CLI and Kiro IDE share Agentkit's skill root. Update both together through setup.");
  }
  if (choice.action === "delivery" && choice.value === "native" && !["codex", "claude", "cursor"].includes(choice.tool)) {
    throw new VaultJobError(`Native Agentkit delivery is not supported for ${choice.tool}.`);
  }
  const warnings = choice.tool === "kiro-cli" || choice.tool === "kiro-ide"
    ? ["Kiro CLI and Kiro IDE discover Agentkit skills from the same directory. This change can affect both."] : undefined;
  if (choice.action === "remove") {
    if (choice.tool === "codex" || choice.tool === "claude" || choice.tool === "cursor" || choice.tool === "crew" ||
        choice.tool === "kilo" || choice.tool === "opencode" || choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi") {
      context.removalSafe?.(choice.tool);
    }
  }
  const plan = { id: randomUUID(), choice, revision: context.revision(choice), expiresAt: Date.now() + validity,
    ...(warnings ? { warnings, sharedScope: "kiro" as const } : {}) };
  writeFileSync(file(context, plan.id, "plan", true)!, JSON.stringify(plan), { flag: "wx", mode: 0o600 });
  return plan;
}

export function acceptVaultPlan(context: Context, id: string, revision: string): Job {
  const plan = planFor(context, id);
  if (!plan || plan.expiresAt <= Date.now() || plan.revision !== revision || plan.revision !== context.revision(plan.choice)) {
    throw new VaultJobError("This plan expired or the installation changed. Review a new plan.");
  }
  const job = { id, status: "queued" } satisfies Job;
  try {
    writeFileSync(file(context, id, "job", true)!, JSON.stringify({ ...job, updatedAt: Date.now() }), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new VaultJobError("This plan was already accepted.");
    throw error;
  }
  return job;
}

function workerAlive(pid: unknown) {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readVaultJob(context: Context, id: string): Job | undefined {
  const path = file(context, id, "job");
  const job = path ? readRecord(path) : undefined;
  if (!job || !["queued", "running", "succeeded", "failed"].includes(String(job.status))) return;
  if (job.status === "running" && !workerAlive(job.pid)) return { id, status: "failed", outcome: "interrupted" };
  if (job.status === "queued" && typeof job.updatedAt === "number" && job.updatedAt + validity <= Date.now()) {
    return { id, status: "failed", outcome: "interrupted" };
  }
  return {
    id, status: job.status as Job["status"],
    ...(typeof job.message === "string" ? { message: job.message } : {}),
    ...(job.outcome === "stale" || job.outcome === "partial" || job.outcome === "interrupted" ? { outcome: job.outcome } : {}),
  };
}

// Windows refuses to rename over a file another process has open, and Control reads the job file while it polls.
const heldOpen = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Renames `pending` over `path`, retrying for up to `waitMs` while a reader holds the target open. */
export function replaceJobFile(pending: string, path: string, rename: (from: string, to: string) => void = renameSync, waitMs = 2_000): void {
  const deadline = Date.now() + waitMs;
  for (let renamed = false; !renamed;) {
    try {
      rename(pending, path);
      renamed = true;
    } catch (error) {
      if (!heldOpen.has(String((error as NodeJS.ErrnoException).code)) || Date.now() >= deadline) {
        rmSync(pending, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

function saveJob(context: Context, job: Job) {
  const path = file(context, job.id, "job", true)!;
  const pending = `${path}.${randomUUID()}.tmp`;
  writeFileSync(pending, JSON.stringify({ ...job, updatedAt: Date.now(), ...(job.status === "running" ? { pid: process.pid } : {}) }), { flag: "wx", mode: 0o600 });
  replaceJobFile(pending, path);
}

export function failQueuedVaultJob(context: Context, id: string, message?: string): void {
  if (readVaultJob(context, id)?.status === "queued") saveJob(context, { id, status: "failed", outcome: "interrupted", message });
}

export async function runVaultJob(context: Context, id: string, apply: (choice: ControlChoice) => Promise<Outcome> | Outcome) {
  const job = readVaultJob(context, id);
  if (job?.status !== "queued") return job;
  const plan = planFor(context, id);
  if (!plan || plan.revision !== context.revision(plan.choice)) {
    const failed = { id, status: "failed", outcome: "stale" } satisfies Job;
    saveJob(context, failed);
    return failed;
  }
  saveJob(context, { id, status: "running" });
  let finished: Job;
  try {
    const result = await apply(plan.choice);
    finished = result.verified
      ? { id, status: "succeeded" } as const
      : { id, status: "failed", outcome: "partial" } as const;
  } catch (error) {
    const failed = { id, status: "failed", outcome: "partial",
      ...(error instanceof ReportableError ? { message: error.message } : {}) } satisfies Job;
    saveJob(context, failed);
    return failed;
  }
  // Saved outside the try: a failure to record the result must not report an applied change as failed.
  saveJob(context, finished);
  return finished;
}

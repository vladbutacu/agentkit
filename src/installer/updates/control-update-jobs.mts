import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { readInstallationInventory } from "../../../hooks/telemetry/inventory.mts";
import { controlLaunchError } from "../../../hooks/runtime/process.mts";
import { isRecord } from "../../../hooks/runtime/value.mts";
import { controlServiceAction } from "../control-service.mts";
import { dispatchControlWorker } from "../control-worker-dispatch.mts";
import { installPaths, isTool, profileEnvironment, type Tool } from "../paths.mts";
import {
  checkControlReleases, controlInstalledVersion, readControlRecord, readControlReleases, writeControlRecord,
  type ControlReleaseContext, type ControlReleases,
} from "./control-releases.mts";
import { version } from "./releases.mts";
import { acquireWriterLock } from "./writer-lock.mts";

type ToolState = { id: Tool; name: string; version: string | null };
type ToolResult = ToolState & { state: string; observed: string | null };
type Plan = { id: string; version: string; tools: ToolState[]; warnings: string[] };
type StoredPlan = Plan & { expiresAt: number; context: ControlReleaseContext; baseline: string; installed: string };
export type ControlUpdateJob = {
  id: string;
  version: string;
  status: "queued" | "running" | "done" | "failed";
  installed: string;
  tools: Tool[];
  baseline: string;
  updatedAt: number;
  message?: string;
  results?: ToolResult[];
  pid?: number;
  background?: boolean;
};

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const jobFile = "control-release-update.json";
const lifetime = 2 * 60 * 1_000;
const plans = new Map<string, StoredPlan>();
const names: Record<Tool, string> = {
  codex: "Codex", claude: "Claude Code", cursor: "Cursor", crew: "Kiro Crew",
  "kiro-cli": "Kiro CLI", "kiro-ide": "Kiro IDE", kilo: "Kilo", opencode: "OpenCode", vibe: "Vibe", freehand: "Freehand", pi: "Pi",
};

function enrolledTools(context: ControlReleaseContext) {
  return readInstallationInventory(context).tools.filter(tool => tool.enrolled);
}

export function controlUpdateBaseline(context: ControlReleaseContext) {
  const projection = enrolledTools(context).map(tool => [tool.id, tool.delivery, tool.version, tool.features]);
  return createHash("sha256").update(JSON.stringify([controlInstalledVersion(context.repo), projection])).digest("hex");
}

export function controlUpdateResults(context: ControlReleaseContext): ToolResult[] {
  return enrolledTools(context).map(tool => ({
    id: tool.id, name: names[tool.id], state: tool.status,
    version: tool.version?.value ?? null, observed: tool.runningVersion?.value ?? null,
  }));
}

export function readControlUpdateJob(context: ControlReleaseContext, id?: string): ControlUpdateJob | undefined {
  const data = readControlRecord(join(context.state, jobFile));
  if (data.repo !== context.repo || typeof data.id !== "string" || !uuid.test(data.id) || id !== undefined && data.id !== id ||
      typeof data.version !== "string" || !version(data.version) || typeof data.installed !== "string" || !version(data.installed) ||
      typeof data.baseline !== "string" || !/^[a-f0-9]{64}$/.test(data.baseline) ||
      !Array.isArray(data.tools) || !data.tools.every(isTool) || typeof data.updatedAt !== "number" ||
      data.status !== "queued" && data.status !== "running" && data.status !== "done" && data.status !== "failed") return;
  const job: ControlUpdateJob = {
    id: data.id, version: data.version, installed: data.installed, baseline: data.baseline,
    status: data.status, tools: data.tools, updatedAt: data.updatedAt,
  };
  if (typeof data.message === "string") job.message = data.message;
  if (data.background === true) job.background = true;
  if (typeof data.pid === "number" && Number.isSafeInteger(data.pid) && data.pid > 0) job.pid = data.pid;
  if (Array.isArray(data.results)) job.results = data.results.flatMap((result: unknown) =>
    isRecord(result) && isTool(result.id) && typeof result.state === "string" &&
      (typeof result.version === "string" || result.version === null) && (typeof result.observed === "string" || result.observed === null)
      ? [{ id: result.id, name: names[result.id], state: result.state, version: result.version, observed: result.observed }] : []);
  if (job.status === "queued" && Date.now() - job.updatedAt > lifetime) {
    return { ...job, status: "failed", message: "The update worker did not start. Review the release to retry." };
  }
  if (job.status === "running" && job.pid) {
    try { process.kill(job.pid, 0); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") {
        return { ...job, status: "failed", message: "The update worker stopped. Review the release or reopen the launcher to repair Control." };
      }
    }
  }
  return job;
}

export function writeControlUpdateJob(context: ControlReleaseContext, job: ControlUpdateJob): void {
  writeControlRecord(join(context.state, jobFile), { ...job, repo: context.repo });
}

export function createControlUpdatePlan(context: ControlReleaseContext, target: string): Plan {
  const release = readControlReleases(context);
  const recent = readControlUpdateJob(context);
  const retry = recent?.status === "failed" && recent.version === target && release.installed === target;
  if (!release.installed || !retry && target !== release.latest) throw new Error("The requested Agentkit release is not available.");
  const now = Date.now();
  for (const [id, plan] of plans) if (plan.expiresAt <= now) plans.delete(id);
  if (plans.size >= 32) throw new Error("Too many pending release reviews. Try again shortly.");
  const plan: Plan = {
    id: randomUUID(), version: target,
    tools: enrolledTools(context).map(tool => ({ id: tool.id, name: names[tool.id], version: tool.version?.value ?? null })),
    warnings: [
      "Agentkit preserves your per-tool choices. Independently installed plugins stay under their host's control.",
      "Control restarts and verifies the installation. Reopen Agentkit Control from its shortcut if your session expires.",
    ],
  };
  plans.set(plan.id, { ...plan, expiresAt: now + lifetime, context, installed: release.installed, baseline: controlUpdateBaseline(context) });
  return plan;
}

export function acceptControlUpdatePlan(context: ControlReleaseContext, id: string, background = false): ControlUpdateJob {
  const plan = plans.get(id);
  if (!plan || plan.context.repo !== context.repo || plan.context.state !== context.state || plan.expiresAt <= Date.now()) {
    throw new Error("That release review is no longer valid. Review the update again.");
  }
  const lock = acquireWriterLock(context.state);
  if (!lock) throw new Error("An Agentkit change is already running.");
  try {
    const current = readControlUpdateJob(context);
    if (current?.status === "queued" || current?.status === "running") throw new Error("An Agentkit update is already running.");
    const latest = readControlReleases(context).latest;
    const retry = current?.status === "failed" && current.version === plan.version && plan.installed === plan.version;
    if (plan.baseline !== controlUpdateBaseline(context) || !retry && plan.version !== latest) {
      throw new Error("Agentkit changed after the review. Review the update again.");
    }
    const job: ControlUpdateJob = {
      id, version: plan.version, installed: plan.installed, baseline: plan.baseline,
      tools: plan.tools.map(tool => tool.id), status: "queued", updatedAt: Date.now(), ...(background ? { background } : {}),
    };
    writeControlUpdateJob(context, job);
    plans.delete(id);
    return job;
  } finally { lock.release(); }
}

function failQueuedJob(context: ControlReleaseContext, id: string, error?: NodeJS.ErrnoException): void {
  const job = readControlUpdateJob(context, id);
  if (job?.status === "queued") writeControlUpdateJob(context, {
    ...job, status: "failed", updatedAt: Date.now(),
    message: error ? controlLaunchError(error) : "The Control update worker could not start.",
  });
}

export function startControlUpdateJob(context: ControlReleaseContext, job: ControlUpdateJob): void {
  try {
    const source = join(context.repo, "hooks", "runtime", "control-update.mjs");
    if (!lstatSync(source, { throwIfNoEntry: false })?.isFile() || realpathSync(source) !== source) {
      throw new Error("The Control update worker is unavailable. Repair Agentkit Control first.");
    }
    const state = realpathSync(context.state);
    const fromRepo = relative(context.repo, state);
    if (!isAbsolute(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(".." + sep)) {
      throw new Error("The Control update state must be outside the installation.");
    }
    const root = join(state, "control-update-worker");
    mkdirSync(root, { recursive: true, mode: 0o700 });
    if (realpathSync(root) !== root) throw new Error("The Control worker directory is not a real directory.");
    const directory = mkdtempSync(join(root, "job-"));
    const worker = join(directory, "worker.mjs");
    try {
      copyFileSync(source, worker);
      const paths = { ...installPaths(context.repo), state };
      writeControlRecord(join(directory, "environment.json"), {
        XDG_STATE_HOME: dirname(state), XDG_CONFIG_HOME: paths.config, XDG_DATA_HOME: dirname(paths.data),
        CODEX_HOME: paths.tools.codex, CLAUDE_CONFIG_DIR: paths.tools.claude, ...profileEnvironment(paths),
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        ...(paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {}),
        ...(process.env.KIRO_AGENT_CONFIG_DIR ? { KIRO_AGENT_CONFIG_DIR: resolve(process.env.KIRO_AGENT_CONFIG_DIR) } : {}),
      });
      dispatchControlWorker(paths, "update", [worker, context.repo, state, job.id], { id: job.id, onError: (error) => {
        try {
          failQueuedJob(context, job.id, error);
          rmSync(directory, { force: true, recursive: true });
        } catch { /* The next status request can report a failed launch. */ }
      } });
    } catch (error) {
      rmSync(directory, { force: true, recursive: true });
      throw error;
    }
  } catch (error) {
    failQueuedJob(context, job.id);
    throw error;
  }
}

type ScheduledOperations = {
  running: (context: ControlReleaseContext) => Promise<boolean>;
  check: (context: ControlReleaseContext) => Promise<ControlReleases>;
  launch: (context: ControlReleaseContext, job: ControlUpdateJob) => void;
};

const scheduled: ScheduledOperations = {
  running: async context => Boolean((await controlServiceAction("status", {
    ...installPaths(context.repo), state: context.state,
  }))?.running),
  check: checkControlReleases,
  launch: startControlUpdateJob,
};

export async function queueScheduledControlUpdate(source: ControlReleaseContext, operations = scheduled): Promise<boolean> {
  const worker = join(source.repo, "hooks", "runtime", "control-update.mjs");
  if (!lstatSync(worker, { throwIfNoEntry: false })?.isFile()) return false;
  const context = { ...source, repo: realpathSync(source.repo) };
  if (!await operations.running(context)) return false;
  const previous = readControlUpdateJob(context);
  if (previous?.status === "queued" || previous?.status === "running") return true;
  const release = await operations.check(context);
  if (release.error) throw new Error(release.error);
  const retry = previous?.status === "failed" && previous.version === release.installed;
  const target = retry ? previous.version : release.latest;
  if (!target) return true;
  const review = createControlUpdatePlan(context, target);
  operations.launch(context, acceptControlUpdatePlan(context, review.id, true));
  return true;
}

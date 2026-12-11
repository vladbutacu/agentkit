import { spawn } from "node:child_process";
import { realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { requestServiceOpen, dashboardServiceDirectory } from "../../../hooks/telemetry/service-transport.mts";
import { isRecord } from "../../../hooks/runtime/value.mts";
import {
  controlServiceAction, controlServiceDefinition, readControlServiceSettings, setControlServiceStartup,
} from "../control-service.mts";
import { deleteControlWorkerTask } from "../control-worker-dispatch.mts";
import { recoveryDiagnostic } from "../diagnostics.mts";
import { installPaths } from "../paths.mts";
import { controlInstalledVersion, readControlRecord, type ControlReleaseContext } from "./control-releases.mts";
import { controlUpdateBaseline, controlUpdateResults, readControlUpdateJob, writeControlUpdateJob } from "./control-update-jobs.mts";
import { update } from "./update.mts";

type Runtime = {
  status: () => Promise<boolean>;
  stop: () => Promise<void>;
  start: () => Promise<void>;
  healthy: () => Promise<void>;
  reopen: () => void;
};

async function checkControlHealth(serviceState: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const url = new URL(await requestServiceOpen(serviceState));
      const credential = /^#launch-([a-f0-9]{64})$/.exec(url.hash)?.[1];
      if (!credential) throw new Error("Missing Control launch credential.");
      const options = { signal: AbortSignal.timeout(2_000), redirect: "error" as const };
      const handshake = await fetch(new URL("/api/session/exchange", url.origin), {
        ...options,
        method: "POST",
        headers: { "content-type": "application/json", origin: url.origin },
        body: JSON.stringify({ credential }),
      });
      const session: unknown = handshake.ok ? await handshake.json() : null;
      if (!isRecord(session) || typeof session.token !== "string" || !/^[a-f0-9]{64}$/.test(session.token)) {
        throw new Error("Control did not accept a new session.");
      }
      const inventory = await fetch(new URL("/api/inventory", url.origin), {
        ...options, headers: { authorization: `Bearer ${session.token}` },
      });
      await inventory.body?.cancel();
      if (inventory.ok) return;
    } catch { /* Wait for the newly registered Control service. */ }
    await delay(250);
  }
  throw new Error("Agentkit Control did not accept an authenticated connection after restart.");
}

function realRuntime(context: ControlReleaseContext): Runtime {
  const paths = { ...installPaths(context.repo), state: context.state };
  const state = process.platform === "win32" ? dashboardServiceDirectory() : join(paths.state, "dashboard-service");
  let startAtLogin: boolean | null | undefined;
  return {
    status: async () => Boolean((await controlServiceAction("status", paths))?.installed),
    stop: async () => {
      startAtLogin = (await readControlServiceSettings(paths)).startAtLogin;
      await controlServiceAction("stop", paths);
    },
    start: async () => {
      startAtLogin ??= (await readControlServiceSettings(paths)).startAtLogin;
      if (startAtLogin !== false) {
        await controlServiceAction("repair", paths);
        return;
      }
      if (process.platform === "darwin") await setControlServiceStartup(true, paths);
      try { await controlServiceAction("repair", paths); }
      finally { await setControlServiceStartup(false, paths); }
    },
    healthy: () => checkControlHealth(state),
    reopen: () => {
      const definition = controlServiceDefinition(paths);
      const child = spawn(definition.program, [definition.launcher, "--open"], {
        cwd: dirname(context.repo), detached: true, windowsHide: true, stdio: "ignore",
      });
      child.on("error", () => { /* Reopening is optional once health is verified. */ });
      child.unref();
    },
  };
}

export async function runControlUpdateJob(context: ControlReleaseContext, id: string, runtime = realRuntime(context),
  updater: typeof update = update): Promise<void> {
  const job = readControlUpdateJob(context, id);
  if (!job || job.status !== "queued") return;
  const running = { ...job, status: "running" as const, updatedAt: Date.now(), pid: process.pid };
  writeControlUpdateJob(context, running);
  let interrupted = false;
  let healthy = false;
  let entered = false;
  try {
    const installedService = await runtime.status();
    const status = await updater(context.repo, {
      automatic: true,
      state: context.state,
      loadTools: () => job.tools,
      reviewed: {
        version: job.version,
        beforeApply: async () => {
          if (controlUpdateBaseline(context) !== job.baseline) throw new Error("Agentkit changed after the review.");
          entered = true;
          if (!installedService) return;
          interrupted = true;
          await runtime.stop();
        },
        afterRefresh: async () => {
          if (!interrupted) return;
          await runtime.start();
          await runtime.healthy();
          healthy = true;
        },
      },
    });
    const installed = controlInstalledVersion(context.repo);
    if (status !== 0 && installed === job.version) {
      throw new Error(`Agentkit ${job.version} is installed, but integration setup did not finish. Retry the update.`);
    }
    if (status !== 0 || installed !== job.version) {
      throw new Error("The reviewed release was not installed.");
    }
    if (!entered && job.version !== job.installed) {
      throw new Error("Another Agentkit updater installed the reviewed release before this job started.");
    }
    if (!entered && installedService && job.version === job.installed) {
      await runtime.start();
      await runtime.healthy();
      healthy = true;
    }
    writeControlUpdateJob(context, { ...running, status: "done", updatedAt: Date.now(),
      results: controlUpdateResults(context), message: "Agentkit was updated. Check each integration for follow-up." });
    if (healthy && !job.background) runtime.reopen();
  } catch (error) {
    let restartError: unknown;
    if (interrupted && !healthy) {
      try { await runtime.start(); await runtime.healthy(); healthy = true; }
      catch (failure) { restartError = failure; }
    }
    const message = restartError === undefined
      ? recoveryDiagnostic(error)
      : `${recoveryDiagnostic(error)} Control could not restart. Use the independent repair launcher.`;
    writeControlUpdateJob(context, { ...running, status: "failed", updatedAt: Date.now(),
      results: controlUpdateResults(context), message });
    if (healthy && !job.background) runtime.reopen();
  }
}

if (import.meta.main) {
  const [repo, state, id, task, ...extra] = process.argv.slice(2);
  const windows = process.platform === "win32";
  const directory = dirname(fileURLToPath(import.meta.url));
  if (!repo || !state || !id || extra.length || (windows ? task !== id : task !== undefined) ||
      realpathSync(state) !== state || dirname(directory) !== join(state, "control-update-worker")) {
    throw new Error("Invalid Control update worker arguments.");
  }
  const environment = readControlRecord(join(directory, "environment.json"));
  for (const key of ["XDG_STATE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "VIBE_HOME", "FREEHAND_HOME", "PI_CODING_AGENT_DIR",
    "LOCALAPPDATA", "KIRO_HOME", "KIRO_AGENT_CONFIG_DIR"]) {
    const value = environment[key];
    if (typeof value === "string" && isAbsolute(value)) process.env[key] = value;
  }
  try { await runControlUpdateJob({ repo, state }, id); }
  finally {
    if (task) try { deleteControlWorkerTask("update", task); } catch { /* Retain an unverifiable foreign task. */ }
    try { rmSync(directory, { recursive: true, force: true }); } catch { /* Windows can still hold an open module file. */ }
  }
}

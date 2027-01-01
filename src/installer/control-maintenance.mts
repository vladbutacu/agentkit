import { dirname, join, resolve } from "node:path";
import { controlLaunchError } from "../../hooks/runtime/process.mts";
import { controlServiceAction, readControlServiceSettings, setControlServiceStartup } from "./control-service.mts";
import { deleteControlWorkerTask, dispatchControlWorker } from "./control-worker-dispatch.mts";
import { run } from "./installer-commands.mts";
import type { InstallPaths } from "./paths.mts";
import type { Command } from "./schedule.mts";
import { acquireWriterLock } from "./updates/writer-lock.mts";

export type ControlMaintenanceAction = "repair" | "remove";

const taskIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function maintainControlService(action: ControlMaintenanceAction, paths: InstallPaths,
  platform: NodeJS.Platform = process.platform, command: Command = run): Promise<void> {
  const lock = acquireWriterLock(paths.state);
  if (!lock) throw new Error("Wait for the other Agentkit operation to finish.");
  try {
    const status = await readControlServiceSettings(paths, platform, command);
    if (!status.installed) throw new Error("Agentkit Control does not have an owned service to maintain.");
    if (action === "remove") {
      await controlServiceAction("remove", paths, platform, command);
      return;
    }
    const disabled = status.startAtLogin === false;
    if (disabled && platform === "darwin") await setControlServiceStartup(true, paths, platform, command);
    try { await controlServiceAction("repair", paths, platform, command); }
    finally { if (disabled) await setControlServiceStartup(false, paths, platform, command); }
  } finally { lock.release(); }
}

export function deleteMaintenanceTask(id: string, command: Command = run): void {
  deleteControlWorkerTask("maintenance", id, command);
}

export function dispatchControlMaintenance(paths: InstallPaths, action: ControlMaintenanceAction,
  platform: NodeJS.Platform = process.platform, command: Command = run): void {
  const entry = join(paths.repo, "hooks", "runtime", "control-service.mjs");
  const args = [entry, "--maintenance", action, paths.state];
  dispatchControlWorker(paths, "maintenance", args, {
    platform, command, env: [`--setenv=XDG_CONFIG_HOME=${paths.config}`, `--setenv=XDG_DATA_HOME=${dirname(paths.data)}`],
    onError: error => console.error(controlLaunchError(error)),
  });
}

export function parseMaintenanceArgs(argv: readonly string[], paths: InstallPaths,
  platform: NodeJS.Platform = process.platform): { action: ControlMaintenanceAction; paths: InstallPaths; task?: string } {
  const [action, state, task, ...extra] = argv;
  if ((action !== "repair" && action !== "remove") || !state || resolve(state) !== state || extra.length ||
      (platform === "win32" ? !task || !taskIdPattern.test(task) : task !== undefined)) {
    throw new Error("Invalid Agentkit Control maintenance request.");
  }
  return { action, paths: { ...paths, state }, task };
}

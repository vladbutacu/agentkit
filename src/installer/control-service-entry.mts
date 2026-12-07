import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installPaths } from "./paths.mts";
import { controlServiceAction, type ControlServiceAction, type ControlServiceRuntime } from "./control-service.mts";
import { deleteMaintenanceTask, maintainControlService, parseMaintenanceArgs } from "./control-maintenance.mts";
import type { Command } from "./schedule.mts";

const actions = new Set<ControlServiceAction>(["install", "status", "stop", "remove", "repair"]);

export async function runControlServiceCli(argv: readonly string[], paths: ReturnType<typeof installPaths>,
  platform: NodeJS.Platform = process.platform, command?: Command,
  runtime?: ControlServiceRuntime): Promise<Awaited<ReturnType<typeof controlServiceAction>>> {
  const [action, ...extra] = argv;
  if (!action || !actions.has(action as ControlServiceAction) || extra.length) {
    throw new Error("Expected one of: install, status, stop, remove, repair.");
  }
  return controlServiceAction(action as ControlServiceAction, paths, platform, command, runtime);
}

const entry = fileURLToPath(import.meta.url);
if (import.meta.main) {
  try {
    const root = resolve(dirname(entry), "..", "..");
    const argv = process.argv.slice(2);
    const paths = installPaths(root);
    if (argv[0] === "--maintenance") {
      const request = parseMaintenanceArgs(argv.slice(1), paths);
      try { await maintainControlService(request.action, request.paths); }
      finally { if (request.task) deleteMaintenanceTask(request.task); }
    } else {
      const result = await runControlServiceCli(argv, paths);
      if (result !== undefined) process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

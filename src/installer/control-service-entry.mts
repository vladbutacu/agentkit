import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installPaths } from "./paths.mts";
import { controlServiceAction, type ControlServiceAction, type ControlServiceRuntime } from "./control-service.mts";
import { deleteMaintenanceTask, maintainControlService, parseMaintenanceArgs } from "./control-maintenance.mts";
import { errorText } from "../../hooks/runtime/value.mts";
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

/** Runs one command line; returns the text to print, if any. */
export async function runControlServiceMain(argv: readonly string[], paths: ReturnType<typeof installPaths>,
  platform: NodeJS.Platform = process.platform, command?: Command): Promise<string | undefined> {
  if (argv[0] === "--maintenance") {
    const request = parseMaintenanceArgs(argv.slice(1), paths, platform);
    try { await maintainControlService(request.action, request.paths, platform, command); }
    finally { if (request.task) deleteMaintenanceTask(request.task, command); }
    return undefined;
  }
  const result = await runControlServiceCli(argv, paths, platform, command);
  return result === undefined ? undefined : `${JSON.stringify(result)}\n`;
}

const entry = fileURLToPath(import.meta.url);
if (import.meta.main) {
  try {
    const output = await runControlServiceMain(process.argv.slice(2), installPaths(resolve(dirname(entry), "..", "..")));
    if (output !== undefined) process.stdout.write(output);
  } catch (error) {
    process.stderr.write(`${errorText(error)}\n`);
    process.exitCode = 1;
  }
}

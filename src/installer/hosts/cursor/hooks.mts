import { join, sep } from "node:path";
import { commandLine } from "../../installer-commands.mts";
import { present, readJson, type InstallerFiles, type JsonObject } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

const engineeringEvents = ["sessionStart", "beforeSubmitPrompt"];
const telemetryEvents = [...engineeringEvents, "sessionEnd", "stop", "postToolUse", "postToolUseFailure", "subagentStart", "subagentStop"];

export function syncCursorHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const path = join(paths.tools.cursor, "hooks.json");
  writer.validateNativePath(path, paths.tools.cursor);
  if (!enabled && !present(path)) return;
  const settings = readJson(path);
  if (settings.hooks !== undefined && !isRecord(settings.hooks)) throw new Error("Invalid Cursor hooks configuration");
  const hooks: JsonObject = { ...settings.hooks };
  const entry = join("hooks", "engineering", "engineering-mode.mjs");
  const recorder = join("hooks", "telemetry", "record.mjs");
  const args = ["cursor", "--agentkit-managed"];
  const command = commandLine([process.execPath, join(paths.repo, entry), ...args]);
  const record = commandLine([process.execPath, join(paths.repo, recorder), ...args]);
  const suffix = ` ${commandLine(args)}`;
  const owns = (hook: unknown) => {
    if (!isRecord(hook) || typeof hook.command !== "string" || !hook.command.endsWith(suffix)) return false;
    const executablePath = hook.command.slice(0, -suffix.length).replace(/["']$/, "");
    return [entry, recorder].some((script) => executablePath.endsWith(`${sep}${script}`));
  };
  let changed = false;

  for (const event of telemetryEvents) {
    const entries = hooks[event];
    if (entries !== undefined && !Array.isArray(entries)) throw new Error(`Invalid Cursor ${event} hooks configuration`);
    const retained = (entries ?? []).filter((hook: unknown) => !owns(hook));
    if (!enabled && retained.length === (entries?.length ?? 0)) continue;
    changed = true;
    if (enabled && engineeringEvents.includes(event)) retained.push({ command });
    if (enabled) retained.push({ command: record, timeout: 2 });
    if (retained.length) hooks[event] = retained;
    else delete hooks[event];
  }

  if (changed) writer.writeJson(path, { ...settings, version: settings.version ?? 1, hooks }, paths.tools.cursor);
}

export function syncCursorDashboard(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const target = join(paths.tools.cursor, "extensions", "vladbutacu.agentkit-dashboard-1.0.0");
  if (!enabled) {
    writer.removeOwned(target);
    return;
  }
  const source = join(paths.repo, "hooks", "cursor", "extension");
  if (!present(join(source, "package.json"))) return;
  if (present(target) && !writer.owned(target)) {
    console.log(`PENDING: Keeping the existing Cursor extension at ${target}`);
    return;
  }
  writer.syncManagedTarget(target, source);
}

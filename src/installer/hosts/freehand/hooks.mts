import { join, sep } from "node:path";
import { commandLine } from "../../installer-commands.mts";
import { present, readJson, type InstallerFiles, type JsonObject } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

// Freehand runs user hooks from `hooks` in its config.json (https://github.com/microsoft/FreeHand/blob/main/docs/config.md).
// `pre_bash` is left out: a failing hook there blocks the command, and `post_bash` carries the same data.
const events = ["on_session_start", "post_bash", "post_turn"];
const recorder = join("hooks", "telemetry", "record.mjs");
const args = ["freehand", "--agentkit-managed"];

export function syncFreehandHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const root = paths.tools.freehand;
  const path = join(root, "config.json");
  writer.validateNativePath(path, root);
  if (!enabled && !present(path)) return;
  const settings = readJson(path);
  if (settings.hooks !== undefined && !isRecord(settings.hooks)) throw new Error("Invalid Freehand hooks configuration");
  const hooks: JsonObject = { ...settings.hooks };
  const command = commandLine([process.execPath, join(paths.repo, recorder), ...args]);
  const suffix = ` ${commandLine(args)}`;
  const owns = (hook: unknown) => {
    if (!isRecord(hook) || typeof hook.command !== "string" || !hook.command.endsWith(suffix)) return false;
    return hook.command.slice(0, -suffix.length).replace(/["']$/, "").endsWith(`${sep}${recorder}`);
  };
  let changed = false;
  for (const event of events) {
    const saved = hooks[event];
    // Freehand takes one hook or a list, as a command string or an object.
    const entries: unknown[] = saved === undefined ? [] : Array.isArray(saved) ? saved : [saved];
    if (saved !== undefined && !Array.isArray(saved) && typeof saved !== "string" && !isRecord(saved)) {
      throw new Error(`Invalid Freehand ${event} hooks configuration`);
    }
    const retained = entries.filter((hook) => !owns(hook));
    if (!enabled && retained.length === entries.length) continue;
    changed = true;
    if (enabled) retained.push({ command, timeout_s: 5 });
    if (retained.length) hooks[event] = retained;
    else delete hooks[event];
  }
  if (!changed) return;
  const { hooks: _previous, ...rest } = settings;
  const next = { ...rest, ...(Object.keys(hooks).length ? { hooks } : {}) };
  // A config.json that holds nothing else was ours alone.
  if (Object.keys(next).length) writer.writeJson(path, next, root);
  else writer.removeFile(path, root);
}

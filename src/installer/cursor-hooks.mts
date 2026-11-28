import { join, sep } from "node:path";
import { commandLine } from "./engineering-wiring.mts";
import { isObject, present, readJson, type InstallerFiles, type JsonObject } from "./files.mts";
import type { InstallPaths } from "./paths.mts";

const events = ["sessionStart", "beforeSubmitPrompt"] as const;

export function syncCursorHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const path = join(paths.tools.cursor, "hooks.json");
  if (!enabled && !present(path)) return;
  const settings = readJson(path);
  if (settings.hooks !== undefined && !isObject(settings.hooks)) throw new Error("Invalid Cursor hooks configuration");
  const hooks: JsonObject = { ...settings.hooks };
  const entry = join("hooks", "engineering", "engineering-mode.mjs");
  const args = ["cursor", "--agentkit-managed"];
  const command = commandLine([process.execPath, join(paths.repo, entry), ...args]);
  const suffix = ` ${commandLine(args)}`;
  const owns = (hook: unknown) => isObject(hook) && typeof hook.command === "string" && hook.command.endsWith(suffix) &&
    hook.command.slice(0, -suffix.length).replace(/["']$/, "").endsWith(`${sep}${entry}`);
  let changed = false;

  for (const event of events) {
    const entries = hooks[event];
    if (entries !== undefined && !Array.isArray(entries)) throw new Error(`Invalid Cursor ${event} hooks configuration`);
    const retained = (entries ?? []).filter((hook: unknown) => !owns(hook));
    if (!enabled && retained.length === (entries?.length ?? 0)) continue;
    changed = true;
    if (enabled) retained.push({ command });
    if (retained.length) hooks[event] = retained;
    else delete hooks[event];
  }

  if (changed) writer.writeJson(path, { ...settings, version: settings.version ?? 1, hooks });
}

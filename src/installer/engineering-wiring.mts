import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isObject, readJson, type InstallerFiles, type JsonObject } from "./files.mts";
import type { InstallPaths } from "./paths.mts";

const events = ["SessionStart", "UserPromptSubmit", "SubagentStart"] as const;
type Host = "claude" | "codex";

function shellQuote(part: string): string {
  return /^[a-zA-Z0-9_@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", "'\"'\"'")}'`;
}

export function commandLine(args: readonly string[]): string {
  return args.map((part) => process.platform === "win32" ? `"${part}"` : shellQuote(part)).join(" ");
}

function handler(host: Host, executable: string, script: string): JsonObject {
  const args = [script, host];
  return host === "claude" && process.platform !== "win32"
    ? { type: "command", command: executable, args }
    : { type: "command", command: commandLine([executable, ...args]) };
}

export function syncHooks(settings: JsonObject, host: Host, enabled: boolean, repo: string, legacyLauncher: string): void {
  if (settings.hooks !== undefined && !isObject(settings.hooks)) throw new Error(`Invalid ${host} hooks configuration`);
  const hooks: JsonObject = { ...settings.hooks };
  const script = join(repo, "hooks", "engineering", "engineering-mode.mjs");
  const command = handler(host, process.execPath, script);
  const previous = handler(host, legacyLauncher, join(repo, "scripts", "engineering_mode.py"));
  const matches = (hook: unknown) => isDeepStrictEqual(hook, previous) || (isObject(hook) && hook.type === "command" &&
    typeof hook.command === "string" && (isDeepStrictEqual(hook.args, [script, host]) ||
    hook.command.endsWith(` ${commandLine([script, host])}`)));
  for (const event of events) {
    const value = hooks[event];
    if (value === undefined && !enabled) continue;
    if (value !== undefined && !Array.isArray(value)) throw new Error(`Invalid ${host} ${event} hooks configuration`);

    const groups = (value ?? []).flatMap((group: unknown) => {
      if (!isObject(group) || !Array.isArray(group.hooks)) return [group];
      const kept = group.hooks.filter((hook: unknown) => !matches(hook));
      if (kept.length === group.hooks.length) return [group];
      return kept.length ? [{ ...group, hooks: kept }] : [];
    });
    if (enabled) groups.push({ hooks: [command] });
    if (groups.length) hooks[event] = groups;
    else delete hooks[event];
  }
  if (Object.keys(hooks).length) settings.hooks = hooks;
  else delete settings.hooks;
}

export function syncCodexHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean, legacyLauncher: string): void {
  const path = join(paths.codex, "hooks.json");
  const settings = readJson(path);
  const before = settings.hooks;
  syncHooks(settings, "codex", enabled, paths.repo, legacyLauncher);
  if (!enabled && isDeepStrictEqual(before ?? {}, settings.hooks ?? {})) return;
  if (Object.keys(settings).length) writer.writeJson(path, settings);
  else if (existsSync(path)) writer.removeFile(path);
}

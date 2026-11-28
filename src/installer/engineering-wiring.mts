import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isObject, readJson, resolved, type InstallerFiles, type JsonObject } from "./files.mts";
import { executable, type InstallPaths } from "./paths.mts";

const codexStatus = {
  SessionStart: "Agentkit · Load engineering mode",
  UserPromptSubmit: "Agentkit · Handle mode and stats commands",
  SubagentStart: "Agentkit · Load engineering mode for subagent",
} as const;
const events = Object.keys(codexStatus) as (keyof typeof codexStatus)[];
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
  const node = enabled && host === "codex" ? executable("node") : undefined;
  const launcher = node && resolved(node) === resolved(process.execPath) ? node : process.execPath;
  const command = handler(host, launcher, script);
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
    if (enabled) {
      const hook = host === "codex" ? { ...command, statusMessage: codexStatus[event] } : command;
      groups.push({ hooks: [hook] });
    }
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

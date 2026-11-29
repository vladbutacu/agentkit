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
const engineeringEvents = Object.keys(codexStatus) as (keyof typeof codexStatus)[];
const telemetryEvents = {
  claude: ["SessionStart", "SessionEnd", "UserPromptSubmit", "UserPromptExpansion", "Stop", "StopFailure",
    "PostToolUse", "PostToolUseFailure", "SubagentStart", "SubagentStop"],
  codex: ["SessionStart", "SessionEnd", "UserPromptSubmit", "Stop", "Interrupt",
    "PreToolUse", "PostToolUse", "SubagentStart", "SubagentStop"],
};
type Host = keyof typeof telemetryEvents;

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
  const recorder = join(repo, "hooks", "telemetry", "record.mjs");
  const telemetry = telemetryEvents[host];
  const events = new Set([...engineeringEvents, ...telemetry]);
  const node = enabled && host === "codex" ? executable("node") : undefined;
  const launcher = node && resolved(node) === resolved(process.execPath) ? node : process.execPath;
  const command = handler(host, launcher, script);
  const record = { ...handler(host, launcher, recorder), timeout: 2 };
  const previous = handler(host, legacyLauncher, join(repo, "scripts", "engineering_mode.py"));
  const managedArgs = [script, recorder].map((entry) => [entry, host]);
  const matches = (hook: unknown) => {
    if (isDeepStrictEqual(hook, previous)) return true;
    if (!isObject(hook) || hook.type !== "command" || typeof hook.command !== "string") return false;
    const line = hook.command;
    return managedArgs.some((args) => isDeepStrictEqual(hook.args, args) || line.endsWith(` ${commandLine(args)}`));
  };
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
    if (enabled && Object.hasOwn(codexStatus, event)) {
      const hook = host === "codex" ? { ...command, statusMessage: codexStatus[event as keyof typeof codexStatus] } : command;
      groups.push({ hooks: [hook] });
    }
    if (enabled && telemetry.includes(event)) groups.push({ hooks: [record] });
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

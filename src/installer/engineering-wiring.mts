import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { filterHookGroups, readJson, resolved, type InstallerFiles, type JsonObject } from "./files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { executable } from "../../hooks/runtime/process.mts";
import { commandLine } from "./installer-commands.mts";
import type { InstallPaths } from "./paths.mts";
import type { Tool } from "./paths.mts";
import claudeHooks from "../../hooks/claude-mode.json" with { type: "json" };
import codexHooks from "../../hooks/codex-mode.json" with { type: "json" };

type Host = Extract<Tool, "claude" | "codex">;

export function hookPolicy(
  host: Host, manifest: unknown = host === "claude" ? claudeHooks : codexHooks,
): Map<string, { engineering?: string; telemetry: boolean }> {
  const root = isRecord(manifest) ? manifest.hooks : undefined;
  if (!isRecord(root)) throw new Error(`Invalid ${host} native hook manifest`);
  const policy = new Map<string, { engineering?: string; telemetry: boolean }>();
  for (const [event, groups] of Object.entries(root)) {
    if (!Array.isArray(groups)) throw new Error(`Invalid ${host} native hook event: ${event}`);
    for (const group of groups) {
      if (!isRecord(group) || !Array.isArray(group.hooks)) throw new Error(`Invalid ${host} native hook group: ${event}`);
      for (const hook of group.hooks) {
        if (!isRecord(hook) || typeof hook.command !== "string") throw new Error(`Invalid ${host} native hook: ${event}`);
        const current = policy.get(event) ?? { telemetry: false };
        if (hook.command.includes("/hooks/engineering/engineering-mode.mjs")) {
          current.engineering = "statusMessage" in hook && typeof hook.statusMessage === "string" ? hook.statusMessage : "";
        } else if (hook.command.includes("/hooks/telemetry/record.mjs")) current.telemetry = true;
        policy.set(event, current);
      }
    }
  }
  return policy;
}

function handler(host: Host, executable: string, script: string): JsonObject {
  const args = [script, host];
  return host === "claude" && process.platform !== "win32"
    ? { type: "command", command: executable, args }
    : { type: "command", command: commandLine([executable, ...args]) };
}

export function syncHooks(settings: JsonObject, host: Host, enabled: boolean, repo: string, legacyLauncher: string): void {
  if (settings.hooks !== undefined && !isRecord(settings.hooks)) throw new Error(`Invalid ${host} hooks configuration`);
  const hooks: JsonObject = { ...settings.hooks };
  const script = join(repo, "hooks", "engineering", "engineering-mode.mjs");
  const recorder = join(repo, "hooks", "telemetry", "record.mjs");
  const policy = hookPolicy(host);
  const events = policy.keys();
  const node = enabled && host === "codex" ? executable("node") : undefined;
  const launcher = node && resolved(node) === resolved(process.execPath) ? node : process.execPath;
  const command = handler(host, launcher, script);
  const record = { ...handler(host, launcher, recorder), timeout: 2 };
  const legacyScript = join(repo, "scripts", "engineering_mode.py");
  const managedArgs = [script, recorder].map((entry) => [entry, host]);
  const matches = (hook: unknown) => {
    if (!isRecord(hook) || hook.type !== "command" || typeof hook.command !== "string") return false;
    if (hook.command === legacyLauncher && Array.isArray(hook.args) &&
        isDeepStrictEqual(hook.args, [legacyScript, host])) return true;
    if (hook.command === commandLine([legacyLauncher, legacyScript, host])) return true;
    const line = hook.command;
    return managedArgs.some((args) => isDeepStrictEqual(hook.args, args) || line.endsWith(` ${commandLine(args)}`));
  };
  for (const event of events) {
    const value = hooks[event];
    if (value === undefined && !enabled) continue;
    if (value !== undefined && !Array.isArray(value)) throw new Error(`Invalid ${host} ${event} hooks configuration`);

    const groups = filterHookGroups(value ?? [], matches);
    const eventPolicy = policy.get(event)!;
    if (enabled && eventPolicy.engineering !== undefined) {
      const hook = host === "codex" && eventPolicy.engineering ? { ...command, statusMessage: eventPolicy.engineering } : command;
      groups.push({ hooks: [hook] });
    }
    if (enabled && eventPolicy.telemetry) groups.push({ hooks: [record] });
    if (groups.length) hooks[event] = groups;
    else delete hooks[event];
  }
  if (Object.keys(hooks).length) settings.hooks = hooks;
  else delete settings.hooks;
}

export function syncCodexHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean, legacyLauncher: string): void {
  const path = join(paths.tools.codex, "hooks.json");
  writer.validateNativePath(path, paths.tools.codex);
  const settings = readJson(path);
  const before = settings.hooks;
  syncHooks(settings, "codex", enabled, paths.repo, legacyLauncher);
  if (!enabled && isDeepStrictEqual(before ?? {}, settings.hooks ?? {})) return;
  if (Object.keys(settings).length) writer.writeJson(path, settings, paths.tools.codex);
  else writer.removeFile(path, paths.tools.codex);
}

export function legacyLauncherReferenced(writer: InstallerFiles, paths: InstallPaths, launcher: string): boolean {
  const configs = [join(paths.tools.claude, "settings.json"), join(paths.tools.codex, "hooks.json")];
  const encoded = JSON.stringify(launcher).slice(1, -1);
  return configs.some((path, index) => {
    writer.validateNativePath(path, index === 0 ? paths.tools.claude : paths.tools.codex);
    return existsSync(path) && JSON.stringify(readJson(path)).includes(encoded);
  });
}

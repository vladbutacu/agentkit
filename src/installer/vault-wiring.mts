import { existsSync, lstatSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { filterHookGroups, type InstallerFiles, type JsonObject, readJson } from "./files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { kiroAgentFile, kiroAgentRoot } from "./subagents.mts";
import type { InstallPaths } from "./paths.mts";

export function removeVaultHooks(files: InstallerFiles, paths: InstallPaths): void {
  const legacy = join(paths.data, "hooks");
  const scripts = ["features", "plugins"].map((root) => join(paths.repo, root, "obsidian", "scripts", "vault_hook.py"));
  const markers = [legacy, ...scripts]
    .map((path) => JSON.stringify(path).slice(1, -1));
  const isOurs = (entry: unknown) => {
    const value = JSON.stringify(entry);
    return markers.some((marker) => value.includes(marker));
  };
  const legacyFiles = new Set<string>();
  const retainedFiles = new Set<string>();
  const collectLegacyFiles = (value: unknown, destination: Set<string>): void => {
    if (typeof value === "string") {
      const quoted = [...value.matchAll(/["']([^"']+)["']/g)].map((match) => match[1]!);
      const candidates = quoted.length ? quoted : [value, ...value.split(/\s+/)];
      for (const candidate of candidates) {
        const path = resolve(candidate);
        const offset = relative(legacy, path);
        if (isAbsolute(candidate) && offset && offset !== ".." && !offset.startsWith(`..${sep}`) && basename(path).startsWith("vault-")) {
          files.validateNativePath(path, legacy);
          destination.add(path);
        }
      }
    } else if (Array.isArray(value)) {
      value.forEach((child) => collectLegacyFiles(child, destination));
    } else if (isRecord(value)) {
      Object.values(value).forEach((child) => collectLegacyFiles(child, destination));
    }
  };
  const withoutOurs = (hooks: unknown): JsonObject => {
    if (hooks === undefined) return {};
    if (!isRecord(hooks)) throw new Error("Expected a hook event map.");
    const filtered = Object.fromEntries(Object.entries(hooks).flatMap(([event, entries]) => {
      if (!Array.isArray(entries)) throw new Error(`Expected hook entries for ${event}.`);
      const remove = (hook: unknown) => {
        if (!isOurs(hook)) return false;
        collectLegacyFiles(hook, legacyFiles);
        return true;
      };
      const kept = entries.flatMap((entry) => isRecord(entry) && Array.isArray(entry.hooks)
        ? filterHookGroups([entry], remove)
        : remove(entry) ? [] : [entry]);
      return kept.length || !entries.length ? [[event, kept]] : [];
    }));
    collectLegacyFiles(filtered, retainedFiles);
    return filtered;
  };

  const claude = join(paths.tools.claude, "settings.json");
  files.validateNativePath(claude, paths.tools.claude);
  if (existsSync(claude)) {
    const settings = readJson(claude);
    const hooks = withoutOurs(settings.hooks);
    delete settings.hooks;
    if (Object.keys(hooks).length) settings.hooks = hooks;
    files.writeJson(claude, settings, paths.tools.claude);
  }
  for (const [file, base, hostRoot] of [[join(paths.tools.codex, "hooks.json"), [], paths.tools.codex], [join(paths.tools.cursor, "hooks.json"), ["version"], paths.tools.cursor]] as const) {
    files.validateNativePath(file, hostRoot);
    if (!existsSync(file)) continue;
    const data = readJson(file);
    const hooks = withoutOurs(data.hooks);
    if (isDeepStrictEqual(data.hooks ?? {}, hooks)) continue;
    data.hooks = hooks;
    if (!Object.keys(hooks).length && Object.keys(data).every((key) => key === "hooks" || base.some((allowed) => allowed === key))) {
      files.removeFile(file, hostRoot);
    } else files.writeJson(file, data, hostRoot);
  }

  const crew = join(paths.tools.crew, "config.json");
  if (existsSync(crew)) {
    const settings = readJson(crew);
    if (settings.agent !== undefined && !isRecord(settings.agent)) throw new Error(`Expected an agent object: ${crew}`);
    const agent = settings.agent ?? {};
    const hooks = withoutOurs(agent.kiro_hooks);
    delete agent.kiro_hooks;
    if (Object.keys(hooks).length) agent.kiro_hooks = hooks;
    if (Object.keys(agent).length || "agent" in settings) settings.agent = agent;
    files.writeJson(crew, settings);
  }
  const spec = kiroAgentFile(paths);
  const kiroRoot = kiroAgentRoot(paths);
  files.validateNativePath(spec, kiroRoot);
  if (existsSync(spec)) {
    const agent = readJson(spec);
    if (agent.name === "agentkit" && isRecord(agent.hooks)) {
      const hooks = withoutOurs(agent.hooks);
      if (!isDeepStrictEqual(agent.hooks, hooks)) {
        if (Object.keys(hooks).length) agent.hooks = hooks;
        else delete agent.hooks;
        files.writeJson(spec, agent, kiroRoot);
      }
    }
  }
  for (const file of legacyFiles) {
    if (!retainedFiles.has(file) && lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
      files.validateNativePath(file, legacy);
      files.removeFile(file, legacy);
    }
  }
}

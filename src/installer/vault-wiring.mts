import { existsSync, globSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type InstallerFiles, type JsonObject, isObject, readJson } from "./files.mjs";
import type { InstallPaths } from "./paths.mjs";

export function removeVaultHooks(files: InstallerFiles, paths: InstallPaths): void {
  const legacy = join(paths.data, "hooks");
  const scripts = ["features", "plugins"].map((root) => join(paths.repo, root, "obsidian", "scripts", "vault_hook.py"));
  const markers = [legacy, ...scripts]
    .map((path) => JSON.stringify(path).slice(1, -1));
  const isOurs = (entry: unknown) => {
    const value = JSON.stringify(entry);
    return markers.some((marker) => value.includes(marker));
  };
  const withoutOurs = (hooks: unknown): JsonObject => {
    if (hooks === undefined) return {};
    if (!isObject(hooks)) throw new Error("Expected a hook event map.");
    return Object.fromEntries(Object.entries(hooks).flatMap(([event, entries]) => {
      if (!Array.isArray(entries)) throw new Error(`Expected hook entries for ${event}.`);
      const kept = [];
      for (const entry of entries) {
        if (!isOurs(entry)) kept.push(entry);
        else if (isObject(entry) && Array.isArray(entry.hooks)) {
          const retained = entry.hooks.filter((hook) => !isOurs(hook));
          if (retained.length) kept.push({ ...entry, hooks: retained });
        }
      }
      return kept.length || !entries.length ? [[event, kept]] : [];
    }));
  };

  const claude = join(paths.claude, "settings.json");
  if (existsSync(claude)) {
    const settings = readJson(claude);
    const hooks = withoutOurs(settings.hooks);
    delete settings.hooks;
    if (Object.keys(hooks).length) settings.hooks = hooks;
    files.writeJson(claude, settings);
  }
  for (const [file, base] of [[join(paths.codex, "hooks.json"), []], [join(paths.tools.cursor, "hooks.json"), ["version"]]] as const) {
    if (!existsSync(file)) continue;
    const data = readJson(file);
    const hooks = withoutOurs(data.hooks);
    if (isDeepStrictEqual(data.hooks ?? {}, hooks)) continue;
    data.hooks = hooks;
    if (!Object.keys(hooks).length && Object.keys(data).every((key) => key === "hooks" || base.some((allowed) => allowed === key))) {
      files.removeFile(file);
    } else files.writeJson(file, data);
  }

  if (existsSync(legacy)) {
    for (const file of globSync("vault-*.*", { cwd: legacy })) files.removeFile(join(legacy, file));
  }
  const crew = join(paths.tools.crew, "config.json");
  if (existsSync(crew)) {
    const settings = readJson(crew);
    if (settings.agent !== undefined && !isObject(settings.agent)) throw new Error(`Expected an agent object: ${crew}`);
    const agent = settings.agent ?? {};
    const hooks = withoutOurs(agent.kiro_hooks);
    delete agent.kiro_hooks;
    if (Object.keys(hooks).length) agent.kiro_hooks = hooks;
    if (Object.keys(agent).length || "agent" in settings) settings.agent = agent;
    files.writeJson(crew, settings);
  }
  const spec = join(process.env.KIRO_AGENT_CONFIG_DIR ?? join(paths.tools["kiro-cli"], "agents"), "agentkit.json");
  if (existsSync(spec)) {
    const agent = readJson(spec);
    if (agent.name !== "agentkit" || !isObject(agent.hooks)) return;
    const hooks = withoutOurs(agent.hooks);
    if (isDeepStrictEqual(agent.hooks, hooks)) return;
    if (Object.keys(hooks).length) agent.hooks = hooks;
    else delete agent.hooks;
    files.writeJson(spec, agent);
  }
}

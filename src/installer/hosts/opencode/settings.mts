import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { executable } from "../../../../hooks/runtime/process.mts";
import { run } from "../../installer-commands.mts";
import {
  childList, ensureChildObject, removeProseFile, syncProseFile,
} from "../../host-settings.mts";
import { readJson, within, type InstallerFiles, type JsonObject } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

export function opencodeKey(settings: JsonObject): "plugin" | "plugins" {
  if ("plugin" in settings) return "plugin";
  if ("plugins" in settings) return "plugins";
  if ("permission" in settings) return "plugin";
  if ("permissions" in settings) return "plugins";
  const binary = executable("opencode");
  if (!binary) throw new Error("OpenCode version unknown; install its CLI before configuring plugins");
  const major = /\bv?(\d+)\.\d+\.\d+/.exec(run(binary, ["--version"]))?.[1];
  if (!major) throw new Error("Cannot determine OpenCode configuration version");
  return Number(major) >= 2 ? "plugins" : "plugin";
}

export function syncOpenCode(
  writer: InstallerFiles, paths: InstallPaths, upstreams: Readonly<Record<string, string>>, remove = false,
): void {
  const root = paths.tools.opencode;
  const path = join(root, "opencode.json");
  const proseFile = join(root, "agentkit-prose.md");
  writer.validateNativePath(path, root);
  writer.validateNativePath(proseFile, root);
  const companion = join(root, "opencode.jsonc");
  writer.validateNativePath(companion, root);
  if (remove && !existsSync(path)) {
    removeProseFile(writer, proseFile, undefined, root);
    return;
  }
  if (!remove && existsSync(companion) && Object.keys(readJson(companion)).some((key) => key !== "$schema")) {
    throw new Error("OpenCode JSONC needs a reviewed structural edit; refusing to guess precedence");
  }
  const settings = readJson(path);
  const instructions = childList(settings.instructions, "OpenCode instructions");
  if (remove) {
    if (removeProseFile(writer, proseFile, undefined, root) && instructions.includes(proseFile)) {
      const remaining = instructions.filter((entry) => entry !== proseFile);
      if (remaining.length) settings.instructions = remaining;
      else delete settings.instructions;
    }
    if (!("plugins" in settings) && !("plugin" in settings)) {
      writer.writeJson(path, settings, root);
      return;
    }
  }
  const key = opencodeKey(settings);
  const core = join(paths.repo, "hooks", "opencode");
  const pluginRoot = join(paths.data, "plugins");
  const entries = childList(settings[key], `OpenCode ${key}`).filter((entry) =>
    typeof entry !== "string" || (entry !== core && !within(entry, pluginRoot)));
  if (!remove) {
    for (const [name, target] of Object.entries(upstreams)) {
      let source = target;
      if (key === "plugin" && statSync(source, { throwIfNoEntry: false })?.isDirectory()) {
        const script = readdirSync(source).filter((file) => file.endsWith(".mjs")).sort()[0];
        if (script) source = join(source, script);
      }
      if (!entries.some((entry) => {
        const reference = typeof entry === "string" ? entry : isRecord(entry) ? entry.package : undefined;
        return typeof reference === "string" && reference.includes(name);
      })) entries.push(source);
    }
    if (key === "plugins") entries.push(core);
    if (syncProseFile(writer, paths, proseFile, root) && !instructions.includes(proseFile)) {
      settings.instructions = [...instructions, proseFile];
    }
  }
  settings[key] = entries;
  writer.writeJson(path, settings, root);
}

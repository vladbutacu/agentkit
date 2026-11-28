import { existsSync, mkdirSync, readdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { agentkitMarketplaceOwnership, checkout, enabledNativePlugins, nativePlugin } from "./dependencies.mjs";
import { isLink, isObject, linkOrigin, readJson, resolved, type InstallerFiles } from "./files.mjs";
import { gitCheckout, run } from "./git.mjs";
import { executable, sharedReaders, type InstallPaths, type Tool } from "./paths.mjs";
import { exactTag } from "./release.mjs";

export type Delivery = "plugin" | "links";
export type Preference = "native" | "links";

const nativeChannels = new Set<Tool>(["claude", "codex", "cursor"]);
const marketplace = "agentkit";
const corePlugin = "agentkit@agentkit";

function deliveryState(paths: InstallPaths): string {
  return join(paths.state, "delivery.json");
}

function persisted(paths: InstallPaths): {
  preference: Preference;
  preferences: Partial<Record<Tool, Preference>>;
  resolved: Partial<Record<Tool, Delivery>>;
} {
  const saved = readJson(deliveryState(paths));
  const resolved: Partial<Record<Tool, Delivery>> = {};
  const preferences: Partial<Record<Tool, Preference>> = {};
  const preference = saved.preference === "links" ? "links" : "native";
  if (isObject(saved.resolved)) {
    for (const tool of Object.keys(paths.tools) as Tool[]) {
      const mode = saved.resolved[tool];
      if (mode !== "plugin" && mode !== "links") continue;
      resolved[tool] = mode;
      const setting = isObject(saved.preferences) ? saved.preferences[tool] : undefined;
      preferences[tool] = setting === "native" || setting === "links" ? setting : preference;
    }
  }
  return { preference, preferences, resolved };
}

export function installedDeliveryTools(paths: InstallPaths): Tool[] {
  return Object.keys(persisted(paths).resolved) as Tool[];
}

export function legacySharedSkills(paths: InstallPaths): string {
  return join(paths.home, ".agents", "skills");
}

function origin(path: string): string | undefined {
  try {
    return run("git", [...gitCheckout(path), "config", "--get", "remote.origin.url"]) || undefined;
  } catch {
    return undefined;
  }
}

function packageSource(path: string): string | undefined {
  return origin(path) ?? (existsSync(join(path, ".agentkit-package")) ? path : undefined);
}

function cursorPath(paths: InstallPaths): string {
  return join(paths.tools.cursor, "plugins", "local", marketplace);
}

function cursorPluginPresent(paths: InstallPaths): boolean {
  return existsSync(join(cursorPath(paths), ".cursor-plugin", "plugin.json"));
}

function ownsCursorPlugin(paths: InstallPaths, repository?: string): boolean {
  const target = cursorPath(paths);
  if (!repository) return false;
  return (repository === paths.repo && linkOrigin(target) === resolved(paths.repo)) ||
    (!isLink(target) && origin(target) === repository);
}

function cursorTag(writer: InstallerFiles, paths: InstallPaths): string | undefined {
  const pinned = exactTag(paths.repo);
  if (pinned) return pinned;
  try {
    const git = gitCheckout(paths.repo);
    if (!writer.dryRun) run("git", [...git, "fetch", "-q", "--tags", "origin"]);
    const recent = run("git", [...git, "describe", "--tags", "--abbrev=0", "origin/main"]);
    if (recent) console.log(`PENDING: this tree is unreleased, so the Cursor clone pins the newest tag ${recent}`);
    return recent;
  } catch {
    return undefined;
  }
}

function removeNative(writer: InstallerFiles, paths: InstallPaths, tool: Tool, repository?: string): boolean {
  if (tool === "cursor") {
    const target = cursorPath(paths);
    if (!existsSync(target)) return true;
    if (!ownsCursorPlugin(paths, repository)) {
      console.log(`PENDING: ${target} is not this repository's clone; move it yourself`);
      return false;
    }
    const backup = join(writer.backup, "cursor-plugin");
    console.log(`Move ${target} to ${backup}`);
    if (!writer.dryRun) {
      mkdirSync(writer.backup, { mode: 0o700, recursive: true });
      renameSync(target, backup);
    }
    return true;
  }
  if (tool !== "claude" && tool !== "codex") return false;
  const installed = enabledNativePlugins(paths, tool, marketplace);
  const ownership = agentkitMarketplaceOwnership(paths, tool);
  if (ownership === "foreign" || (installed?.length && (ownership !== "owned" || !installed.includes(corePlugin)))) return true;
  const verb = tool === "claude" ? "uninstall" : "remove";
  if (!executable(tool)) {
    if (installed?.length === 0) return true;
    const config = tool === "codex" ? join(paths.codex, "config.toml") : join(paths.claude, "settings.json");
    console.log(`PENDING: restore the ${tool} CLI to PATH or disable the native agentkit plugin in ${config}`);
    return false;
  }
  console.log(`Remove native ${tool} plugin ${corePlugin}`);
  if (writer.dryRun) return true;
  try {
    run(tool, ["plugin", verb, corePlugin]);
    return true;
  } catch (error) {
    console.log(`PENDING: ${tool} plugin removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
}

export function resolveDelivery(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>, override?: Preference, refreshNative = false,
): { modes: Partial<Record<Tool, Delivery>>; deliveryTools: ReadonlySet<Tool> } {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const deliveryTools = new Set(selected);
  const shared = legacySharedSkills(paths);
  if (statSync(shared, { throwIfNoEntry: false })?.isDirectory() &&
    readdirSync(shared).some((name) => writer.owned(join(shared, name)))) {
    for (const tool of Object.keys(saved.resolved) as Tool[]) {
      if (sharedReaders.has(tool)) deliveryTools.add(tool);
    }
  }
  const preferences = { ...saved.preferences };
  const resolved = { ...saved.resolved };
  const repository = packageSource(paths.repo);
  for (const tool of deliveryTools) {
    const wanted = selected.has(tool) ? override ?? preferences[tool] ?? preference : preferences[tool] ?? preference;
    const existingCursor = tool === "cursor" && cursorPluginPresent(paths);
    preferences[tool] = wanted;
    if (wanted === "links" || !nativeChannels.has(tool)) {
      const managed = resolved[tool] === "plugin";
      const external = tool === "codex" || tool === "claude"
        ? enabledNativePlugins(paths, tool, marketplace)?.some((id) =>
          !managed || id !== corePlugin || agentkitMarketplaceOwnership(paths, tool) !== "owned")
        : existingCursor && !managed;
      if (external) throw new Error(`Disable the existing Agentkit plugin in ${tool} before installing linked skills.`);
      if (managed && !removeNative(writer, paths, tool, repository)) {
        throw new Error(`Retry the install after removing the native Agentkit plugin from ${tool}.`);
      }
      resolved[tool] = "links";
      continue;
    }
    if (existingCursor && !ownsCursorPlugin(paths, repository)) {
      throw new Error("The existing Cursor Agentkit plugin is managed outside this installer.");
    }
    resolved[tool] ??= "links";
    if (tool === "claude" || tool === "codex") {
      const manifest = tool === "codex" ? ".agents/plugins/marketplace.json" : ".claude-plugin/marketplace.json";
      const source = existsSync(join(paths.repo, manifest)) ? paths.repo : repository;
      const installed = source && nativePlugin(writer, paths, tool, marketplace, source, marketplace, refreshNative && saved.resolved[tool] === "plugin");
      if (refreshNative && saved.resolved[tool] === "plugin" && !installed) {
        throw new Error(`Could not refresh the Agentkit plugin for ${tool}.`);
      }
      resolved[tool] = installed ? "plugin" : "links";
    } else if (tool === "cursor" && repository) {
      try {
        if (repository === paths.repo) {
          // Cursor only discovers local plugins that stay within its plugin directory.
          writer.syncLink(cursorPath(paths), paths.repo, "copy");
        } else {
          const tag = cursorTag(writer, paths);
          if (!tag) {
            throw new Error("No release tag is available for the Cursor plugin");
          }
          checkout(writer, marketplace, { repository }, cursorPath(paths), tag);
        }
        resolved[tool] = "plugin";
        console.log("Cursor: reload Cursor to load the agentkit plugin");
      } catch (error) {
        if (existingCursor || (refreshNative && saved.resolved.cursor === "plugin")) throw error;
        console.log(`PENDING: Cursor plugin could not be installed (${error instanceof Error ? error.message : error}); using skills fallback`);
      }
    }
  }
  const sorted = (entries: Partial<Record<Tool, string>>) => Object.fromEntries(Object.entries(entries).sort());
  writer.writeStateJson("delivery.json", { preference, preferences: sorted(preferences), resolved: sorted(resolved) });
  return { modes: resolved, deliveryTools };
}

export function cleanDelivery(writer: InstallerFiles, paths: InstallPaths): void {
  const saved = persisted(paths);
  const repository = packageSource(paths.repo);
  const failed: Tool[] = [];
  for (const [tool, mode] of Object.entries(saved.resolved)) {
    if (mode !== "plugin") continue;
    const host = tool as Tool;
    try {
      if (removeNative(writer, paths, host, repository)) {
        delete saved.resolved[host];
        continue;
      }
    } catch (error) {
      console.log(`PENDING: ${host} plugin removal failed (${error instanceof Error ? error.message : error})`);
    }
    failed.push(host);
  }
  if (failed.length) {
    writer.writeStateJson("delivery.json", saved);
    throw new Error(`Could not remove the native Agentkit plugin from ${failed.join(", ")}. Retry uninstall after restoring the host CLI.`);
  }
  const state = deliveryState(paths);
  if (existsSync(state)) writer.removeFile(state);
}

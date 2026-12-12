import { existsSync, lstatSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { agentkitMarketplaceOwnership, enabledNativePlugins, reconcileNativePlugin } from "./dependencies.mts";
import { readJson, resolved, type InstallerFiles } from "./files.mts";
import { gitOrigin, run } from "./installer-commands.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { executable } from "../../hooks/runtime/process.mts";
import { sharedReaders, type InstallPaths, type Tool } from "./paths.mts";
import { cursorPluginPresent, ownsCursorPlugin, reconcileCursorPlugin, removeCursorPlugin } from "./hosts/cursor/installation.mts";
import { piPackageRegistered, reconcilePiPackage, removePiPackage } from "./hosts/pi/installation.mts";

export type Delivery = "plugin" | "links";
export type Preference = "native" | "links";

const nativeChannels = new Set<Tool>(["claude", "codex", "cursor", "pi"]);
const marketplace = "agentkit";
const corePlugin = "agentkit@agentkit";

function deliveryState(paths: InstallPaths): string {
  return join(paths.state, "delivery.json");
}

function persisted(paths: InstallPaths): {
  complete: boolean;
  preference: Preference;
  preferences: Partial<Record<Tool, Preference>>;
  resolved: Partial<Record<Tool, Delivery>>;
} {
  const saved = readJson(deliveryState(paths));
  const resolved: Partial<Record<Tool, Delivery>> = {};
  const preferences: Partial<Record<Tool, Preference>> = {};
  const preference = saved.preference === "links" ? "links" : "native";
  if (isRecord(saved.resolved)) {
    for (const tool of Object.keys(paths.tools) as Tool[]) {
      const mode = saved.resolved[tool];
      if (mode !== "plugin" && mode !== "links") continue;
      resolved[tool] = mode;
      const setting = isRecord(saved.preferences) ? saved.preferences[tool] : undefined;
      preferences[tool] = setting === "native" || setting === "links" ? setting : preference;
    }
  }
  return { complete: saved.complete !== false, preference, preferences, resolved };
}

export function installedDeliveryTools(paths: InstallPaths): Tool[] {
  const saved = persisted(paths);
  return saved.complete ? Object.keys(saved.resolved) as Tool[] : [];
}

export function hasCompletedDelivery(paths: InstallPaths): boolean {
  return existsSync(deliveryState(paths)) && persisted(paths).complete;
}

export function legacySharedSkills(paths: InstallPaths): string {
  return join(paths.home, ".agents", "skills");
}

function packageSource(path: string): string | undefined {
  const origin = lstatSync(join(path, ".git"), { throwIfNoEntry: false }) ? gitOrigin(path) : undefined;
  return origin ?? (existsSync(join(path, ".agentkit-package")) ? path : undefined);
}

function removeNative(writer: InstallerFiles, paths: InstallPaths, tool: Tool, repository?: string): boolean {
  if (tool === "cursor") return removeCursorPlugin(writer, paths, repository);
  if (tool === "pi") return removePiPackage(writer, paths);
  if (tool !== "claude" && tool !== "codex") return false;
  const installed = enabledNativePlugins(writer, paths, tool, marketplace);
  const ownership = agentkitMarketplaceOwnership(writer, paths, tool);
  if (ownership === "foreign" || (installed?.length && (ownership !== "owned" || !installed.includes(corePlugin)))) return true;
  const verb = tool === "claude" ? "uninstall" : "remove";
  if (!executable(tool)) {
    if (installed?.length === 0) return true;
    const config = tool === "codex" ? join(paths.tools.codex, "config.toml") : join(paths.tools.claude, "settings.json");
    console.log(`PENDING: restore the ${tool} CLI to PATH or disable the native agentkit plugin in ${config}`);
    return false;
  }
  console.log(`Remove native ${tool} plugin ${corePlugin}`);
  if (writer.dryRun) return true;
  try {
    run(tool, ["plugin", verb, corePlugin]);
    return true;
  } catch (error) {
    /* node:coverage ignore next */ // run() and the file helpers only throw Error
    console.log(`PENDING: ${tool} plugin removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
}

function reconcileTool(writer: InstallerFiles, paths: InstallPaths, tool: Tool, wanted: Preference,
  savedMode: Delivery | undefined, repository: string | undefined, refreshNative: boolean, strictNative = false): Delivery {
  const existingCursor = tool === "cursor" && cursorPluginPresent(paths);
  if (wanted === "links" || !nativeChannels.has(tool)) {
    const external = tool === "codex" || tool === "claude"
      ? enabledNativePlugins(writer, paths, tool, marketplace)?.some((id) =>
        savedMode !== "plugin" || id !== corePlugin || agentkitMarketplaceOwnership(writer, paths, tool) !== "owned")
      : tool === "pi" ? savedMode !== "plugin" && piPackageRegistered(paths)
      : existingCursor && savedMode !== "plugin";
    if (external) throw new Error(`Disable the existing Agentkit plugin in ${tool} before installing linked skills.`);
    if (savedMode === "plugin" && !removeNative(writer, paths, tool, repository)) {
      throw new Error(`Retry the install after removing the native Agentkit plugin from ${tool}.`);
    }
    return "links";
  }
  if (tool === "cursor" && existingCursor && !ownsCursorPlugin(paths, repository)) {
    throw new Error("The existing Cursor Agentkit plugin is managed outside this installer.");
  }
  if (tool === "claude" || tool === "codex") {
    const manifest = tool === "codex" ? ".agents/plugins/marketplace.json" : ".claude-plugin/marketplace.json";
    const source = existsSync(join(paths.repo, manifest)) ? paths.repo : repository;
    const nativeDeliveryHandled = source && reconcileNativePlugin(writer, paths, tool, {
      name: marketplace,
      repository: source,
      marketplace,
      policy: refreshNative && savedMode === "plugin" ? "managed-refresh" : "install",
    });
    if (refreshNative && savedMode === "plugin" && !nativeDeliveryHandled) {
      throw new Error(`Could not refresh the Agentkit plugin for ${tool}.`);
    }
    if (strictNative && wanted === "native" && !nativeDeliveryHandled) throw new Error(`Native Agentkit delivery could not be verified for ${tool}.`);
    return nativeDeliveryHandled ? "plugin" : "links";
  }
  if (tool === "cursor") {
    const installed = reconcileCursorPlugin(writer, paths, repository, existingCursor, refreshNative);
    if (strictNative && wanted === "native" && !installed) throw new Error("Native Agentkit delivery could not be verified for Cursor.");
    return installed ? "plugin" : savedMode ?? "links";
  }
  // The remaining native channel is Pi: the links branch above took every tool outside nativeChannels.
  const installed = reconcilePiPackage(writer, paths);
  if (strictNative && wanted === "native" && !installed) throw new Error("Native Agentkit delivery could not be verified for Pi.");
  return installed ? "plugin" : "links";
}

export function applyDeliveryPreferences(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>, override?: Preference, refreshNative = false, scoped = false,
  strictNative = false,
): { modes: Partial<Record<Tool, Delivery>>; deliveryTools: ReadonlySet<Tool>; complete: () => void } {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const deliveryTools = new Set(selected);
  const shared = legacySharedSkills(paths);
  if (!scoped && statSync(shared, { throwIfNoEntry: false })?.isDirectory() &&
    readdirSync(shared).some((name) => writer.owned(join(shared, name)))) {
    for (const tool of Object.keys(saved.resolved) as Tool[]) {
      if (sharedReaders.has(tool)) deliveryTools.add(tool);
    }
  }
  const preferences = { ...saved.preferences };
  const resolved = { ...saved.resolved };
  const repository = packageSource(paths.repo);
  const desired = new Map([...deliveryTools].map((tool) => [tool,
    // A tool added from the saved state always has a saved preference.
    selected.has(tool) ? override ?? preferences[tool] ?? preference : preferences[tool]!]));
  for (const [tool, wanted] of desired) preferences[tool] = wanted;
  const sorted = (entries: Partial<Record<Tool, string>>) => Object.fromEntries(Object.entries(entries).sort());
  const state = () => ({ preference, preferences: sorted(preferences), resolved: sorted(resolved) });
  if (!scoped) writer.writeStateJson("delivery.json", { ...state(), complete: false });
  for (const tool of deliveryTools) {
    const wanted = desired.get(tool)!;
    resolved[tool] = reconcileTool(writer, paths, tool, wanted, resolved[tool], repository, refreshNative, strictNative);
    if (!scoped) writer.writeStateJson("delivery.json", { ...state(), complete: false });
  }
  const completedState = state();
  return { modes: resolved, deliveryTools, complete: () => writer.writeStateJson("delivery.json", { ...completedState, complete: true }) };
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
      /* node:coverage ignore next */ // run() and the file helpers only throw Error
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

export function removeDeliveryTool(writer: InstallerFiles, paths: InstallPaths, tool: Tool): void {
  const saved = persisted(paths);
  const mode = saved.resolved[tool];
  if (!mode) throw new Error(`No Agentkit delivery is recorded for ${tool}.`);
  if (mode === "plugin") {
    const ownership = tool === "claude" || tool === "codex" ? agentkitMarketplaceOwnership(writer, paths, tool) : "owned";
    if (ownership === "foreign") throw new Error(`Open ${tool} to remove its host-managed Agentkit plugin first.`);
    if (!removeNative(writer, paths, tool, packageSource(paths.repo))) {
      throw new Error(`Could not remove the native Agentkit plugin from ${tool}.`);
    }
  }
  delete saved.resolved[tool];
  delete saved.preferences[tool];
  const path = deliveryState(paths);
  if (Object.keys(saved.resolved).length) {
    writer.writeStateJson("delivery.json", { ...saved, complete: true });
  } else {
    writer.removeFile(path);
  }
}

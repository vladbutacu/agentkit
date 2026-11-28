import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { checkout, enabledNativePlugins, nativePlugin } from "./dependencies.mjs";
import { isLink, isObject, linkOrigin, readJson, resolved, type InstallerFiles } from "./files.mjs";
import { gitCheckout, run } from "./git.mjs";
import { executable, sharedReaders, type InstallPaths, type Tool } from "./paths.mjs";
import { exactTag } from "./release.mjs";

export type Delivery = "plugin" | "links";
export type Preference = "native" | "links";

const nativeChannels = new Set<Tool>(["claude", "codex", "cursor"]);
const marketplace = "agentkit";

function deliveryState(paths: InstallPaths): string {
  return join(paths.state, "delivery.json");
}

function persisted(paths: InstallPaths): { preference: Preference; resolved: Partial<Record<Tool, Delivery>> } {
  const saved = readJson(deliveryState(paths));
  const resolved: Partial<Record<Tool, Delivery>> = {};
  if (isObject(saved.resolved)) {
    for (const tool of Object.keys(paths.tools) as Tool[]) {
      const mode = saved.resolved[tool];
      if (mode === "plugin" || mode === "links") resolved[tool] = mode;
    }
  }
  return { preference: saved.preference === "links" ? "links" : "native", resolved };
}

export function deliveryModes(
  selected: ReadonlySet<Tool>, preference: Preference, installed: ReadonlySet<Tool>,
): Partial<Record<Tool, Delivery>> {
  const readers = new Set([...selected, ...installed].filter((tool) => sharedReaders.has(tool)));
  const plan: Partial<Record<Tool, Delivery>> = {};
  for (const tool of selected) {
    plan[tool] = nativeChannels.has(tool) && preference === "native" && (!readers.has(tool) || readers.size === 1)
      ? "plugin" : "links";
  }
  return plan;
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
    const ownedCopy = repository === paths.repo && linkOrigin(target) === resolved(paths.repo);
    const ownedClone = repository && !isLink(target) && origin(target) === repository;
    if (!ownedCopy && !ownedClone) {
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
  const verb = tool === "claude" ? "uninstall" : "remove";
  if (!executable(tool)) {
    if (enabledNativePlugins(paths, tool, marketplace)?.length === 0) return true;
    const config = tool === "codex" ? join(paths.codex, "config.toml") : join(paths.claude, "settings.json");
    console.log(`PENDING: restore the ${tool} CLI to PATH or disable the native agentkit plugin in ${config}`);
    return false;
  }
  console.log(`Remove native ${tool} plugin agentkit@agentkit`);
  if (writer.dryRun) return true;
  try {
    run(tool, ["plugin", verb, "agentkit@agentkit"]);
    return true;
  } catch (error) {
    console.log(`PENDING: ${tool} plugin removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
}

export function resolveDelivery(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>, override?: Preference,
): { modes: Partial<Record<Tool, Delivery>>; deliveryTools: ReadonlySet<Tool> } {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const installed = new Set(Object.keys(saved.resolved) as Tool[]);
  const readers = [...new Set([...selected, ...installed])].filter((tool) => sharedReaders.has(tool));
  const deliveryTools = new Set(selected);
  if (readers.length > 1 && readers.some((tool) => selected.has(tool))) {
    for (const tool of readers) if (installed.has(tool) && nativeChannels.has(tool)) deliveryTools.add(tool);
  }
  const plan = deliveryModes(deliveryTools, preference, installed);
  const repository = packageSource(paths.repo);
  if (!repository) console.log("PENDING: no marketplace source found, so agentkit installs as skills everywhere");
  const resolved = { ...saved.resolved };
  for (const tool of deliveryTools) {
    if (saved.resolved[tool] !== "plugin" || (plan[tool] === "plugin" && repository)) continue;
    if (!removeNative(writer, paths, tool, repository)) {
      throw new Error(`Retry the install after removing the native Agentkit plugin from ${tool}.`);
    }
    resolved[tool] = "links";
  }
  for (const tool of deliveryTools) {
    if (preference === "native" && nativeChannels.has(tool) && readers.includes(tool) && readers.length > 1) {
      console.log(`agentkit stays as skills for ${tool} because ${readers.filter((reader) => reader !== tool).sort().join(", ")} also reads ~/.agents/skills and a native plugin would load every skill twice`);
    }
    resolved[tool] ??= "links";
    if (plan[tool] !== "plugin" || !repository) continue;
    if (tool === "claude" || tool === "codex") {
      if (nativePlugin(writer, paths, tool, marketplace, repository)) resolved[tool] = "plugin";
    } else if (tool === "cursor") {
      try {
        if (repository === paths.repo) {
          // Cursor only discovers local plugins that stay within its plugin directory.
          writer.syncLink(cursorPath(paths), paths.repo, "copy");
        } else {
          const tag = cursorTag(writer, paths);
          if (!tag) {
            console.log("PENDING: no release tag to pin a Cursor clone on; installing Cursor skills as links");
            continue;
          }
          checkout(writer, marketplace, { repository }, cursorPath(paths), tag);
        }
        resolved[tool] = "plugin";
        console.log("Cursor: reload Cursor to load the agentkit plugin");
      } catch (error) {
        console.log(`PENDING: Cursor clone failed (${error instanceof Error ? error.message : error}); installing Cursor skills as links`);
      }
    }
  }
  writer.writeStateJson("delivery.json", { preference, resolved: Object.fromEntries(Object.entries(resolved).sort()) });
  return { modes: resolved, deliveryTools };
}

export function cleanDelivery(writer: InstallerFiles, paths: InstallPaths): void {
  const saved = persisted(paths);
  const repository = packageSource(paths.repo);
  for (const [tool, mode] of Object.entries(saved.resolved)) {
    if (mode === "plugin") removeNative(writer, paths, tool as Tool, repository);
  }
  const state = deliveryState(paths);
  if (existsSync(state)) writer.removeFile(state);
}

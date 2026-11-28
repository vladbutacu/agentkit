import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { checkout, nativePlugin } from "./dependencies.mjs";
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

function removeNative(writer: InstallerFiles, paths: InstallPaths, tool: Tool, repository?: string): void {
  if (tool === "cursor") {
    const target = cursorPath(paths);
    if (!existsSync(target)) return;
    if (repository === paths.repo && linkOrigin(target) === resolved(paths.repo)) {
      writer.removeOwned(target);
    } else if (repository && !isLink(target) && origin(target) === repository) {
      console.log(`Remove ${target}`);
      if (!writer.dryRun) rmSync(target, { recursive: true });
    } else console.log(`PENDING: ${target} is not this repository's clone; remove it yourself`);
    return;
  }
  if (tool !== "claude" && tool !== "codex") return;
  const verb = tool === "claude" ? "uninstall" : "remove";
  if (!executable(tool)) {
    console.log(`PENDING: remove the agentkit plugin from ${tool} yourself`);
    return;
  }
  console.log(`Remove native ${tool} plugin agentkit@agentkit`);
  if (writer.dryRun) return;
  try {
    run(tool, ["plugin", verb, "agentkit@agentkit"]);
  } catch (error) {
    console.log(`PENDING: ${tool} plugin removal failed (${error instanceof Error ? error.message : error})`);
  }
}

export function resolveDelivery(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>, override?: Preference,
): Partial<Record<Tool, Delivery>> {
  const saved = persisted(paths);
  const preference = override ?? saved.preference;
  const installed = new Set(Object.keys(saved.resolved) as Tool[]);
  const plan = deliveryModes(selected, preference, installed);
  const repository = packageSource(paths.repo);
  if (!repository) console.log("PENDING: no marketplace source found, so agentkit installs as skills everywhere");
  const resolved = { ...saved.resolved };
  const readers = [...new Set([...selected, ...installed])].filter((tool) => sharedReaders.has(tool));
  for (const tool of selected) {
    if (preference === "native" && nativeChannels.has(tool) && readers.includes(tool) && readers.length > 1) {
      console.log(`agentkit stays as skills for ${tool} because ${readers.filter((reader) => reader !== tool).sort().join(", ")} also reads ~/.agents/skills and a native plugin would load every skill twice`);
    }
    resolved[tool] = "links";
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
  for (const tool of selected) {
    if (saved.resolved[tool] === "plugin" && resolved[tool] === "links") removeNative(writer, paths, tool, repository);
  }
  writer.writeStateJson("delivery.json", { preference, resolved: Object.fromEntries(Object.entries(resolved).sort()) });
  return resolved;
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

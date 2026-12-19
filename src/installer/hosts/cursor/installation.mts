import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { readTargetSource, resolved, type InstallerFiles } from "../../files.mts";
import type { Delivery } from "../../delivery.mts";
import type { InstallPaths } from "../../paths.mts";
import { syncCursorDashboard, syncCursorHooks } from "./hooks.mts";

const marketplace = "agentkit";

function pluginPath(paths: InstallPaths): string {
  return join(paths.tools.cursor, "plugins", "local", marketplace);
}

export function cursorPluginPresent(paths: InstallPaths): boolean {
  return existsSync(join(pluginPath(paths), ".cursor-plugin", "plugin.json"));
}

export function ownsCursorPlugin(paths: InstallPaths, repository?: string): boolean {
  return repository === paths.repo && readTargetSource(pluginPath(paths)) === resolved(paths.repo);
}

export function reconcileCursorPlugin(
  writer: InstallerFiles, paths: InstallPaths, repository: string | undefined, existing: boolean, refreshNative: boolean,
): boolean {
  if (repository !== paths.repo) return false;
  try {
    writer.syncManagedTarget(pluginPath(paths), paths.repo, "copy");
    console.log("Cursor: reload Cursor to load the agentkit plugin");
    return true;
  } catch (error) {
    if (existing || (refreshNative && readTargetSource(pluginPath(paths)) !== undefined)) throw error;
    /* node:coverage ignore next */ // run() and the file helpers only throw Error
    console.log(`PENDING: Cursor plugin could not be installed (${error instanceof Error ? error.message : error}); using skills fallback`);
    return false;
  }
}

export function removeCursorPlugin(writer: InstallerFiles, paths: InstallPaths, repository?: string): boolean {
  const target = pluginPath(paths);
  if (!existsSync(target)) return true;
  if (!ownsCursorPlugin(paths, repository)) {
    console.log(`PENDING: ${target} is not managed by this installation`);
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

export function installCursor(
  writer: InstallerFiles, paths: InstallPaths,
  options: { delivery: Delivery; ownSkills: Record<string, string>; featureSkills: Record<string, string>; pluginSkills: Record<string, string> },
): void {
  writer.syncManagedTargets(join(paths.tools.cursor, "skills"), {
    ...options.pluginSkills, ...(options.delivery === "plugin" ? options.featureSkills : options.ownSkills),
  });
  syncCursorHooks(writer, paths, options.delivery === "links");
  syncCursorDashboard(writer, paths, true);
}

export function uninstallCursor(writer: InstallerFiles, paths: InstallPaths): void {
  syncCursorHooks(writer, paths, false);
  syncCursorDashboard(writer, paths, false);
}

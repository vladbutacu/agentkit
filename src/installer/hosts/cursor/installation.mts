import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { checkout } from "../../dependencies.mts";
import { isLink, readTargetSource, resolved, type InstallerFiles } from "../../files.mts";
import { run, verifiedGitDirectoryArgs } from "../../installer-commands.mts";
import type { Delivery } from "../../delivery.mts";
import { exactTag, latestPublishedRelease } from "../../updates/releases.mts";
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
  const target = pluginPath(paths);
  return repository !== undefined && ((repository === paths.repo && readTargetSource(target) === resolved(paths.repo)) ||
    (!isLink(target) && existsSync(join(target, ".git")) && run("git", [...verifiedGitDirectoryArgs(target),
      "config", "--get", "remote.origin.url"]) === repository));
}

function cursorReleaseTag(paths: InstallPaths, writer: InstallerFiles): string | undefined {
  const pinned = exactTag(paths.repo);
  if (pinned) return pinned;
  const git = verifiedGitDirectoryArgs(paths.repo);
  if (!writer.dryRun) run("git", [...git, "fetch", "-q", "--tags", "origin"]);
  run("git", [...git, "rev-parse", "--verify", "refs/remotes/origin/main"]);
  const recent = latestPublishedRelease(git)?.tag;
  if (recent) console.log(`PENDING: this tree is unreleased, so the Cursor clone pins the newest tag ${recent}`);
  return recent || undefined;
}

export function reconcileCursorPlugin(
  writer: InstallerFiles, paths: InstallPaths, repository: string | undefined, existing: boolean, refreshNative: boolean,
): boolean {
  if (!repository) return false;
  try {
    if (repository === paths.repo) {
      writer.syncManagedTarget(pluginPath(paths), paths.repo, "copy");
    } else {
      const tag = cursorReleaseTag(paths, writer);
      if (!tag) throw new Error("No release tag is available for the Cursor plugin");
      checkout(writer, { name: marketplace, repository, ref: tag, target: pluginPath(paths),
        replaceStaleCache: false, receiptKey: "$cursor:agentkit" });
    }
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

import { join, resolve } from "node:path";
import { readJson, resolved, type InstallerFiles } from "../../files.mts";
import { run } from "../../installer-commands.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import { executable } from "../../../../hooks/runtime/process.mts";
import type { InstallPaths } from "../../paths.mts";

/** True when agentkit's package root declares the Pi resources it ships. */
export function piManifestPresent(paths: InstallPaths): boolean {
  const manifest = readJson(join(paths.repo, "package.json"));
  return isRecord(manifest.pi) && Array.isArray(manifest.pi.skills);
}

/** True when the Pi profile's settings already list the package root as a local package. */
export function piPackageRegistered(paths: InstallPaths): boolean {
  const packages = readJson(join(paths.tools.pi, "settings.json")).packages;
  if (!Array.isArray(packages)) return false;
  const root = resolved(paths.repo);
  return packages.some((entry) => {
    const source = typeof entry === "string" ? entry : isRecord(entry) ? entry.source : undefined;
    if (typeof source !== "string" || /^(npm|git):|^[a-z]+:\/\//i.test(source)) return false;
    return resolved(resolve(paths.tools.pi, source)) === root;
  });
}

export function reconcilePiPackage(writer: InstallerFiles, paths: InstallPaths): boolean {
  if (!piManifestPresent(paths)) return false;
  if (piPackageRegistered(paths)) return true;
  if (!executable("pi")) {
    console.log("PENDING: put the pi CLI on PATH to load Agentkit as a Pi package; using skill links");
    return false;
  }
  console.log(`Install Pi package ${resolved(paths.repo)}`);
  if (writer.dryRun) return true;
  try {
    run("pi", ["install", resolved(paths.repo)]);
  } catch (error) {
    console.log(`PENDING: Pi package install failed (${error instanceof Error ? error.message : error}); using skill links`);
    return false;
  }
  return piPackageRegistered(paths);
}

export function removePiPackage(writer: InstallerFiles, paths: InstallPaths): boolean {
  if (!piPackageRegistered(paths)) return true;
  if (!executable("pi")) {
    console.log(`PENDING: restore the pi CLI to PATH or remove ${paths.repo} from the packages in ${join(paths.tools.pi, "settings.json")}`);
    return false;
  }
  console.log(`Remove Pi package ${resolved(paths.repo)}`);
  if (writer.dryRun) return true;
  try {
    run("pi", ["remove", resolved(paths.repo)]);
  } catch (error) {
    console.log(`PENDING: Pi package removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
  return !piPackageRegistered(paths);
}

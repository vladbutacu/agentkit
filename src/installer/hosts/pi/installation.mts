import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isLink, readJson, readText, resolved, type InstallerFiles } from "../../files.mts";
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
    /* node:coverage ignore next */ // run() and the file helpers only throw Error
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
    /* node:coverage ignore next */ // run() and the file helpers only throw Error
    console.log(`PENDING: Pi package removal failed (${error instanceof Error ? error.message : error})`);
    return false;
  }
  return !piPackageRegistered(paths);
}

const extensionMarker = "// agentkit: generated Pi extension; install replaces this file";

/** Linked installs load Agentkit's Analytics extension through a one-line module in the profile's extensions folder. */
export function syncPiExtension(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const file = join(paths.tools.pi, "extensions", "agentkit.mjs");
  writer.validateNativeParent(file, paths.tools.pi);
  const present = existsSync(file) || isLink(file);
  const owned = present && !isLink(file) && readText(file).startsWith(extensionMarker);
  if (!enabled) {
    if (owned) writer.removeFile(file, paths.tools.pi);
    return;
  }
  if (present && !owned) {
    console.log(`PENDING: ${file} is an extension you wrote; agentkit leaves it alone`);
    return;
  }
  const source = pathToFileURL(join(paths.repo, "hooks", "pi", "extension.mjs")).href;
  writer.writeText(file, `${extensionMarker}\nexport { default } from ${JSON.stringify(source)};\n`, paths.tools.pi);
}

import { parse } from "smol-toml";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gitCheckout, run } from "./git.mjs";
import { type InstallerFiles, isLink, isObject, linkOrigin, present, readJson, readText } from "./files.mts";
import { executable, type InstallPaths } from "./paths.mts";

export type Dependency = {
  repository?: string;
  ref?: string;
  marketplace?: string;
  skills?: string;
  opencode?: string;
  cli?: boolean;
  feature?: string;
  description?: string;
};

export function checkout(
  writer: InstallerFiles, name: string, spec: Dependency, location?: string, override?: string,
): string {
  const repository = spec.repository;
  if (!repository?.startsWith("https://")) throw new Error(`Expected an https repository URL for ${name}`);
  const ref = override ?? spec.ref ?? "HEAD";
  const target = location ?? join(writer.data, "plugins", name);
  if (isLink(target)) throw new Error(`Refusing a symlinked dependency checkout: ${target}`);
  if (existsSync(target) && !existsSync(join(target, ".git"))) {
    if (location) throw new Error(`Refusing to replace existing folder without a Git checkout: ${target}`);
    console.log(`Replace stale cache ${target}`);
    if (writer.dryRun) return target;
    rmSync(target, { recursive: true });
  }
  if (existsSync(target)) {
    const git = gitCheckout(target);
    if (run("git", [...git, "config", "--get", "remote.origin.url"]) !== repository) {
      throw new Error(`Checkout origin differs from manifest: ${target}`);
    }
    if (run("git", [...git, "status", "--porcelain"])) {
      throw new Error(`Local dependency edits must be resolved first: ${target}`);
    }
    console.log(`Update ${name} from ${repository}`);
    if (writer.dryRun) return target;
    run("git", [...git, "fetch", "--depth", "1", "origin", ref]);
    run("git", [...git, "reset", "--hard", "FETCH_HEAD"]);
  } else {
    console.log(`Fetch ${name} from ${repository}`);
    if (writer.dryRun) return target;
    mkdirSync(dirname(target), { recursive: true });
    const temp = mkdtempSync(join(dirname(target), ".agentkit-checkout-"));
    try {
      const source = join(temp, "source");
      run("git", ["init", "-q", source]);
      run("git", ["-C", source, "remote", "add", "origin", repository]);
      run("git", ["-C", source, "fetch", "--depth", "1", "origin", ref]);
      run("git", ["-C", source, "reset", "-q", "--hard", "FETCH_HEAD"]);
      renameSync(source, target);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const sha = run("git", [...gitCheckout(target), "rev-parse", "HEAD"]);
  const marker = join(writer.state, "checkouts.json");
  writer.writeStateJson("checkouts.json", { ...readJson(marker), [name]: { ref, sha } });
  return target;
}

export function enabledNativePlugins(paths: InstallPaths, tool: "claude" | "codex", name: string): string[] | undefined {
  const config = tool === "codex" ? join(paths.codex, "config.toml") : join(paths.claude, "settings.json");
  if (!existsSync(config)) return undefined;
  const enabled: unknown = tool === "codex" ? parse(readText(config)).plugins : readJson(config).enabledPlugins;
  return Object.entries(isObject(enabled) ? enabled : {})
    .filter(([id, entry]) => id.split("@")[0] === name &&
      (tool === "codex" ? isObject(entry) && entry.enabled === true : entry === true))
    .map(([id]) => id);
}

export function nativePlugin(
  writer: InstallerFiles, paths: InstallPaths, tool: "claude" | "codex",
  name: string, repository: string, marketplace = name,
): boolean {
  const existing = enabledNativePlugins(paths, tool, name) ?? [];
  if (existing.length > 1) throw new Error(`Multiple enabled ${name} plugins in ${tool}; choose one native installation`);
  if (existing[0]) {
    console.log(`Keep native ${tool} plugin ${existing[0]}; its marketplace owns updates`);
    return true;
  }
  if (!executable(tool)) {
    console.log(`PENDING: ${tool} CLI unavailable; installing ${name} as skills only`);
    return false;
  }
  console.log(`Install native ${tool} plugin ${name}@${marketplace} from ${repository}`);
  if (!writer.dryRun) {
    try {
      if (tool === "codex") mkdirSync(paths.codex, { recursive: true });
      run(tool, ["plugin", "marketplace", "add", repository]);
      run(tool, ["plugin", tool === "codex" ? "add" : "install", `${name}@${marketplace}`]);
    } catch (error) {
      console.log(`PENDING: native ${tool} install failed (${error instanceof Error ? error.message : error}); using skills fallback`);
      return false;
    }
  }
  console.log(`PENDING: review native hook trust if prompted, then start a new ${tool} session`);
  return true;
}

export function installDesloppify(writer: InstallerFiles, source: string): void {
  if (executable("desloppify")) {
    console.log("Keep installed Desloppify CLI; upstream owns its version");
    return;
  }
  const windows = process.platform === "win32";
  const environment = join(writer.data, "desloppify");
  const scripts = join(environment, windows ? "Scripts" : "bin");
  const command = join(scripts, windows ? "desloppify.exe" : "desloppify");
  const link = join(writer.home, ".local", "bin", "desloppify");
  if (!windows && present(link) && (!isLink(link) || linkOrigin(link) !== resolve(command))) {
    throw new Error(`Refusing to replace existing executable: ${link}`);
  }
  console.log("Install isolated Desloppify CLI from upstream HEAD; no upstream setup or hooks");
  if (writer.dryRun) return;
  if (existsSync(environment) && !existsSync(join(environment, "pyvenv.cfg"))) {
    rmSync(environment, { recursive: true });
  }
  if (!existsSync(command)) {
    const python = executable("python3") ?? executable("python");
    if (!python) throw new Error("Desloppify requires Python to create its isolated environment");
    run(python, ["-m", "venv", environment]);
  }
  run(join(scripts, windows ? "python.exe" : "python"), ["-m", "pip", "install", "--upgrade", `${source}[full]`]);
  run(command, ["--version"]);
  if (windows) console.log(`PENDING: add ${scripts} to PATH to run desloppify`);
  else if (!isLink(link)) {
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(command, link);
  }
}

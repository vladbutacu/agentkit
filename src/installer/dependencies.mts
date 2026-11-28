import { parse } from "smol-toml";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { gitCheckout, run } from "./git.mjs";
import { type InstallerFiles, isLink, isObject, linkOrigin, present, readJson, readText, resolved } from "./files.mts";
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

function nativeSettings(paths: InstallPaths, tool: "claude" | "codex"): Record<string, unknown> | undefined {
  const config = tool === "codex" ? join(paths.codex, "config.toml") : join(paths.claude, "settings.json");
  if (!existsSync(config)) return undefined;
  return tool === "codex" ? parse(readText(config)) : readJson(config);
}

function nativePluginStates(settings: Record<string, unknown>, tool: "claude" | "codex"): Record<string, unknown> {
  const entries = tool === "codex" ? settings.plugins : settings.enabledPlugins;
  if (!isObject(entries)) return {};
  return tool === "claude" ? entries : Object.fromEntries(Object.entries(entries).map(([id, state]) =>
    [id, isObject(state) ? state.enabled : undefined]));
}

export function enabledNativePlugins(paths: InstallPaths, tool: "claude" | "codex", name: string): string[] | undefined {
  const settings = nativeSettings(paths, tool);
  if (!settings) return undefined;
  return Object.entries(nativePluginStates(settings, tool))
    .filter(([id, enabled]) => id.split("@")[0] === name && enabled === true)
    .map(([id]) => id);
}

type NativeHost = "claude" | "codex";
const codexMigration = "codex-marketplace-migration.json";
const agentkitOrigin = /^https:\/\/github\.com\/VladButacu\/agentkit(?:\.git)?\/?$/i;

function ownedGitSource(paths: InstallPaths, source: string): boolean {
  if (agentkitOrigin.test(source)) return true;
  try {
    return run("git", [...gitCheckout(paths.repo), "config", "--get", "remote.origin.url"]) === source;
  } catch {
    return false;
  }
}

function marketplaceSettings(settings: Record<string, unknown>, tool: NativeHost, marketplace: string): Record<string, unknown> | undefined {
  const entries = tool === "codex" ? settings.marketplaces : settings.extraKnownMarketplaces;
  const entry = isObject(entries) ? entries[marketplace] : undefined;
  return isObject(entry) ? entry : undefined;
}

function pinnedMarketplace(paths: InstallPaths, settings: Record<string, unknown>, tool: NativeHost): {
  legacy?: string;
  local?: boolean;
  unrelated?: boolean;
} {
  const entry = marketplaceSettings(settings, tool, "agentkit");
  if (!entry) {
    if (tool === "claude") {
      const cached = readJson(join(paths.claude, "plugins", "known_marketplaces.json"));
      return Object.hasOwn(cached, "agentkit") ? { unrelated: true } : {};
    }
    const pending = readJson(join(paths.state, codexMigration));
    if (pending.repo === resolved(paths.repo) && typeof pending.remote === "string" && ownedGitSource(paths, pending.remote)) {
      return { legacy: pending.remote };
    }
    return {};
  }
  const source = tool === "codex" ? entry : entry.source;
  if (isObject(source)) {
    const location = tool === "codex" && source.source_type === "local" ? source.source
      : source.source === "directory" ? source.path : undefined;
    if (typeof location === "string" && isAbsolute(location) && resolved(location) === resolved(paths.repo)) {
      return { local: true };
    }
    const remote = tool === "codex" && source.source_type === "git" ? source.source
      : source.source === "git" ? source.url : undefined;
    if (typeof remote === "string" && !source.ref && !source.sparse_paths && !source.sparsePaths && ownedGitSource(paths, remote)) {
      return { legacy: remote };
    }
  }
  return { unrelated: true };
}

export function agentkitMarketplaceOwnership(paths: InstallPaths, tool: NativeHost): "owned" | "foreign" | "unconfigured" {
  const source = pinnedMarketplace(paths, nativeSettings(paths, tool) ?? {}, tool);
  if (source.legacy || source.local) return "owned";
  return source.unrelated ? "foreign" : "unconfigured";
}

function repointMarketplace(
  writer: InstallerFiles, paths: InstallPaths, tool: NativeHost, repository: string, legacy: string,
): void {
  if (tool === "claude") {
    const before = marketplaceSettings(nativeSettings(paths, tool) ?? {}, tool, "agentkit");
    run(tool, ["plugin", "marketplace", "add", repository, "--scope", "user"]);
    const settings = nativeSettings(paths, tool) ?? {};
    const current = marketplaceSettings(settings, tool, "agentkit");
    if (before && current && isObject(settings.extraKnownMarketplaces)) {
      writer.writeJson(join(paths.claude, "settings.json"), {
        ...settings,
        extraKnownMarketplaces: {
          ...settings.extraKnownMarketplaces,
          agentkit: { ...current, ...before, source: current.source },
        },
      });
    }
    return;
  }
  const marker = join(paths.state, codexMigration);
  writer.writeStateJson(codexMigration, { repo: resolved(paths.repo), remote: legacy });
  if (marketplaceSettings(nativeSettings(paths, tool) ?? {}, tool, "agentkit")) {
    run(tool, ["plugin", "marketplace", "remove", "agentkit"]);
  }
  try {
    run(tool, ["plugin", "marketplace", "add", repository]);
  } catch (error) {
    if (!marketplaceSettings(nativeSettings(paths, tool) ?? {}, tool, "agentkit")) {
      try {
        run(tool, ["plugin", "marketplace", "add", legacy]);
      } catch (restoreError) {
        throw new Error("Could not register the pinned Codex marketplace or restore its previous source. Retry the install.", { cause: restoreError });
      }
    }
    if (existsSync(marker)) writer.removeFile(marker);
    throw new Error("Could not register the pinned Codex marketplace. Retry the install.", { cause: error });
  }
  if (existsSync(marker)) writer.removeFile(marker);
}

export function nativePlugin(
  writer: InstallerFiles, paths: InstallPaths, tool: NativeHost,
  name: string, repository: string, marketplace = name, refresh = false, preserveDisabled = refresh,
): boolean {
  const settings = nativeSettings(paths, tool) ?? {};
  const states = nativePluginStates(settings, tool);
  const id = `${name}@${marketplace}`;
  const existing = Object.keys(states).filter((key) => key.split("@")[0] === name && states[key] === true);
  if (preserveDisabled && states[id] === false && !existing.length) {
    console.log(`Keep native ${tool} plugin ${id} disabled`);
    return true;
  }
  if (existing.length > 1) throw new Error(`Multiple enabled ${name} plugins in ${tool}; choose one native installation`);
  const active = existing[0];
  const pinned = name === "agentkit" && marketplace === name && repository === paths.repo;
  const source = pinned ? pinnedMarketplace(paths, settings, tool) : {};
  if (source.unrelated) {
    console.log(`Keep the existing ${tool} marketplace named ${marketplace}`);
    return !!active;
  }
  if (active && (active !== id || (!source.legacy && !source.local && (pinned || !refresh)))) {
    console.log(`Keep native ${tool} plugin ${active}; its marketplace owns updates`);
    return true;
  }
  if (!executable(tool)) {
    if (active && source.legacy) throw new Error("Restore the host CLI to finish moving the Agentkit marketplace.");
    if (active) return !refresh;
    console.log(`PENDING: ${tool} CLI unavailable; installing ${name} as skills only`);
    return false;
  }
  const location = pinned ? resolve(repository) : repository;
  const install = ["plugin", tool === "codex" ? "add" : "install", id];
  if (source.legacy || source.local || active) {
    console.log(`Refresh native ${tool} plugin ${id}`);
    if (!writer.dryRun) {
      if (source.legacy) repointMarketplace(writer, paths, tool, location, source.legacy);
      if (active && tool === "claude") {
        if (!source.local && !source.legacy) run(tool, ["plugin", "marketplace", "update", marketplace]);
        run(tool, ["plugin", "update", id, "--scope", "user"]);
      } else {
        const entry = marketplaceSettings(settings, tool, marketplace);
        if (active && !source.legacy && isObject(entry) && entry.source_type === "git") {
          run(tool, ["plugin", "marketplace", "upgrade", marketplace]);
        }
        run(tool, install);
      }
    }
    return true;
  }
  console.log(`Install native ${tool} plugin ${id} from ${location}`);
  if (!writer.dryRun) {
    try {
      if (tool === "codex") mkdirSync(paths.codex, { recursive: true });
      run(tool, ["plugin", "marketplace", "add", location]);
      run(tool, install);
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

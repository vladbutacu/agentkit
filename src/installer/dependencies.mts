import { parse } from "smol-toml";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { gitOrigin, run, runStatus, verifiedGitDirectoryArgs } from "./installer-commands.mts";
import { type InstallerFiles, isLink, readTargetSource, present, readJson, readText, resolved } from "./files.mts";
import { executable } from "../../hooks/runtime/process.mts";
import { isRecord, withCleanup } from "../../hooks/runtime/value.mts";
import { recoveryDiagnostic } from "./diagnostics.mts";
import type { InstallPaths } from "./paths.mts";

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

type GitCheckout = {
  name: string;
  repository: string;
  ref: string;
  target: string;
  replaceStaleCache: boolean;
  receiptKey: string;
};

function compatiblePython(): string | undefined {
  for (const name of ["python3", "python"]) {
    const candidate = executable(name);
    if (!candidate) continue;
    const result = runStatus(candidate, ["--version"]);
    const version = result.stdout.match(/^Python (\d+)\.(\d+)/m);
    if (result.status === 0 && version && (Number(version[1]) > 3 || (version[1] === "3" && Number(version[2]) >= 11))) {
      return candidate;
    }
  }
  return undefined;
}

export function checkout(writer: InstallerFiles, request: GitCheckout): string {
  const { name, repository, ref, target, replaceStaleCache, receiptKey } = request;
  if (!repository.startsWith("https://")) throw new Error(`Expected an https repository URL for ${name}`);
  if (isLink(target)) throw new Error(`Refusing a symlinked dependency checkout: ${target}`);
  if (existsSync(target) && !existsSync(join(target, ".git"))) {
    if (!replaceStaleCache) throw new Error(`Refusing to replace existing folder without a Git checkout: ${target}`);
    console.log(`Replace stale cache ${target}`);
    if (writer.dryRun) return target;
    rmSync(target, { recursive: true });
  }
  if (existsSync(target)) {
    const git = verifiedGitDirectoryArgs(target);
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
    withCleanup(`dependency checkout at ${target}`, () => {
      const source = join(temp, "source");
      run("git", ["init", "-q", source]);
      run("git", ["-C", source, "remote", "add", "origin", repository]);
      run("git", ["-C", source, "fetch", "--depth", "1", "origin", ref]);
      run("git", ["-C", source, "reset", "-q", "--hard", "FETCH_HEAD"]);
      renameSync(source, target);
    }, () => rmSync(temp, { recursive: true, force: true }));
  }
  const sha = run("git", [...verifiedGitDirectoryArgs(target), "rev-parse", "HEAD"]);
  const marker = join(writer.state, "checkouts.json");
  writer.writeStateJson("checkouts.json", { ...readJson(marker), [receiptKey]: { ref, sha } });
  return target;
}

function nativeSettings(writer: InstallerFiles, paths: InstallPaths, tool: NativeHost): Record<string, unknown> | undefined {
  const config = tool === "codex" ? join(paths.tools.codex, "config.toml") : join(paths.tools.claude, "settings.json");
  writer.validateNativePath(config, paths.tools[tool]);
  if (!existsSync(config)) return undefined;
  return tool === "codex" ? parse(readText(config)) : readJson(config);
}

function nativePluginStates(settings: Record<string, unknown>, tool: "claude" | "codex"): Record<string, unknown> {
  const entries = tool === "codex" ? settings.plugins : settings.enabledPlugins;
  if (!isRecord(entries)) return {};
  return tool === "claude" ? entries : Object.fromEntries(Object.entries(entries).map(([id, state]) =>
    [id, isRecord(state) ? state.enabled : undefined]));
}

export function enabledNativePlugins(writer: InstallerFiles, paths: InstallPaths, tool: NativeHost, name: string): string[] | undefined {
  const settings = nativeSettings(writer, paths, tool);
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
  return gitOrigin(paths.repo) === source;
}

function marketplaceSettings(settings: Record<string, unknown>, tool: NativeHost, marketplace: string): Record<string, unknown> | undefined {
  const entries = tool === "codex" ? settings.marketplaces : settings.extraKnownMarketplaces;
  const entry = isRecord(entries) ? entries[marketplace] : undefined;
  return isRecord(entry) ? entry : undefined;
}

type MarketplaceOwnership =
  | { kind: "unconfigured" }
  | { kind: "owned-local" }
  | { kind: "owned-legacy"; remote: string }
  | { kind: "foreign" };

function pinnedMarketplace(writer: InstallerFiles, paths: InstallPaths, settings: Record<string, unknown>, tool: NativeHost): MarketplaceOwnership {
  const entry = marketplaceSettings(settings, tool, "agentkit");
  if (!entry) {
    if (tool === "claude") {
      const cache = join(paths.tools.claude, "plugins", "known_marketplaces.json");
      writer.validateNativePath(cache, paths.tools.claude);
      const cached = readJson(cache);
      return Object.hasOwn(cached, "agentkit") ? { kind: "foreign" } : { kind: "unconfigured" };
    }
    const pending = readJson(join(paths.state, codexMigration));
    if (pending.repo === resolved(paths.repo) && typeof pending.remote === "string" && ownedGitSource(paths, pending.remote)) {
      return { kind: "owned-legacy", remote: pending.remote };
    }
    return { kind: "unconfigured" };
  }
  const source = tool === "codex" ? entry : entry.source;
  if (isRecord(source)) {
    const location = tool === "codex" && source.source_type === "local" ? source.source
      : source.source === "directory" ? source.path : undefined;
    if (typeof location === "string" && isAbsolute(location) && resolved(location) === resolved(paths.repo)) {
      return { kind: "owned-local" };
    }
    const remote = tool === "codex" && source.source_type === "git" ? source.source
      : source.source === "git" ? source.url : undefined;
    if (typeof remote === "string" && !source.ref && !source.sparse_paths && !source.sparsePaths && ownedGitSource(paths, remote)) {
      return { kind: "owned-legacy", remote };
    }
  }
  return { kind: "foreign" };
}

export function agentkitMarketplaceOwnership(writer: InstallerFiles, paths: InstallPaths, tool: NativeHost): "owned" | "foreign" | "unconfigured" {
  const source = pinnedMarketplace(writer, paths, nativeSettings(writer, paths, tool) ?? {}, tool);
  if (source.kind === "owned-legacy" || source.kind === "owned-local") return "owned";
  return source.kind === "foreign" ? "foreign" : "unconfigured";
}

function repointMarketplace(
  writer: InstallerFiles, paths: InstallPaths, tool: NativeHost, repository: string, legacy: string,
): void {
  if (tool === "claude") {
    const before = marketplaceSettings(nativeSettings(writer, paths, tool) ?? {}, tool, "agentkit");
    run(tool, ["plugin", "marketplace", "add", repository, "--scope", "user"]);
    const settings = nativeSettings(writer, paths, tool) ?? {};
    const current = marketplaceSettings(settings, tool, "agentkit");
    if (before && current && isRecord(settings.extraKnownMarketplaces)) {
      writer.writeJson(join(paths.tools.claude, "settings.json"), {
        ...settings,
        extraKnownMarketplaces: {
          ...settings.extraKnownMarketplaces,
          agentkit: { ...current, ...before, source: current.source },
        },
      }, paths.tools.claude);
    }
    return;
  }
  const marker = join(paths.state, codexMigration);
  writer.writeStateJson(codexMigration, { repo: resolved(paths.repo), remote: legacy });
  if (marketplaceSettings(nativeSettings(writer, paths, tool) ?? {}, tool, "agentkit")) {
    run(tool, ["plugin", "marketplace", "remove", "agentkit"]);
  }
  try {
    run(tool, ["plugin", "marketplace", "add", repository]);
  } catch (error) {
    try {
      if (!marketplaceSettings(nativeSettings(writer, paths, tool) ?? {}, tool, "agentkit")) {
        run(tool, ["plugin", "marketplace", "add", legacy]);
      }
      if (existsSync(marker)) writer.removeFile(marker);
    } catch (recoveryError) {
      throw new Error(`Could not register the pinned Codex marketplace (${recoveryDiagnostic(error)}); recovery failed while trying to restore its previous source or clear migration state (${recoveryDiagnostic(recoveryError)}). Retry the install.`,
        { cause: new AggregateError([error, recoveryError]) });
    }
    throw new Error(`Could not register the pinned Codex marketplace (${recoveryDiagnostic(error)}); the previous marketplace state was restored. Retry the install.`, { cause: error });
  }
  if (existsSync(marker)) writer.removeFile(marker);
}

export type NativePluginInstall = {
  name: string;
  repository: string;
  marketplace?: string;
  policy: "install" | "managed-refresh" | "preserve-disabled";
};

export function reconcileNativePlugin(
  writer: InstallerFiles, paths: InstallPaths, tool: NativeHost, install: NativePluginInstall,
): boolean {
  const { name, repository, marketplace = name, policy } = install;
  const refresh = policy === "managed-refresh";
  const preserveDisabled = policy !== "install";
  const settings = nativeSettings(writer, paths, tool) ?? {};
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
  const source: MarketplaceOwnership = pinned ? pinnedMarketplace(writer, paths, settings, tool) : { kind: "unconfigured" };
  if (source.kind === "foreign") {
    console.log(`Keep the existing ${tool} marketplace named ${marketplace}`);
    return !!active;
  }
  const owned = source.kind === "owned-legacy" || source.kind === "owned-local";
  if (active && (active !== id || (!owned && (pinned || !refresh)))) {
    console.log(`Keep native ${tool} plugin ${active}; its marketplace owns updates`);
    return true;
  }
  if (!executable(tool)) {
    if (active && source.kind === "owned-legacy") throw new Error("Restore the host CLI to finish moving the Agentkit marketplace.");
    if (active) return !refresh;
    console.log(`PENDING: ${tool} CLI unavailable; installing ${name} as skills only`);
    return false;
  }
  const location = pinned ? resolve(repository) : repository;
  const installArgs = ["plugin", tool === "codex" ? "add" : "install", id];
  if (owned || active) {
    console.log(`Refresh native ${tool} plugin ${id}`);
    if (!writer.dryRun) {
      if (source.kind === "owned-legacy") {
        repointMarketplace(writer, paths, tool, location, source.remote);
      } else if (active && tool === "claude" && source.kind === "unconfigured") {
        run(tool, ["plugin", "marketplace", "update", marketplace]);
      } else if (active && tool === "codex") {
        const entry = marketplaceSettings(settings, tool, marketplace);
        const marketplaceSource = isRecord(entry?.source) ? entry.source : entry;
        if (source.kind !== "owned-local" && marketplaceSource?.source_type === "git") {
          run(tool, ["plugin", "marketplace", "upgrade", marketplace]);
        }
      }
      if (active && tool === "claude") run(tool, ["plugin", "update", id, "--scope", "user"]);
      else run(tool, installArgs);
    }
    return true;
  }
  console.log(`Install native ${tool} plugin ${id} from ${location}`);
  if (!writer.dryRun) {
    try {
      if (tool === "codex") mkdirSync(paths.tools.codex, { recursive: true });
      run(tool, ["plugin", "marketplace", "add", location]);
      run(tool, installArgs);
    } catch (error) {
      console.log(`PENDING: native ${tool} install failed (${error instanceof Error ? error.message : error}); using skills fallback`);
      return false;
    }
  }
  console.log(`PENDING: review native hook trust if prompted, then start a new ${tool} session`);
  return true;
}

export function installDesloppify(writer: InstallerFiles, source: string, ref = "HEAD"): void {
  const windows = process.platform === "win32";
  const environment = join(writer.data, "desloppify");
  const scripts = join(environment, windows ? "Scripts" : "bin");
  const command = join(scripts, windows ? "desloppify.exe" : "desloppify");
  const link = join(writer.home, ".local", "bin", "desloppify");
  const installed = executable("desloppify") ?? (windows ? undefined : executable("desloppify", dirname(link)));
  if (installed && resolved(installed) !== resolved(command)) {
    console.log("Keep installed Desloppify CLI; upstream owns its version");
    return;
  }
  const checkout = readJson(join(writer.state, "checkouts.json")).desloppify;
  const sha = isRecord(checkout) && typeof checkout.sha === "string" ? checkout.sha : undefined;
  const installedPin = readJson(join(writer.state, "desloppify-install.json"));
  if (!windows && present(link) && (!isLink(link) || readTargetSource(link) !== resolve(command))) {
    throw new Error(`Refusing to replace existing executable: ${link}`);
  }
  if (sha && installedPin.ref === ref && installedPin.sha === sha && existsSync(command)) {
    if (!windows && !isLink(link)) {
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(command, link);
    }
    console.log(`Keep managed Desloppify CLI at ${ref}`);
    return;
  }
  console.log(`Install isolated Desloppify CLI from ${ref} at ${source}; no upstream setup or hooks`);
  if (writer.dryRun) return;
  if (existsSync(environment) && !existsSync(join(environment, "pyvenv.cfg"))) {
    rmSync(environment, { recursive: true });
  }
  if (!existsSync(command)) {
    const python = compatiblePython();
    if (!python) throw new Error("Managed Desloppify requires Python 3.11 or newer to create its isolated environment");
    run(python, ["-m", "venv", environment]);
  }
  run(join(scripts, windows ? "python.exe" : "python"), ["-m", "pip", "install", "--upgrade", `${source}[full]`]);
  run(command, ["--version"]);
  if (sha) writer.writeStateJson("desloppify-install.json", { ref, sha });
  if (windows) console.log(`PENDING: add ${scripts} to PATH to run desloppify`);
  else if (!isLink(link)) {
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(command, link);
  }
}

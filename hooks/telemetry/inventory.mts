import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readSync, readlinkSync, readdirSync, realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import { parse } from "smol-toml";
import { ownsControlServiceLauncher } from "../../src/installer/control-service.mts";
import { isRecord } from "../runtime/value.mts";
import { detectTools, installPaths, tools } from "../runtime/tool-paths.mts";
import { iterateEvents } from "./store.mts";

export function sessionRoots(state?: string, roots?: Partial<Record<"crew" | "pi", string>>) {
  const paths = installPaths(fileURLToPath(new URL("../../", import.meta.url)));
  const delivery = readRecord(join(state ?? paths.state, "delivery.json"));
  if (delivery.complete !== true || !isRecord(delivery.resolved)) return {};
  const tools = roots ?? paths.tools;
  return {
    crew: delivery.resolved.crew === "links" ? tools.crew : undefined,
    pi: delivery.resolved.pi === "plugin" || delivery.resolved.pi === "links" ? tools.pi : undefined,
  };
}

type InventoryOptions = { repo?: string; state?: string; telemetry?: string; toolPaths?: Partial<Record<string, string>> };
type JsonRecord = Record<string, unknown>;

function smallFile(path: string) {
  const sizeLimit = 1024 * 1024;
  const entry = lstatSync(path);
  if (!entry.isFile() || entry.size > sizeLimit) throw new RangeError("Unsafe inventory evidence");
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.size > sizeLimit) throw new RangeError("Unsafe inventory evidence");
    const buffer = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(file, buffer, offset, buffer.length - offset, offset);
      if (!count) break;
      offset += count;
    }
    if (offset !== info.size) throw new Error("Inventory evidence changed while reading");
    return buffer.subarray(0, offset);
  } finally {
    closeSync(file);
  }
}

function readRecord(path: string): JsonRecord {
  try {
    const value: unknown = JSON.parse(smallFile(path).toString("utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
  } catch { return {}; }
}

function matchesCopy(target: string, source: string, root = true): boolean {
  const actual = lstatSync(target);
  const expected = statSync(source);
  if (actual.isDirectory() && expected.isDirectory()) {
    const names = readdirSync(target).filter((name) => !root || name !== ".agentkit-source").sort();
    const expectedNames = readdirSync(source).sort();
    return names.length === expectedNames.length && names.every((name, i) =>
      name === expectedNames[i] && matchesCopy(join(target, name), join(source, name), false));
  }
  return actual.isFile() && expected.isFile() && actual.size === expected.size &&
    smallFile(target).equals(smallFile(source));
}

function projectionStatus(target: string, expectedSource: string): string {
  try {
    const info = lstatSync(target, { throwIfNoEntry: false });
    if (!info) return "missing";
    const source = info.isSymbolicLink() ? resolve(dirname(target), readlinkSync(target))
      : smallFile(join(target, ".agentkit-source")).toString("utf8").trim();
    if (!isAbsolute(source)) return "unmanaged";
    if (!existsSync(source) || !existsSync(expectedSource) || realpathSync(source) !== realpathSync(expectedSource)) {
      return info.isSymbolicLink() && existsSync(source) ? "unmanaged" : "drifted";
    }
    return info.isSymbolicLink() || matchesCopy(target, expectedSource) ? "enabled" : "drifted";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "unmanaged" : "unknown";
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && /^[a-z][a-z0-9-]*$/.test(item)).sort() : [];
}

function packageVersion(value: unknown): string | undefined {
  return typeof value === "string" && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(value) ? value : undefined;
}

function crewRoots(path: string): string[] {
  const skills = readRecord(join(path, "config.json")).skills;
  const roots = isRecord(skills) && Array.isArray(skills.extra_paths) ? skills.extra_paths : [];
  return roots.filter((root): root is string => typeof root === "string" && isAbsolute(root)).map((root) => {
    try { return realpathSync(root); } catch { return resolve(root); }
  });
}

function targetSource(target: string) {
  try {
    return lstatSync(target).isSymbolicLink() ? resolve(dirname(target), readlinkSync(target))
      : smallFile(join(target, ".agentkit-source")).toString("utf8").trim();
  } catch {
    return undefined;
  }
}

function linkedCoreStatus(path: string, repo: string): string {
  try {
    const root = join(repo, "skills");
    const names = readdirSync(root).filter((name) => statSync(join(root, name, "SKILL.md"), { throwIfNoEntry: false })?.isFile());
    const evidence = names.map((name) => projectionStatus(join(path, "skills", name), join(root, name)));
    if (!evidence.length || evidence.includes("unknown")) return "unknown";
    if (evidence.every((status) => status === "enabled")) return "current";
    if (evidence.every((status) => status === "missing")) return "missing";
    return "drifted";
  } catch {
    return "unknown";
  }
}

function codexEvidence(path: string, repo: string) {
  try {
    const settings = parse(smallFile(join(path, "config.toml")).toString("utf8"));
    const plugin = isRecord(settings.plugins) ? settings.plugins["agentkit@agentkit"] : undefined;
    if (!isRecord(plugin)) return { status: "missing" };
    if (plugin.enabled === false) return { status: "disabled" };
    const source = isRecord(settings.marketplaces) ? settings.marketplaces.agentkit : undefined;
    if (!isRecord(source) || source.source_type !== "local" || typeof source.source !== "string" ||
      !isAbsolute(source.source) || realpathSync(source.source) !== realpathSync(repo)) return { status: "unmanaged" };
    const cache = join(path, "plugins", "cache", "agentkit", "agentkit");
    const versions = readdirSync(cache).flatMap((name) => {
      const manifest = readRecord(join(cache, name, ".codex-plugin", "plugin.json"));
      const value = manifest.name === "agentkit" ? packageVersion(manifest.version) : undefined;
      return value ? [value] : [];
    });
    return versions.length === 1 ? { status: "installed", version: versions[0] } : { status: "unknown" };
  } catch (error) {
    return { status: (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unknown" };
  }
}

/** Version of the local Agentkit package a Pi profile lists in settings.json packages. */
function piEvidence(path: string): string | undefined {
  const packages = readRecord(join(path, "settings.json")).packages;
  if (!Array.isArray(packages)) return undefined;
  for (const entry of packages) {
    const source = typeof entry === "string" ? entry : isRecord(entry) ? entry.source : undefined;
    if (typeof source !== "string" || /^(npm|git):|^[a-z]+:\/\//i.test(source)) continue;
    const manifest = readRecord(join(resolve(path, source), ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit") return packageVersion(manifest.version);
  }
  return undefined;
}

function toolEvidence(path: string, id: string, mode: string, repo: string, current?: string) {
  if (mode === "links") {
    const skillsRoot = join(repo, "skills");
    const hasCrewCore = id === "crew" && crewRoots(path).includes(skillsRoot) && existsSync(join(skillsRoot, "design", "SKILL.md"));
    const status = id === "crew" ? (hasCrewCore ? "current" : "missing") : linkedCoreStatus(path, repo);
    return { status, version: status === "current" && current ? { value: current, status } : null };
  }
  let version: string | undefined;
  let disabled = false;
  if (id === "codex") {
    const observed = codexEvidence(path, repo);
    if (!observed.version) return { status: observed.status, version: null };
    version = observed.version;
  }
  if (id === "pi") version = piEvidence(path);
  if (id === "cursor") {
    const manifest = readRecord(join(path, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"));
    if (manifest.name === "agentkit") version = packageVersion(manifest.version);
  }
  if (id === "claude") {
    const enabled = readRecord(join(path, "settings.json")).enabledPlugins;
    disabled = isRecord(enabled) && enabled["agentkit@agentkit"] === false;
    const plugins = readRecord(join(path, "plugins", "installed_plugins.json")).plugins as JsonRecord | undefined;
    const entries = plugins?.["agentkit@agentkit"];
    if (Array.isArray(entries) && entries.length === 1 && typeof entries[0]?.installPath === "string" && existsSync(entries[0].installPath)) {
      version = packageVersion(entries[0].version);
    }
  }
  const status = !version || !current ? "unknown" : version === current ? "current" : "drifted";
  return { status: disabled ? "disabled" : status, version: version ? { value: version, status } : null };
}

function observedVersions(directory: string) {
  const versions = new Map<string, { value: string; observedAt: number }>();
  try {
    for (const event of iterateEvents({ kind: "plugin-version", descending: true }, directory)) {
      if (event.name && !versions.has(event.host)) versions.set(event.host, { value: event.name, observedAt: event.at });
    }
  } catch {
    return new Map<string, { value: string; observedAt: number }>();
  }
  return versions;
}

function installationRoot(fallback: string, state: string, home: string, toolPaths: NonNullable<InventoryOptions["toolPaths"]>): string {
  const recorded = readRecord(join(state, "installation.json")).repo ?? managedInstallationRoot(state);
  const configured = readRecord(join(state, "update-schedule.json")).repo;
  const skillsRoots = Object.entries(toolPaths).flatMap(([tool, path]) => {
    if (!path) return [];
    if (tool === "crew") return crewRoots(path).filter((root) => basename(root) === "skills");
    const source = targetSource(join(path, "skills", "design"));
    return source && isAbsolute(source) && basename(source) === "design" && basename(dirname(source)) === "skills" ? [dirname(source)] : [];
  });
  const candidates = [recorded, configured, ...skillsRoots.map(dirname), join(home, ".agentkit")];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !isAbsolute(candidate)) continue;
    const manifest = readRecord(join(candidate, ".codex-plugin", "plugin.json"));
    if (manifest.name === "agentkit" && packageVersion(manifest.version)) return realpathSync(candidate);
  }
  return fallback;
}

export function managedInstallationRoot(stateOverride?: string) {
  const local = fileURLToPath(new URL("../../", import.meta.url));
  const paths = installPaths(local);
  const state = stateOverride ?? paths.state;
  const receipt = join(state, "installation.json");
  try {
    const repo = lstatSync(receipt, { throwIfNoEntry: false })
      ? readRecord(receipt).repo : ownsControlServiceLauncher({ ...paths, state }) ? local : undefined;
    if (typeof repo !== "string" || !isAbsolute(repo)) return;
    const manifest = readRecord(join(repo, ".codex-plugin", "plugin.json"));
    if (manifest.name !== "agentkit" || !packageVersion(manifest.version)) return;
    const source = realpathSync(repo);
    const worker = lstatSync(join(source, "hooks", "runtime", "install.mjs"));
    return worker.isFile() ? source : undefined;
  } catch {
    return;
  }
}

export function readInstallationInventory(options: InventoryOptions = {}) {
  const defaultRepo = fileURLToPath(new URL("../../", import.meta.url));
  const suppliedRepo = resolve(options.repo ?? defaultRepo);
  const paths = installPaths(suppliedRepo);
  const state = options.state ?? paths.state;
  const root = options.toolPaths ?? paths.tools;
  const repo = installationRoot(suppliedRepo, state, options.state ? dirname(state) : paths.home, root);
  let detectedTools: ReadonlySet<string> | undefined;
  try {
    if (!options.toolPaths) detectedTools = detectTools(paths);
  } catch {
    // Managed projections still provide evidence when environment detection fails.
  }
  const runtime = observedVersions(options.telemetry ?? join(state, "telemetry"));
  const selection = readRecord(join(state, "plugins.json"));
  const selected = strings(selection.selected);
  const savedDelivery = readRecord(join(state, "delivery.json"));
  const resolvedDelivery = savedDelivery.resolved !== null && typeof savedDelivery.resolved === "object"
    ? savedDelivery.resolved as Record<string, unknown> : {};
  const savedProfiles = readRecord(join(state, "vault-profiles.json")).tools;
  const current = packageVersion(readRecord(join(repo, ".codex-plugin", "plugin.json")).version);
  const cachedPlugins = Object.entries(readRecord(join(state, "checkouts.json"))).flatMap(([id, value]) => {
    if (!value || typeof value !== "object") return [];
    const { ref, sha } = value as JsonRecord;
    return typeof ref === "string" && typeof sha === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)
      ? [{ id, ref, revision: sha }] : [];
  });
  return {
    agentkit: { version: current ?? "unknown" },
    globalSelection: { features: selected, offered: strings(selection.offered) },
    cachedPlugins,
    tools: tools.map((id) => {
      const path = root[id];
      const detected = detectedTools?.has(id) ?? Boolean(path && existsSync(path));
      const mode = resolvedDelivery[id];
      const delivery = mode === "plugin" || mode === "links" ? mode : null;
      const enrolled = delivery !== null && savedDelivery.complete !== false;
      const features = [...new Set(["obsidian", ...selected])].map((feature) => {
        let status = "unknown";
        if (!path) status = "missing";
        else if (feature === "desloppify") status = "enabled"; // Only selected features are listed, so this one is selected.
        else if (feature === "obsidian" && id === "crew") {
          const expected = join(repo, "features", "obsidian");
          status = crewRoots(path).includes(expected) && existsSync(join(expected, "vault", "SKILL.md"))
            ? "enabled" : "missing";
        } else if (feature === "obsidian") {
          status = projectionStatus(join(path, "skills", "vault"), join(repo, "features", "obsidian", "vault"));
        }
        const configured = feature === "obsidian" && isRecord(savedProfiles) && typeof savedProfiles[id] === "boolean"
          ? savedProfiles[id] : undefined;
        const managed = feature === "obsidian" && ["codex", "claude", "cursor", "crew", "kilo", "opencode", "vibe", "freehand", "pi"].includes(id);
        return { id: feature, status, managed, scope: feature === "desloppify" ? "shared" : "per-tool",
          ...(!managed && feature === "obsidian" ? { controlNotice: "Kiro CLI and Kiro IDE share Agentkit's skill root. Change Vault for both through setup." } : {}),
          ...(feature === "desloppify" ? { controlNotice: "Desloppify is a shared CLI dependency. Change it in Agentkit setup." } : {}),
          ...(configured === undefined ? {} : { configured }) };
      });
      const evidence = path && delivery ? toolEvidence(path, id, delivery, repo, current) : undefined;
      const sharedKiro = (id === "kiro-cli" && Boolean(resolvedDelivery["kiro-ide"])) ||
        (id === "kiro-ide" && Boolean(resolvedDelivery["kiro-cli"]));
      const actions = !detected && !enrolled ? [] : enrolled
        ? [{ id: "repair" }, ...(!sharedKiro ? [{ id: "remove" }] : []), ...(id === "claude" || id === "codex" || id === "cursor"
          ? [{ id: "delivery", value: "native" }] : []), { id: "delivery", value: "links" }]
        : [{ id: "install" }];
      const featureNotice = sharedKiro ? ["Kiro CLI and Kiro IDE share Agentkit's skill root. Remove both together through setup."] : [];
      const hostActions = delivery === "plugin" && (id === "claude" || id === "codex" || id === "cursor")
        ? [`Open ${id === "claude" ? "Claude Code" : id === "codex" ? "Codex" : "Cursor"} to manage this plugin.`]
        : featureNotice;
      return { id, detected, enrolled, delivery, features, version: evidence?.version ?? null,
        status: delivery && !enrolled ? "incomplete" : evidence?.status ?? (detected ? "unmanaged" : "missing"),
        runningVersion: runtime.get(id) ?? null, actions, hostActions };
    }),
  };
}

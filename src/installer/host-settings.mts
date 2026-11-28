import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { proseInstruction } from "../../hooks/runtime/prose-instruction.mjs";
import { run } from "./git.mjs";
import { InstallerFiles, isLink, isObject, present, readJson, readText, resolved, within, type JsonObject } from "./files.mjs";
import { block, foreignInstructions, stripInstructions, syncInstructions } from "./instructions.mjs";
import { executable, type InstallPaths, type Tool } from "./paths.mjs";
import { kiroAgentFile } from "./subagents.mjs";

export const rulesPath = (paths: InstallPaths): string => join(paths.repo, "instructions", "global.md");
export const formerRules = (paths: InstallPaths): string => join(paths.repo, "AGENTS.md");
const portable = (path: string): string => path.replaceAll("\\", "/");

export function instructionFiles(paths: InstallPaths, selected: ReadonlySet<Tool>): Map<string, string> {
  const found = new Map<string, string>();
  if (selected.has("codex")) found.set(join(paths.codex, "AGENTS.md"), readText(rulesPath(paths)));
  if (selected.has("claude")) found.set(join(paths.claude, "CLAUDE.md"), "@" + portable(rulesPath(paths)).replaceAll(" ", "\\ "));
  return found;
}

export function localNotes(writer: InstallerFiles, paths: InstallPaths): void {
  const old = join(paths.repo, "AGENTS.local.md");
  const target = join(paths.config, "agentkit", "AGENTS.local.md");
  if (!statSync(old, { throwIfNoEntry: false })?.isFile()) return;
  if (present(target)) {
    console.log(`PENDING: merge ${old} into ${target}, then delete ${old}`);
    return;
  }
  console.log(`Move ${old} to ${target}`);
  if (writer.dryRun) return;
  mkdirSync(dirname(target), { recursive: true });
  try {
    renameSync(old, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    cpSync(old, target, { errorOnExist: true, force: false });
    unlinkSync(old);
  }
}

export function syncKiroAgent(writer: InstallerFiles, paths: InstallPaths, remove = false): void {
  const path = kiroAgentFile(paths);
  const current = "file://" + portable(rulesPath(paths));
  const former = "file://" + portable(formerRules(paths));
  if (remove) {
    if (existsSync(path)) {
      const existing = readJson(path);
      if (existing.name === "agentkit" && Array.isArray(existing.resources) &&
          existing.resources.some((resource: unknown) => resource === current || resource === former)) writer.removeFile(path);
    }
    return;
  }
  if (!existsSync(path)) {
    writer.writeJson(path, {
      name: "agentkit", description: "Kiro CLI agent for agentkit: shared instructions and skills",
      resources: [current, "file://.kiro/steering/**/*.md", "skill://~/.kiro/skills/*/SKILL.md"],
      tools: ["*"], allowedTools: [], includeMcpJson: true,
    });
    return;
  }
  const config = readJson(path);
  if (Array.isArray(config.resources) && config.resources.includes(former)) {
    writer.writeJson(path, { ...config, resources: config.resources.map((item: unknown) => item === former ? current : item) });
  }
}

function childObject(parent: JsonObject, key: string): JsonObject {
  const prior = parent[key];
  if (isObject(prior)) return prior;
  if (prior !== undefined) throw new Error(`Expected an object for ${key}`);
  const value: JsonObject = {};
  parent[key] = value;
  return value;
}

function childList(value: unknown, name: string): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  throw new Error(`Expected a list for ${name}`);
}

function updateCommand(hook: unknown, paths: InstallPaths): boolean {
  if (!isObject(hook) || typeof hook.command !== "string") return false;
  const args: unknown[] = Array.isArray(hook.args) ? hook.args : [];
  if (args[0] === join(paths.repo, "hooks", "runtime", "release.mjs")) return true;
  return args[0] === join(paths.repo, "scripts", "install.py") && args[1] === "--check-update";
}

export function syncUpdateHook(settings: JsonObject, paths: InstallPaths, enabled: boolean): void {
  if (settings.hooks === undefined && !enabled) return;
  const hooks = childObject(settings, "hooks");
  const groups = childList(hooks.SessionStart, "SessionStart").flatMap((group: unknown): unknown[] => {
    if (!isObject(group) || !Array.isArray(group.hooks)) return [group];
    const remaining: unknown[] = group.hooks.filter((hook: unknown) => !updateCommand(hook, paths));
    if (remaining.length === group.hooks.length) return [group];
    return remaining.length ? [{ ...group, hooks: remaining }] : [];
  });
  if (enabled) groups.push({
    matcher: "startup",
    hooks: [{
      type: "command", command: process.execPath,
      args: [join(paths.repo, "hooks", "runtime", "release.mjs"), paths.repo, join(paths.state, "update-check.json")],
    }],
  });
  if (groups.length) hooks.SessionStart = groups;
  else delete hooks.SessionStart;
  if (!Object.keys(hooks).length) delete settings.hooks;
}

function managed(path: string, paths: InstallPaths): boolean {
  const full = resolved(path.replace(/^~(?=$|[/\\])/, paths.home));
  return [paths.repo, join(paths.data, "plugins")].some((root) => within(full, resolved(root)));
}

function syncProseFile(writer: InstallerFiles, paths: InstallPaths, file: string): boolean {
  const source = rulesPath(paths);
  const prose = proseInstruction(readText(source));
  if (!prose) return false;
  if (present(file) && (isLink(file) || !statSync(file).isFile() || foreignInstructions(file))) {
    console.log(`PENDING: Keeping unmanaged instructions at ${file}`);
    return false;
  }
  syncInstructions(writer, file, source, prose, "keep");
  return true;
}

function removeProseFile(writer: InstallerFiles, file: string, source?: string): boolean {
  if (!present(file)) return true;
  if (isLink(file) || !statSync(file).isFile()) return false;
  const current = readText(file);
  if (source && !current.split("\n").includes(block(source, "").split("\n", 1)[0]!)) return false;
  const remaining = stripInstructions(current);
  if (remaining === undefined) return false;
  if (remaining) writer.writeText(file, remaining);
  else writer.removeFile(file);
  return !remaining;
}

export function syncKiroProse(writer: InstallerFiles, paths: InstallPaths, remove = false): void {
  const file = join(paths.home, ".kiro", "steering", "agentkit-prose.md");
  if (remove) removeProseFile(writer, file);
  else syncProseFile(writer, paths, file);
}

export function syncKiroCliProfileProse(writer: InstallerFiles, paths: InstallPaths, remove = false): void {
  const profile = paths.kiroCliProfile;
  if (!profile) return;
  const scoped = new InstallerFiles(profile, paths.repo, paths.state, paths.data, writer.dryRun);
  const rule = join(profile, "steering", "agentkit-prose.md");
  const writing = join(profile, "skills", "writing");
  if (remove) {
    removeProseFile(scoped, rule, rulesPath(paths));
    scoped.removeOwned(writing);
    return;
  }
  const source = join(paths.repo, "skills", "writing");
  if (!existsSync(join(source, "SKILL.md"))) return;
  if (present(writing) && !scoped.owned(writing)) {
    console.log(`PENDING: Keeping unmanaged writing skill at ${writing}`);
    return;
  }
  if (syncProseFile(scoped, paths, rule)) scoped.syncLink(writing, source);
}

export function syncCrew(writer: InstallerFiles, paths: InstallPaths, roots: string[], remove = false): void {
  const config = join(paths.tools.crew, "config.json");
  if (remove && !existsSync(config)) return;
  const settings = readJson(config);
  if (remove && !isObject(settings.skills)) return;
  const crew = childObject(settings, "skills");
  const current = new Set(roots.map(resolved));
  const existing = childList(crew.extra_paths, "skills.extra_paths")
    .filter((path) => typeof path !== "string" || !managed(path, paths) || current.has(resolved(path)));
  for (const root of roots) {
    if (!existing.some((path) => typeof path === "string" && resolved(path) === resolved(root))) existing.push(root);
  }
  crew.extra_paths = existing;
  writer.writeJson(config, settings);
  if (!remove) console.log("Crew: external skill roots configured; native projections and specialist scopes preserved");
}

export function opencodeKey(settings: JsonObject): "plugin" | "plugins" {
  if ("plugin" in settings) return "plugin";
  if ("plugins" in settings) return "plugins";
  if ("permission" in settings) return "plugin";
  if ("permissions" in settings) return "plugins";
  const binary = executable("opencode");
  if (!binary) throw new Error("OpenCode version unknown; install its CLI before configuring plugins");
  const major = /\bv?(\d+)\.\d+\.\d+/.exec(run(binary, ["--version"]))?.[1];
  if (!major) throw new Error("Cannot determine OpenCode configuration version");
  return Number(major) >= 2 ? "plugins" : "plugin";
}

export function syncOpenCode(
  writer: InstallerFiles, paths: InstallPaths, upstreams: Readonly<Record<string, string>>, remove = false,
): void {
  const root = paths.tools.opencode;
  const path = join(root, "opencode.json");
  const proseFile = join(root, "agentkit-prose.md");
  if (remove && !existsSync(path)) {
    removeProseFile(writer, proseFile);
    return;
  }
  const companion = join(root, "opencode.jsonc");
  if (!remove && existsSync(companion) && Object.keys(readJson(companion)).some((key) => key !== "$schema")) {
    throw new Error("OpenCode JSONC needs a reviewed structural edit; refusing to guess precedence");
  }
  const settings = readJson(path);
  const instructions = childList(settings.instructions, "OpenCode instructions");
  if (remove) {
    if (removeProseFile(writer, proseFile) && instructions.includes(proseFile)) {
      const remaining = instructions.filter((entry) => entry !== proseFile);
      if (remaining.length) settings.instructions = remaining;
      else delete settings.instructions;
    }
    if (!("plugins" in settings) && !("plugin" in settings)) {
      writer.writeJson(path, settings);
      return;
    }
  }
  const key = opencodeKey(settings);
  const core = join(paths.repo, "hooks", "opencode");
  const pluginRoot = join(paths.data, "plugins");
  const entries = childList(settings[key], `OpenCode ${key}`).filter((entry) =>
    typeof entry !== "string" || (entry !== core && !within(entry, pluginRoot)));
  if (!remove) {
    for (const [name, target] of Object.entries(upstreams)) {
      let source = target;
      if (key === "plugin" && statSync(source, { throwIfNoEntry: false })?.isDirectory()) {
        const script = readdirSync(source).filter((file) => file.endsWith(".mjs")).sort()[0];
        if (script) source = join(source, script);
      }
      if (!entries.some((entry) => {
        const reference = typeof entry === "string" ? entry : isObject(entry) ? entry.package : undefined;
        return typeof reference === "string" && reference.includes(name);
      })) entries.push(source);
    }
    if (key === "plugins") entries.push(core);
    if (syncProseFile(writer, paths, proseFile) && !instructions.includes(proseFile)) {
      settings.instructions = [...instructions, proseFile];
    }
  }
  settings[key] = entries;
  writer.writeJson(path, settings);
}

export function legacyPythonLauncher(paths: InstallPaths): string {
  return join(paths.data, "bin", process.platform === "win32" ? "python.cmd" : "python");
}

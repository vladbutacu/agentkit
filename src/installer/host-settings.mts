import { cpSync, mkdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { proseInstruction } from "../../hooks/runtime/prose-instruction.mts";
import { filterHookGroups, InstallerFiles, isLink, present, readText, resolved, type JsonObject } from "./files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { block, foreignInstructions, stripInstructions, syncInstructions } from "./instructions.mts";
import type { InstallPaths, Tool } from "./paths.mts";

export const rulesPath = (paths: InstallPaths): string => join(paths.repo, "instructions", "global.md");
export const formerRules = (paths: InstallPaths): string => join(paths.repo, "AGENTS.md");
const portable = (path: string): string => path.replaceAll("\\", "/");

export function instructionFiles(paths: InstallPaths, selected: ReadonlySet<Tool>): Map<string, string> {
  const found = new Map<string, string>();
  if (selected.has("codex")) found.set(join(paths.tools.codex, "AGENTS.md"), readText(rulesPath(paths)));
  if (selected.has("claude")) found.set(join(paths.tools.claude, "CLAUDE.md"), "@" + portable(rulesPath(paths)).replaceAll(" ", "\\ "));
  for (const tool of ["vibe", "freehand", "pi"] as const) {
    if (selected.has(tool)) found.set(join(paths.tools[tool], "AGENTS.md"), readText(rulesPath(paths)));
  }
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

export function ensureChildObject(parent: JsonObject, key: string): JsonObject {
  const prior = parent[key];
  if (isRecord(prior)) return prior;
  if (prior !== undefined) throw new Error(`Expected an object for ${key}`);
  const value: JsonObject = {};
  parent[key] = value;
  return value;
}

export function childList(value: unknown, name: string): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  throw new Error(`Expected a list for ${name}`);
}

function updateCommand(hook: unknown, paths: InstallPaths): boolean {
  if (!isRecord(hook) || typeof hook.command !== "string") return false;
  const args: unknown[] = Array.isArray(hook.args) ? hook.args : [];
  if (args[0] === join(paths.repo, "hooks", "runtime", "release.mjs")) return true;
  return args[0] === join(paths.repo, "scripts", "install.py") && args[1] === "--check-update";
}

export function syncUpdateHook(settings: JsonObject, paths: InstallPaths, enabled: boolean): void {
  if (settings.hooks === undefined && !enabled) return;
  const hooks = ensureChildObject(settings, "hooks");
  const groups = filterHookGroups(childList(hooks.SessionStart, "SessionStart"), (hook) => updateCommand(hook, paths));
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

export function syncProseFile(writer: InstallerFiles, paths: InstallPaths, file: string, hostRoot?: string): boolean {
  writer.validateNativeParent(file, hostRoot);
  const source = rulesPath(paths);
  const prose = proseInstruction(readText(source));
  if (!prose) return false;
  if (present(file) && (isLink(file) || !statSync(file).isFile() || foreignInstructions(file, writer, hostRoot))) {
    console.log(`PENDING: Keeping unmanaged instructions at ${file}`);
    return false;
  }
  syncInstructions(writer, file, source, prose, "keep", source, hostRoot);
  return true;
}

export function removeProseFile(writer: InstallerFiles, file: string, source?: string, hostRoot?: string): boolean {
  writer.validateNativePath(file, hostRoot);
  if (!present(file)) return true;
  if (isLink(file) || !statSync(file).isFile()) return false;
  const current = readText(file);
  if (source && !current.split("\n").includes(block(source, "").split("\n", 1)[0]!)) return false;
  const remaining = stripInstructions(current);
  if (remaining === undefined) return false;
  if (remaining) writer.writeText(file, remaining, hostRoot);
  else writer.removeFile(file, hostRoot);
  return !remaining;
}

export function legacyPythonLauncher(paths: InstallPaths): string {
  return join(paths.data, "bin", process.platform === "win32" ? "python.cmd" : "python");
}

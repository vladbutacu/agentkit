import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Dependency } from "./dependencies.mts";
import { InvalidJsonContentError, readJson, type InstallerFiles } from "./files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { foreignInstructions, type InstructionMode } from "./instructions.mts";
import { executable } from "../../hooks/runtime/process.mts";
import type { InstallPaths, Tool } from "./paths.mts";

export const manifestFields: ReadonlySet<string> = new Set(["repository", "marketplace", "skills", "opencode", "cli", "description", "ref"]);
const instructionModes: InstructionMode[] = ["keep", "append", "replace"];

export type Manifest = Record<string, Dependency>;
export type Prompt = (question: string) => Promise<string>;
export type Runners = Readonly<Record<string, string>>;
export type DreamAnswer = { runner?: string | null; model?: string | null; time?: string | null; command?: string | null };
export type DreamSelection = { runner: string; model?: string | null; time?: string; command?: string };
export const DREAM_TIME = "03:00";

export function validateManifest(value: unknown): Manifest {
  if (!isRecord(value)) throw new Error("Plugin manifest must be a JSON object");
  const entries: [string, Dependency][] = [];
  for (const [name, entry] of Object.entries(value)) {
    if (name === "$schema") {
      if (typeof entry !== "string") throw new Error("Manifest $schema must be a string");
      continue;
    }
    if (!/^[a-z][a-z0-9-]*$(?![\s\S])/.test(name)) throw new Error(`Invalid plugin name in manifest: ${name}`);
    if (!isRecord(entry)) throw new Error(`Manifest entry must be an object: ${name}`);
    const unknown = Object.keys(entry).filter((field) => !manifestFields.has(field)).sort();
    if (unknown.length) throw new Error(`Unknown manifest fields for ${name}: ${unknown.join(", ")}`);
    const { repository, ref, marketplace, skills, opencode, cli, description } = entry;
    if (typeof repository !== "string" || !/^https:\/\/[^/\s]+\/[^\s]+\.git$(?![\s\S])/.test(repository)) {
      throw new Error(`Invalid repository URL for ${name}: ${String(repository)}`);
    }
    if (ref !== undefined && ref !== null && (typeof ref !== "string" || !/^[^\s-][^\s]*$(?![\s\S])/.test(ref))) {
      throw new Error(`Invalid ref for ${name}: ${JSON.stringify(ref)}`);
    }
    if (marketplace !== undefined && (typeof marketplace !== "string" || !/^[a-z0-9][a-z0-9-]*$(?![\s\S])/.test(marketplace))) {
      throw new Error(`Invalid marketplace for ${name}`);
    }
    for (const [key, path] of [["skills", skills], ["opencode", opencode]] as const) {
      if (path !== undefined && (typeof path !== "string" || !path || path.startsWith("/") ||
          /[\\:\r\n\0]/.test(path) || path.split("/").includes(".."))) {
        throw new Error(`Invalid ${key} path for ${name}`);
      }
    }
    if (cli !== undefined && typeof cli !== "boolean") throw new Error(`Invalid cli for ${name}`);
    if (description !== undefined && typeof description !== "string") throw new Error(`Invalid description for ${name}`);
    entries.push([name, { repository, ...(typeof ref === "string" ? { ref } : {}),
      ...(typeof marketplace === "string" ? { marketplace } : {}), ...(typeof skills === "string" ? { skills } : {}),
      ...(typeof opencode === "string" ? { opencode } : {}), ...(typeof cli === "boolean" ? { cli } : {}),
      ...(typeof description === "string" ? { description } : {}) }]);
  }
  return Object.fromEntries(entries);
}

export function loadManifest(paths: InstallPaths): Manifest {
  return {
    ...validateManifest(JSON.parse(readFileSync(join(paths.repo, "hooks", "runtime", "plugins", "manifest.json"), "utf8"))),
    obsidian: {
      feature: "features/obsidian",
      description: "an Obsidian knowledge vault agents share with you: agentkit's vault skill, with setup, capture, recall, lint, prune and a nightly dream",
    },
  };
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : undefined;
}

export function storedSelection(state: string): { selected: Set<string>; offered: Set<string> } | undefined {
  const path = join(state, "plugins.json");
  if (!existsSync(path)) return undefined;
  let saved;
  try { saved = readJson(path); }
  catch (error) {
    if (error instanceof InvalidJsonContentError) return undefined;
    throw error;
  }
  const selected = strings(saved.selected) ?? [];
  const offered = strings(saved.offered) ?? selected;
  return { selected: new Set(selected), offered: new Set(offered) };
}

function catalog(manifest: Manifest, names: Iterable<string>): string {
  return [...names].sort().map((name) => `${name} (${manifest[name]?.description ?? "no description"})`).join(", ");
}

export function requestedPlugins(manifest: Manifest, requested: string): Set<string> {
  const names = new Set(Object.keys(manifest));
  const wanted = new Set(requested.split(",").map((name) => name.trim()).filter(Boolean));
  if (wanted.size === 1 && wanted.has("all")) return names;
  if (wanted.size === 1 && wanted.has("none")) return new Set();
  const unknown = [...wanted].filter((name) => !names.has(name)).sort();
  if (unknown.length) throw new Error(`Unknown plugins: ${unknown.join(", ")}. Available: ${catalog(manifest, names)}`);
  return wanted;
}

export type PluginPreference = { selected: string[]; offered: string[] };
export type PluginSelection = { selected: Set<string>; preference?: PluginPreference };

export async function selectPlugins(
  manifest: Manifest, requested: string | undefined, files: InstallerFiles, prompt?: Prompt, useSaved = false,
  validate?: (plugins: ReadonlySet<string>) => void,
): Promise<PluginSelection> {
  const names = new Set(Object.keys(manifest));
  const decided = (plugins: Set<string>, offered: Set<string>): PluginSelection => {
    validate?.(plugins);
    return { selected: plugins, preference: { selected: [...plugins].sort(), offered: [...offered].sort() } };
  };
  if (requested) return decided(requestedPlugins(manifest, requested), names);
  const saved = storedSelection(files.state);
  const selected = new Set([...(saved?.selected ?? [])].filter((name) => names.has(name)));
  const offered = saved?.offered ?? new Set<string>();
  const unasked = [...names].filter((name) => !offered.has(name)).sort();
  if (!unasked.length || (useSaved && saved)) {
    validate?.(selected);
    return { selected };
  }
  if (prompt) {
    console.log("Select the plugins and features to install:");
    for (const name of unasked) {
      const answer = await prompt(`  ${name} (${manifest[name]?.description ?? ""}) [Y/n] `);
      if (!["n", "no"].includes(answer.trim().toLowerCase())) selected.add(name);
    }
    return decided(selected, new Set([...offered, ...names]));
  }
  if (!saved) {
    throw new Error(`Choose the plugins and features to install. Available: ${catalog(manifest, names)}. Ask the user, then rerun with --plugins <comma-separated-names>, --plugins all or --plugins none.`);
  }
  const add = [...new Set([...selected, ...unasked])].sort().join(",");
  const keep = [...selected].sort().join(",") || "none";
  throw new Error(`New plugins to choose: ${catalog(manifest, unasked)}. Ask the user, then rerun with --plugins ${add} to add them, or --plugins ${keep} to skip them.`);
}

export function persistPluginSelection(files: InstallerFiles, manifest: Manifest, selected: ReadonlySet<string>): void {
  const names = new Set(Object.keys(manifest));
  const previous = storedSelection(files.state);
  files.writeStateJson("plugins.json", {
    selected: [...selected].sort(), offered: [...new Set([...(previous?.offered ?? []), ...names])].sort(),
  });
}

export function detectTools(paths: InstallPaths, kiroApps = ["/Applications/Kiro.app", join(paths.home, "Applications", "Kiro.app")]): Set<Tool> {
  const selected = new Set<Tool>();
  for (const tool of Object.keys(paths.tools) as Tool[]) {
    if (tool === "kilo") {
      const editors = [".vscode", ".vscode-insiders", ".cursor", ".windsurf"];
      const extensions = editors.some((editor) => {
        const folder = join(paths.home, editor, "extensions");
        return statSync(folder, { throwIfNoEntry: false })?.isDirectory() &&
          readdirSync(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
      });
      if (executable("kilo") || existsSync(join(paths.home, ".kilo")) || existsSync(join(paths.config, "kilo")) || extensions) selected.add(tool);
    } else if (tool === "kiro-ide") {
      if (executable("kiro") || kiroApps.some(existsSync)) selected.add(tool);
    } else if (tool === "kiro-cli") {
      if (executable(tool)) selected.add(tool);
    } else if (executable(tool === "crew" ? "kirocrew" : tool) || existsSync(paths.tools[tool])) {
      selected.add(tool);
    }
  }
  return selected;
}

export function keptInstructionFiles(state: string): Set<string> {
  return new Set(strings(readJson(join(state, "instructions.json")).keep) ?? []);
}

export async function chooseInstructionModes(
  paths: readonly string[], requested: InstructionMode | undefined, files: InstallerFiles, prompt?: Prompt,
  hostRootFor?: (path: string) => string | undefined,
): Promise<Map<string, InstructionMode>> {
  const modes = new Map<string, InstructionMode>();
  const kept = keptInstructionFiles(files.state);
  for (const path of paths.filter((path) => foreignInstructions(path, files, hostRootFor?.(path)))) {
    if (requested) modes.set(path, requested);
    else if (kept.has(path)) modes.set(path, "keep");
    else if (prompt) {
      console.log(`WARNING: ${path} already holds your own instructions.\n  keep     leave it as it is, without agentkit's instructions\n  append   add agentkit's instructions below yours\n  replace  use only agentkit's instructions; yours are backed up first`);
      const answer = (await prompt("Choose keep, append or replace [keep]: ")).trim().toLowerCase() || "keep";
      const mode = instructionModes.find((choice) => choice === answer);
      if (!mode) throw new Error(`Unknown choice for ${path}: ${answer}`);
      modes.set(path, mode);
    } else {
      throw new Error(`${path} already holds your own instructions. Ask the user, then rerun with --instructions keep (leave it), --instructions append (add agentkit's below yours) or --instructions replace (yours are backed up first).`);
    }
  }
  return modes;
}

export function persistInstructionModes(files: InstallerFiles, modes: ReadonlyMap<string, InstructionMode>): void {
  if (files.dryRun || !modes.size) return;
  const kept = keptInstructionFiles(files.state);
  for (const [path, mode] of modes) {
    if (mode === "keep") kept.add(path);
    else kept.delete(path);
  }
  files.writeStateJson("instructions.json", { keep: [...kept].sort() });
}

function dreamQuestion(available: Runners): string {
  const names = Object.keys(available).sort();
  const found = names.join(", ") || "none of the supported agent CLIs";
  const example = names[0] ?? "<cli>";
  return `Ask the user how the nightly vault dream runs: which agent CLI, which model and when. Found here: ${found}. Rerun with --dream ${example} (or another found CLI), optionally --dream-model <model id> (default: the CLI's own default) and --dream-time HH:MM (default ${DREAM_TIME}). Use --dream-command '<command>' to run any other agent CLI, which gets the prompt as its last argument or in place of {prompt}. Use --dream none to skip it.`;
}

export function validateDream(requested: DreamAnswer, available: Runners): DreamSelection {
  const { runner, model, command } = requested;
  if (runner === "none") {
    if (model != null || requested.time != null || command != null) {
      throw new Error("--dream none cannot be combined with dream model, time or command options");
    }
    return { runner };
  }
  const time = requested.time || DREAM_TIME;
  if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$(?![\s\S])/.test(time)) throw new Error(`Dream time must be HH:MM in 24-hour time: ${time}`);
  if (runner === "command") {
    if (model != null) throw new Error("--dream command cannot be combined with --dream-model");
    if (!command) throw new Error("--dream command needs the command itself: pass --dream-command '<command>'");
    return { runner, command, time };
  }
  if (command != null) throw new Error("--dream-command requires --dream command");
  if (!runner || !Object.hasOwn(available, runner)) {
    throw new Error(`No ${runner ?? "None"} agent CLI found on this machine. ${dreamQuestion(available)}`);
  }
  return { runner, model: !model || model === "default" ? null : model, time };
}

export function savedDream(state: string, available: Runners): DreamSelection | undefined {
  const store = join(state, "dream.json");
  if (!existsSync(store)) return undefined;
  const saved = readJson(store);
  const runner = typeof saved.runner === "string" ? saved.runner : undefined;
  if (!runner || ["model", "time", "command"].some((key) => saved[key] != null && typeof saved[key] !== "string")) {
    throw new Error(`Invalid saved dream selection: ${store}`);
  }
  return validateDream({ runner, model: typeof saved.model === "string" ? saved.model : null,
    time: typeof saved.time === "string" ? saved.time : undefined,
    command: typeof saved.command === "string" ? saved.command : undefined }, available);
}

export async function chooseDream(
  requested: DreamAnswer | undefined, available: Runners, files: InstallerFiles, prompt?: Prompt,
): Promise<DreamSelection> {
  if (!requested) {
    const saved = savedDream(files.state, available);
    if (saved) return saved;
  }
  if (!requested) {
    if (!prompt) throw new Error(dreamQuestion(available));
    const names = [...Object.keys(available).sort(), "command", "none"].join("/");
    const runner = (await prompt(`Run the nightly vault dream with [${names}] (none): `)).trim().toLowerCase() || "none";
    requested = { runner };
    if (runner !== "none") {
      if (runner === "command") requested.command = (await prompt("Command that runs your agent headless: ")).trim();
      else requested.model = (await prompt("Model id (blank for the CLI's default): ")).trim() || null;
      requested.time = (await prompt(`Time of day, HH:MM (${DREAM_TIME}): `)).trim() || DREAM_TIME;
    }
  }
  const dream = validateDream(requested, available);
  return dream;
}

export function persistDream(files: InstallerFiles, dream: DreamSelection): void {
  files.writeStateJson("dream.json", dream);
}

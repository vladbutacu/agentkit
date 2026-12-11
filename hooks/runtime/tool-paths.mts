import { existsSync, realpathSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { executable } from "./process.mts";

function resolved(path: string): string {
  try { return realpathSync(path); } catch { return resolve(path); }
}

function within(path: string, root: string): boolean {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}

function customKiroProfile(home: string, configured: string | undefined): string | undefined {
  if (!configured || !isAbsolute(configured)) return undefined;
  const profile = resolved(configured);
  if (profile === parse(profile).root || within(resolved(home), profile) || profile === resolved(join(home, ".kiro"))) return undefined;
  return profile;
}

function profileHome(home: string, value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  if (value === "~") return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep}`)) return resolve(home + value.slice(1));
  return resolve(value);
}

export const tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand", "pi"] as const;
export type Tool = typeof tools[number];

export function installPaths(repo: string) {
  const home = homedir();
  const env = process.env;
  const config = resolve(env.XDG_CONFIG_HOME ?? join(home, ".config"));
  const state = join(resolve(env.XDG_STATE_HOME ?? join(home, ".local", "state")), "agentkit");
  const data = join(resolve(env.XDG_DATA_HOME ?? join(home, ".local", "share")), "agentkit");
  const codex = resolve(env.CODEX_HOME ?? join(home, ".codex"));
  const claude = resolve(env.CLAUDE_CONFIG_DIR ?? join(home, ".claude"));
  const vibe = profileHome(home, env.VIBE_HOME, join(home, ".vibe"));
  const toolPaths = { codex, claude, "kiro-ide": join(home, ".kiro"), "kiro-cli": join(home, ".kiro"),
    crew: join(home, ".kiro", "crew"), cursor: join(home, ".cursor"), kilo: join(home, ".kilo"),
    opencode: join(config, "opencode"), vibe, freehand: resolve(env.FREEHAND_HOME || join(home, ".freehand")),
    pi: profileHome(home, env.PI_CODING_AGENT_DIR, join(home, ".pi", "agent")) };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools: toolPaths, ...(kiroCliProfile ? { kiroCliProfile } : {}) };
}

export type InstallPaths = ReturnType<typeof installPaths>;
export function isTool(value: unknown): value is Tool { return typeof value === "string" && (tools as readonly string[]).includes(value); }
export function detectTools(paths: InstallPaths, kiroApps = ["/Applications/Kiro.app", join(paths.home, "Applications", "Kiro.app")]): Set<Tool> {
  const selected = new Set<Tool>();
  for (const tool of Object.keys(paths.tools) as Tool[]) {
    if (tool === "kilo") {
      const editors = [".vscode", ".vscode-insiders", ".cursor", ".windsurf"];
      const extensions = editors.some((editor) => {
        const folder = join(paths.home, editor, "extensions");
        return statSync(folder, { throwIfNoEntry: false })?.isDirectory() && readdirSync(folder).some((name) => name.startsWith("kilocode.kilo-code-"));
      });
      if (executable("kilo") || existsSync(join(paths.home, ".kilo")) || existsSync(join(paths.config, "kilo")) || extensions) selected.add(tool);
    } else if (tool === "kiro-ide") {
      if (executable("kiro") || kiroApps.some(existsSync)) selected.add(tool);
    } else if (tool === "kiro-cli") {
      if (executable(tool)) selected.add(tool);
    } else if (executable(tool === "crew" ? "kirocrew" : tool) || existsSync(paths.tools[tool])) selected.add(tool);
  }
  return selected;
}

import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, parse, resolve, sep } from "node:path";
import { resolved, within } from "./files.mts";

function customKiroProfile(home: string, configured: string | undefined): string | undefined {
  if (!configured || !isAbsolute(configured)) return undefined;
  const profile = resolved(configured);
  if (profile === parse(profile).root || within(resolved(home), profile) || profile === resolved(join(home, ".kiro"))) {
    return undefined;
  }
  return profile;
}

function vibeHome(home: string, value: string | undefined): string {
  if (!value) return join(home, ".vibe");
  if (value === "~") return home;
  if (value.startsWith("~/") || value.startsWith(`~${sep}`)) return resolve(home + value.slice(1));
  return resolve(value);
}

export function installPaths(repo: string) {
  const home = homedir();
  const env = process.env;
  const config = resolve(env.XDG_CONFIG_HOME ?? join(home, ".config"));
  const state = join(resolve(env.XDG_STATE_HOME ?? join(home, ".local", "state")), "agentkit");
  const data = join(resolve(env.XDG_DATA_HOME ?? join(home, ".local", "share")), "agentkit");
  const codex = resolve(env.CODEX_HOME ?? join(home, ".codex"));
  const claude = resolve(env.CLAUDE_CONFIG_DIR ?? join(home, ".claude"));
  const vibe = vibeHome(home, env.VIBE_HOME);
  const tools = {
    codex, claude,
    "kiro-ide": join(home, ".kiro"),
    "kiro-cli": join(home, ".kiro"),
    crew: join(home, ".kiro", "crew"),
    cursor: join(home, ".cursor"),
    kilo: join(home, ".kilo"),
    opencode: join(config, "opencode"),
    vibe,
    freehand: resolve(env.FREEHAND_HOME || join(home, ".freehand")),
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, tools, ...(kiroCliProfile ? { kiroCliProfile } : {}) };
}

export const tools = ["codex", "claude", "kiro-ide", "kiro-cli", "crew", "cursor", "kilo", "opencode", "vibe", "freehand"] as const;
export type Tool = typeof tools[number];
export type InstallPaths = ReturnType<typeof installPaths>;

export function profileEnvironment({ tools }: InstallPaths) {
  return { VIBE_HOME: tools.vibe, FREEHAND_HOME: tools.freehand };
}

export function isTool(value: unknown): value is Tool {
  return typeof value === "string" && (tools as readonly string[]).includes(value);
}

export function validToolSelection(value: unknown): value is Tool[] {
  return Array.isArray(value) && value.length > 0 && value.every(isTool) && new Set(value).size === value.length;
}

export function requirePermanentSource({ repo, home }: InstallPaths): void {
  const source = resolved(repo);
  const userHome = resolved(home);
  const temporaryRoots = process.platform === "win32" ? [tmpdir()] : [tmpdir(), "/tmp", "/var/tmp"];
  for (const root of temporaryRoots.map(resolved)) {
    const insideTemporaryHome = userHome !== root && within(userHome, root) && within(source, userHome);
    if (within(source, root) && !insideTemporaryHome) {
      throw new Error(`Agentkit is in a temporary directory: ${source}. Set up the release in an unused permanent directory such as ${join(home, ".agentkit")}, then rerun from there.`);
    }
  }
}

export const sharedReaders = new Set<Tool>(["codex", "cursor", "kilo", "opencode", "vibe", "freehand"]);

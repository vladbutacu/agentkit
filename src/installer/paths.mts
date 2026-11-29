import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, parse, resolve } from "node:path";
import { resolved, within } from "./files.mts";
export { executable } from "../../hooks/runtime/process.mjs";

function customKiroProfile(home: string, configured: string | undefined): string | undefined {
  if (!configured || !isAbsolute(configured)) return undefined;
  const profile = resolved(configured);
  if (profile === parse(profile).root || within(resolved(home), profile) || profile === resolved(join(home, ".kiro"))) {
    return undefined;
  }
  return profile;
}

export function installPaths(repo: string) {
  const home = homedir();
  const env = process.env;
  const config = resolve(env.XDG_CONFIG_HOME ?? join(home, ".config"));
  const state = join(resolve(env.XDG_STATE_HOME ?? join(home, ".local", "state")), "agentkit");
  const data = join(resolve(env.XDG_DATA_HOME ?? join(home, ".local", "share")), "agentkit");
  const codex = resolve(env.CODEX_HOME ?? join(home, ".codex"));
  const claude = resolve(env.CLAUDE_CONFIG_DIR ?? join(home, ".claude"));
  const tools = {
    codex, claude,
    "kiro-ide": join(home, ".kiro"),
    "kiro-cli": join(home, ".kiro"),
    crew: join(home, ".kiro", "crew"),
    cursor: join(home, ".cursor"),
    kilo: join(home, ".kilo"),
    opencode: join(config, "opencode"),
  };
  const kiroCliProfile = customKiroProfile(home, env.KIRO_HOME);
  return { repo, home, config, state, data, codex, claude, tools, ...(kiroCliProfile ? { kiroCliProfile } : {}) };
}

export type InstallPaths = ReturnType<typeof installPaths>;
export type Tool = keyof InstallPaths["tools"];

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

export const sharedReaders = new Set<Tool>(["codex", "cursor", "kilo", "opencode"]);

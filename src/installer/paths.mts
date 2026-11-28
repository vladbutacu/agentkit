import { homedir } from "node:os";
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

export const sharedReaders = new Set<Tool>(["codex", "cursor", "kilo", "opencode"]);

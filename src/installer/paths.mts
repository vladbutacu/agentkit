import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolved, within } from "./files.mts";
import { detectTools, installPaths, isTool, tools, type InstallPaths, type Tool } from "../../hooks/runtime/tool-paths.mts";
export { detectTools, installPaths, isTool, tools };
export type { InstallPaths, Tool };

export function profileEnvironment({ tools }: InstallPaths) {
  return { VIBE_HOME: tools.vibe, FREEHAND_HOME: tools.freehand, PI_CODING_AGENT_DIR: tools.pi };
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

export const sharedReaders = new Set<Tool>(["codex", "cursor", "kilo", "opencode", "vibe", "freehand", "pi"]);

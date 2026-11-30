import { join } from "node:path";
import { syncCrew, syncKiroAgent, syncKiroCliProfileProse, syncKiroProse } from "./settings.mts";
import { syncKiroHooks } from "./hooks.mts";
import type { InstallerFiles } from "../../files.mts";
import type { InstallPaths, Tool } from "../../paths.mts";

export function installKiro(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>,
  own: Record<string, string>, allPluginSkills: Record<string, string>,
  crewRoots: readonly string[],
): void {
  if (selected.has("kiro-ide") || selected.has("kiro-cli")) {
    writer.syncManagedTargets(join(paths.tools["kiro-cli"], "skills"), { ...own, ...allPluginSkills });
    syncKiroHooks(writer, paths, true);
  }
  if (selected.has("kiro-ide") || selected.has("crew") || (selected.has("kiro-cli") && !paths.kiroCliProfile)) {
    syncKiroProse(writer, paths);
  }
  if (selected.has("kiro-cli")) {
    syncKiroCliProfileProse(writer, paths);
    syncKiroAgent(writer, paths);
    console.log("Kiro CLI: select `kiro-cli --agent agentkit`; existing agents preserved");
  }
  if (selected.has("crew")) {
    syncCrew(writer, paths, [...crewRoots]);
  }
}

export function uninstallKiro(writer: InstallerFiles, paths: InstallPaths): void {
  syncKiroProse(writer, paths, true);
  syncKiroCliProfileProse(writer, paths, true);
  syncKiroHooks(writer, paths, false);
  syncCrew(writer, paths, [], true);
  syncKiroAgent(writer, paths, true);
}

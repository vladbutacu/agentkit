import { existsSync } from "node:fs";
import { join } from "node:path";
import { InstallerFiles, readJson } from "../../files.mts";
import { legacyPythonLauncher, syncUpdateHook } from "../../host-settings.mts";
import { syncHooks } from "../../engineering-wiring.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

export function syncClaudeSettings(
  files: InstallerFiles, paths: InstallPaths, skills: Record<string, string>, enabled: boolean, linked: boolean,
  refreshNative: boolean,
): void {
  const config = join(paths.tools.claude, "settings.json");
  files.validateNativePath(config, paths.tools.claude);
  const settings = readJson(config);
  const overrides = settings.skillOverrides;
  if (enabled && !refreshNative && isRecord(overrides)) {
    for (const skill of Object.keys(skills)) delete overrides[skill];
  }
  syncUpdateHook(settings, paths, enabled && existsSync(join(paths.repo, ".git")));
  syncHooks(settings, "claude", enabled && linked, paths.repo, legacyPythonLauncher(paths));
  files.writeJson(config, settings, paths.tools.claude);
}

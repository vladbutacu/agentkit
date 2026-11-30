import { join } from "node:path";
import { commandLine } from "../../installer-commands.mts";
import { isLink, present, readJson, type InstallerFiles } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

const events = { startup: "SessionStart", prompt: "UserPromptSubmit", compact: "PostCompact" };
const description = "Agentkit engineering mode (managed by Agentkit)";

export function syncKiroHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const hostRoot = paths.tools["kiro-cli"];
  const file = join(hostRoot, "hooks", "agentkit-engineering-mode.json");
  writer.validateNativePath(file, hostRoot);
  if (present(file)) {
    let saved;
    try {
      saved = isLink(file) ? undefined : readJson(file);
    } catch (error) {
      if (enabled) throw error;
      return;
    }
    const owned = saved?.version === "v1" && Array.isArray(saved.hooks) && saved.hooks.length > 0 &&
      saved.hooks.every((hook: unknown) => isRecord(hook) && hook.description === description);
    if (!owned) {
      if (enabled) throw new Error(`Refusing to replace an unmanaged Kiro hook file: ${file}`);
      return;
    }
    if (!enabled) writer.removeFile(file, hostRoot);
  }
  if (!enabled) return;

  const command = commandLine([process.execPath, join(paths.repo, "hooks", "engineering", "kiro-mode.mjs")]);
  writer.writeJson(file, {
    version: "v1",
    hooks: Object.entries(events).map(([name, trigger]) => ({
      name: `agentkit-engineering-mode-${name}`,
      description,
      trigger,
      action: { type: "command", command },
      timeout: 5,
    })),
  }, hostRoot);
}

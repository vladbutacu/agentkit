import { join } from "node:path";
import { commandLine } from "../../installer-commands.mts";
import { present, readJson, type InstallerFiles } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

type Hook = { name: string; trigger: string };
type HookFile = { file: string; description: string; command: (paths: InstallPaths) => string; hooks: Hook[]; timeout: number };

// Kiro CLI 3 and Kiro IDE both load every file in ~/.kiro/hooks, so one file per purpose serves both.
const files: HookFile[] = [{
  file: "agentkit-engineering-mode.json",
  description: "Agentkit engineering mode (managed by Agentkit)",
  command: (paths) => commandLine([process.execPath, join(paths.repo, "hooks", "engineering", "kiro-mode.mjs")]),
  hooks: [
    { name: "agentkit-engineering-mode-startup", trigger: "SessionStart" },
    { name: "agentkit-engineering-mode-prompt", trigger: "UserPromptSubmit" },
    { name: "agentkit-engineering-mode-compact", trigger: "PostCompact" },
  ],
  timeout: 5,
}, {
  file: "agentkit-analytics.json",
  description: "Agentkit Analytics (managed by Agentkit)",
  command: (paths) => commandLine([process.execPath, join(paths.repo, "hooks", "telemetry", "record.mjs"), "kiro"]),
  hooks: [
    { name: "agentkit-analytics-session-start", trigger: "SessionStart" },
    { name: "agentkit-analytics-prompt", trigger: "UserPromptSubmit" },
    { name: "agentkit-analytics-tool", trigger: "PostToolUse" },
    { name: "agentkit-analytics-stop", trigger: "Stop" },
    { name: "agentkit-analytics-subagent", trigger: "SubagentStop" },
    { name: "agentkit-analytics-session-end", trigger: "SessionEnd" },
  ],
  timeout: 5,
}];

export function syncKiroHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const hostRoot = paths.tools["kiro-cli"];
  for (const spec of files) {
    const file = join(hostRoot, "hooks", spec.file);
    writer.validateNativePath(file, hostRoot);
    if (present(file)) {
      let saved;
      // validateNativePath above already refused a symlinked hook file.
      try {
        saved = readJson(file);
      } catch (error) {
        if (enabled) throw error;
        continue;
      }
      const owned = saved?.version === "v1" && Array.isArray(saved.hooks) && saved.hooks.length > 0 &&
        saved.hooks.every((hook: unknown) => isRecord(hook) && hook.description === spec.description);
      if (!owned) {
        if (enabled) throw new Error(`Refusing to replace an unmanaged Kiro hook file: ${file}`);
        continue;
      }
      if (!enabled) writer.removeFile(file, hostRoot);
    }
    if (!enabled) continue;

    const command = spec.command(paths);
    writer.writeJson(file, {
      version: "v1",
      hooks: spec.hooks.map(({ name, trigger }) => ({
        name, description: spec.description, trigger, action: { type: "command", command }, timeout: spec.timeout,
      })),
    }, hostRoot);
  }
}

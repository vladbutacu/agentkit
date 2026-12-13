import { join } from "node:path";
import { parse } from "smol-toml";
import { commandLine } from "../../installer-commands.mts";
import { present, readText, type InstallerFiles } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import type { InstallPaths } from "../../paths.mts";

// Vibe reads hooks from ~/.vibe/hooks.toml (https://docs.mistral.ai/vibe/code/cli/hooks), a file the user also edits.
// Agentkit owns only the block between its markers and the hook names that start with the prefix.
const begin = "# agentkit:begin Agentkit Analytics (managed by Agentkit). Install replaces everything up to the end marker.";
const end = "# agentkit:end";
const prefix = "agentkit-analytics-";
const hooks = [
  ["session-start", "session_start"], ["prompt", "pre_agent"], ["tool", "post_tool"], ["stop", "post_agent"], ["session-end", "session_end"],
] as const;

function block(command: string): string {
  const entries = hooks.map(([name, type]) => [
    "[[hooks]]", `name = "${prefix}${name}"`, `type = "${type}"`, `command = ${JSON.stringify(command)}`, "timeout = 5.0",
    'description = "Agentkit Analytics (managed by Agentkit)"',
  ].join("\n"));
  return `${begin}\n${entries.join("\n\n")}\n${end}\n`;
}

function split(text: string): [string, string] | undefined {
  const start = text.indexOf(begin);
  const finish = start < 0 ? -1 : text.indexOf(end, start);
  return finish < 0 ? undefined : [text.slice(0, start), text.slice(finish + end.length).replace(/^\n/, "")];
}

function names(text: string): string[] {
  const saved = parse(text).hooks;
  return Array.isArray(saved) ? saved.flatMap((hook) => isRecord(hook) && typeof hook.name === "string" ? [hook.name] : []) : [];
}

export function syncVibeHooks(writer: InstallerFiles, paths: InstallPaths, enabled: boolean): void {
  const root = paths.tools.vibe;
  const path = join(root, "hooks.toml");
  writer.validateNativePath(path, root);
  if (!enabled && !present(path)) return;
  const existing = present(path) ? readText(path) : "";
  const parts = split(existing);
  const kept = parts ? [parts[0].replace(/\n+$/, ""), parts[1].replace(/^\n+/, "").replace(/\n+$/, "")].filter(Boolean).join("\n\n") : "";
  const others = parts ? (kept.trim() ? `${kept}\n` : kept) : existing;
  try {
    if (enabled && existing) parse(existing);
    if (!enabled && !parts) return;
    if (names(others).some((name) => name.startsWith(prefix))) {
      if (enabled) console.log(`PENDING: Vibe Analytics could not register because ${path} already has hooks named ${prefix}*`);
      return;
    }
  } catch (error) {
    if (!enabled) return;
    throw new Error(`Invalid Vibe hooks file ${path}: ${(error as Error).message}`); // smol-toml only throws Error subclasses
  }
  if (!enabled) {
    if (others.trim()) writer.writeText(path, others, root);
    else writer.removeFile(path, root);
    return;
  }
  const command = commandLine([process.execPath, join(paths.repo, "hooks", "telemetry", "record.mjs"), "vibe"]);
  const before = parts ? parts[0] : existing;
  const separator = before && !before.endsWith("\n\n") ? before.endsWith("\n") ? "\n" : "\n\n" : "";
  const next = `${before}${separator}${block(command)}${parts && parts[1] ? `\n${parts[1]}` : ""}`;
  if (next !== existing) writer.writeText(path, next, root);
}

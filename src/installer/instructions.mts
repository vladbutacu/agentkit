import { statSync } from "node:fs";
import { isLink, readText, resolved, type InstallerFiles } from "./files.mts";

const begin = "<!-- agentkit:begin";
const end = "<!-- agentkit:end -->";
export type InstructionMode = "keep" | "append" | "replace";

export function block(source: string, body: string): string {
  const portable = source.replaceAll("\\", "/");
  return `${begin} from ${portable}. Install replaces everything up to the end marker. -->\n${body.trimEnd()}\n${end}\n`;
}

function split(text: string): [string, string] | undefined {
  const start = text.indexOf(begin);
  const finish = start < 0 ? -1 : text.indexOf(end, start);
  if (finish < 0) return undefined;
  return [text.slice(0, start), text.slice(finish + end.length).replace(/^\n+/, "")];
}

export function renderInstructions(
  existing: string | undefined, source: string, body: string, mode: InstructionMode,
): string | undefined {
  const replacement = block(source, body);
  const parts = existing === undefined ? undefined : split(existing);
  if (existing === undefined || mode === "replace" && !parts) return replacement;
  if (parts) return parts[0] + replacement + (parts[1] ? `\n${parts[1]}` : "");
  if (mode === "append") return existing.trim() ? `${existing.trimEnd()}\n\n${replacement}` : replacement;
  return undefined;
}

export function stripInstructions(existing: string): string | undefined {
  const parts = split(existing);
  if (!parts) return undefined;
  const kept = parts.filter((part) => part.trim()).map((part) => part.replace(/^\n+|\n+$/g, ""));
  return kept.length ? `${kept.join("\n\n")}\n` : "";
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

export function foreignInstructions(path: string, writer?: InstallerFiles, hostRoot?: string): boolean {
  writer?.validateNativeParent(path, hostRoot);
  return !isLink(path) && isFile(path) && !split(readText(path));
}

export function syncInstructions(
  writer: InstallerFiles, path: string, source: string, body: string, mode: InstructionMode, former = source, hostRoot?: string,
): void {
  writer.validateNativeParent(path, hostRoot);
  const legacy = isLink(path) && resolved(path) === resolved(former);
  if (legacy) writer.removeFile(path, hostRoot);
  else if (isLink(path)) {
    console.log(`PENDING: ${path} is a symlink you manage; agentkit leaves it alone`);
    return;
  }
  const text = renderInstructions(!legacy && isFile(path) ? readText(path) : undefined, source, body, mode);
  if (text === undefined) console.log(`Keep your ${path}; rerun with --instructions append or replace to change it`);
  else if (legacy && writer.dryRun) console.log(`Update ${path}`);
  else writer.writeText(path, text, hostRoot);
}

export function removeInstructions(writer: InstallerFiles, path: string, former: string, hostRoot?: string): void {
  writer.validateNativeParent(path, hostRoot);
  if (isLink(path)) {
    if (resolved(path) === resolved(former)) writer.removeFile(path, hostRoot);
  } else if (isFile(path)) {
    const rest = stripInstructions(readText(path));
    if (rest === "") writer.removeFile(path, hostRoot);
    else if (rest !== undefined) writer.writeText(path, rest, hostRoot);
  }
}

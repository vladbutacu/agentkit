import { closeSync, existsSync, globSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const INBOX = "00 Inbox";
export const NOTES = "10 Notes";
export const CATEGORIES = "20 Categories";
export const ARCHIVE = "90 System/Archive";

export const home = () => process.env.HOME || homedir();
export const configDir = () => process.env.XDG_CONFIG_HOME || join(home(), ".config");
export const stateDir = () => join(process.env.XDG_STATE_HOME || join(home(), ".local", "state"), "agentkit", "vault");
export const expandHome = (path: string) => path === "~" ? home() : /^[~][/\\]/.test(path) ? join(home(), path.slice(2)) : path;

export function locate(): string | undefined {
  const notes = join(configDir(), "agentkit", "AGENTS.local.md");
  const named = statSync(notes, { throwIfNoEntry: false })?.isFile()
    ? /^Knowledge vault:[ \t]*(.+?)[ \t]*\r?$/m.exec(readFileSync(notes, "utf8"))?.[1]
    : undefined;
  const path = named ? expandHome(named) : join(home(), "knowledge");
  return statSync(join(path, ".obsidian"), { throwIfNoEntry: false })?.isDirectory()
    && statSync(join(path, "AGENTS.md"), { throwIfNoEntry: false })?.isFile() ? path : undefined;
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export const clean = (value: string) => value.trim().replace(/^['"]+|['"]+$/g, "").replaceAll("[[", "").replaceAll("]]", "");

export function properties(path: string): Record<string, string[]> {
  const file = openSync(path, "r");
  let head: string;
  try {
    const bytes = Buffer.alloc(4096 * 4);
    const count = readSync(file, bytes, 0, bytes.length, 0);
    head = Array.from(bytes.toString("utf8", 0, count).replaceAll(/\r\n?/g, "\n")).slice(0, 4096).join("");
  } finally {
    closeSync(file);
  }
  const end = head.indexOf("\n---", 3);
  const found: Record<string, string[]> = Object.create(null);
  if (!head.startsWith("---") || end < 0) return found;
  let current: string[] | undefined;
  for (const line of head.slice(3, end).split("\n")) {
    const item = /^\s+-\s+(.*)/.exec(line)?.[1];
    if (item !== undefined && current) {
      current.push(clean(item));
      continue;
    }
    const [, key, raw] = /^([\p{L}\p{N}_-]+):\s*(.*)/u.exec(line) ?? [];
    if (key === undefined || raw === undefined) continue;
    const value = raw.trim();
    current = value.startsWith("[") && value.endsWith("]")
      ? value.slice(1, -1).split(",").filter((part) => part.trim()).map(clean)
      : value ? [clean(value)] : [];
    found[key] = current;
  }
  return found;
}

export function matchingFiles(root: string, pattern: string): string[] {
  if (!existsSync(root)) return [];
  return globSync(pattern, { cwd: root }).map((path) => join(root, path));
}

export const isProperty = (meta: Record<string, string[]>, key: string, value: string) =>
  meta[key]?.length === 1 && meta[key]?.[0] === value;

export function localDate(date = new Date()): string {
  const [year, month, day] = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

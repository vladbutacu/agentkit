import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { spawnSync as crossSpawnSync } from "cross-spawn";

export function homebrewLink(binary: string): string | undefined {
  const cellar = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(binary);
  return cellar ? `${cellar[1]}/opt/${cellar[2]}/bin/node` : undefined;
}

export function controlWorkerNode(): string {
  const current = process.execPath;
  const link = homebrewLink(current);
  if (!link || existsSync(current)) return current;
  // After an upgrade, accept only a replacement from the same Homebrew prefix and formula.
  try {
    const replacement = realpathSync(link);
    if (homebrewLink(replacement) === link) return replacement;
  } catch { /* Let spawn report the missing runtime. */ }
  return current;
}

export function controlLaunchError(error: NodeJS.ErrnoException): string {
  const reason = error.code ? ` (${error.code})` : "";
  return `Control could not start Node${reason}. Restart Control and try again.`;
}

export function executable(command: string, searchPath = process.env.PATH): string | undefined {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command)
    ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")
    : [""];
  for (const directory of (searchPath ?? "").split(delimiter).filter(Boolean)) {
    for (const suffix of extensions) {
      const candidate = resolve(directory, command + suffix);
      try {
        if (statSync(candidate).isFile()) {
          accessSync(candidate, constants.X_OK);
          return candidate;
        }
      } catch {
        // A missing or inaccessible PATH candidate must not block later candidates.
      }
    }
  }
  return undefined;
}

export const isWindowsExecutable = (program: string): boolean => /\.(?:exe|com)$/i.test(program);

export function spawnOnHost(command: string, args: readonly string[], options: SpawnSyncOptionsWithStringEncoding) {
  if (process.platform !== "win32") return spawnSync(command, args, options);
  const program = executable(command) ?? command;
  if (isWindowsExecutable(program)) return spawnSync(program, args, options);
  if ([program, ...args].some((argument) => /[\r\n]/.test(argument))) {
    throw new Error("Windows command interpreters cannot safely receive multiline arguments.");
  }
  return crossSpawnSync(program, [...args], options);
}

export function splitCommand(command: string, windows = process.platform === "win32"): string[] {
  const words: string[] = [];
  let quote = "";
  let word = "";
  let started = false;
  for (let index = 0; index < command.length; index++) {
    const character = command[index]!;
    if (character === "\\" && !windows && quote !== "'") {
      const next = command[++index];
      if (next === undefined) throw new Error("No escaped character");
      if (quote === '"' && next !== "\\" && next !== '"') word += "\\";
      word += next;
    } else if (quote) {
      if (character === quote) {
        quote = "";
      } else word += character;
    } else if (/^[ \t\r\n]$/.test(character)) {
      if (started) words.push(word);
      word = "";
      started = false;
      continue;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else word += character;
    started = true;
  }
  if (quote) throw new Error("No closing quotation");
  if (started) words.push(word);
  return words;
}

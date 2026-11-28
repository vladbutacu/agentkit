import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import crossSpawn from "cross-spawn";

export function executable(command: string): string | undefined {
  const extensions = process.platform === "win32" && !/\.[^/\\]+$/.test(command)
    ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")
    : [""];
  for (const directory of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const suffix of extensions) {
      const candidate = resolve(directory, command + suffix);
      try {
        if (statSync(candidate).isFile()) {
          accessSync(candidate, constants.X_OK);
          return candidate;
        }
      } catch {
        // Continue searching executable directories.
      }
    }
  }
  return undefined;
}

export function spawnOnHost(command: string, args: readonly string[], options: SpawnSyncOptionsWithStringEncoding) {
  if (process.platform !== "win32") return spawnSync(command, args, options);
  const program = executable(command) ?? command;
  if (/\.(?:exe|com)$/i.test(program)) return spawnSync(program, args, options);
  if ([program, ...args].some((argument) => /[\r\n]/.test(argument))) {
    throw new Error("Windows command interpreters cannot safely receive multiline arguments.");
  }
  return crossSpawn.sync(program, args, options);
}

import { lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function writeControlRecord(file: string, value: Record<string, unknown>): void {
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error("Cannot replace non-file Control state.");
  const directory = dirname(file);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(join(directory, ".control-"));
  try {
    const temporary = join(stage, "state.json");
    writeFileSync(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600 });
    renameSync(temporary, file);
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

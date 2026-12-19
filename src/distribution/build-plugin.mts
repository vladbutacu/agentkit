import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { stagePlugin } from "./stage-plugin.mts";

export async function buildPlugin(root: string, stage: (target: string) => Promise<void>): Promise<void> {
  const dist = join(root, "dist");
  const existing = lstatSync(dist, { throwIfNoEntry: false });
  const marker = join(dist, ".agentkit-package");
  if (existing && (!existing.isDirectory() || !lstatSync(marker, { throwIfNoEntry: false })?.isFile() ||
      readFileSync(marker, "utf8") !== "agentkit\n")) {
    throw new Error("Refusing to replace an unrecognized dist directory");
  }

  const temporary = mkdtempSync(join(root, ".agentkit-build-"));
  const candidate = join(temporary, "plugin");
  const previous = join(temporary, "previous");
  let published = false;
  try {
    await stage(candidate);
    if (existing) renameSync(dist, previous);
    try {
      renameSync(candidate, dist);
      published = true;
    } catch (error) {
      if (existing) renameSync(previous, dist);
      throw error;
    }
  } finally {
    // Preserve the backup if a failed rename also prevented recovery.
    if (published || !existsSync(previous)) rmSync(temporary, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const root = realpathSync(".");
  await buildPlugin(root, target => stagePlugin(target, root, new URL("../../.typescript-build/", import.meta.url)));
}

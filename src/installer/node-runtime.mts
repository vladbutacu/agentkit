import { executable } from "../../hooks/runtime/process.mts";
import { resolved } from "./files.mts";

/**
 * The Node path to write into services and schedules. `process.execPath` is often a versioned Homebrew Cellar
 * path such as `/opt/homebrew/Cellar/node/26.14.0_2/bin/node`, which `brew upgrade` deletes. This returns a link to
 * the same binary that survives upgrades: the `node` on PATH when it is this binary, otherwise Homebrew's
 * `opt/<formula>` link. It falls back to `process.execPath` when neither points at the running Node.
 */
export function stableNode(execPath = process.execPath, onPath = executable("node")): string {
  const current = resolved(execPath);
  const cellar = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(current);
  const candidates = [onPath, cellar ? `${cellar[1]}/opt/${cellar[2]}/bin/node` : undefined];
  return candidates.find((candidate): candidate is string => Boolean(candidate) && resolved(candidate!) === current) ?? execPath;
}

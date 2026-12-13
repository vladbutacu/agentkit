import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, verifiedGitDirectoryArgs } from "../installer-commands.mts";
import { errorText } from "../../../hooks/runtime/value.mts";
import { exactCheckoutTag, isGitAncestor, latestPublishedRelease, shellQuote } from "./releases.mts";

const checkPeriod = 24 * 3600;

type Marker = { checked: number; message: string };

function readMarker(path: string): Marker {
  const none: Marker = { checked: 0, message: "" };
  if (!existsSync(path)) return none;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) return none;
    throw error;
  }
  if (!data || typeof data !== "object") return none;
  const record = data as Record<string, unknown>;
  return {
    checked: typeof record.checked === "number" ? record.checked : 0,
    message: typeof record.message === "string" ? record.message : "",
  };
}

export function checkForCachedUpdate(repo: string, marker: string, now = Date.now() / 1000): string {
  try {
    const cached = readMarker(marker);
    if (now - cached.checked < checkPeriod) return cached.message;
    const message = checkForUpdate(repo);
    try {
      mkdirSync(join(marker, ".."), { recursive: true });
      const temporary = `${marker}.${process.pid}.tmp`;
      try {
        writeFileSync(temporary, JSON.stringify({ checked: now, message }));
        renameSync(temporary, marker);
      } finally {
        rmSync(temporary, { force: true });
      }
    } catch (error) {
      console.error(`Agentkit could not cache the update notice: ${errorText(error)}`);
    }
    return message;
  } catch {
    return "";
  }
}

export function checkForUpdate(repo: string): string {
  const checkout = verifiedGitDirectoryArgs(repo);
  run("git", [...checkout, "fetch", "-q", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const current = exactCheckoutTag(checkout);
  const latest = latestPublishedRelease(checkout)?.tag;
  return latest && current !== latest && !isGitAncestor(checkout, latest, "HEAD", "Git ancestry check failed")
    ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: node ${shellQuote(join(repo, "hooks", "runtime", "install.mjs"))} --update`
    : "";
}

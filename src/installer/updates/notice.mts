import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, verifiedGitDirectoryArgs } from "../installer-commands.mts";
import { errorText } from "../../../hooks/runtime/value.mts";
import { exactCheckoutTag, isGitAncestor, latestPublishedRelease, shellQuote } from "./releases.mts";

const checkPeriod = 24 * 3600;

function notify(message: string): boolean {
  const title = "agentkit update available";
  if (process.platform === "darwin") {
    run("osascript", ["-e", `display notification ${JSON.stringify(message)} with title ${JSON.stringify(title)}`]);
    return true;
  }
  if (process.platform === "linux") {
    run("notify-send", [title, message]);
    return true;
  }
  return false;
}

type Marker = { checked?: number; message?: string; notified?: number };
type UpdateCheck = { current: string | undefined; latest: string | undefined; message: string };

function readMarker(path: string): Marker {
  if (!existsSync(path)) return {};
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
  if (!data || typeof data !== "object") return {};
  const record = data as Record<string, unknown>;
  return {
    checked: typeof record.checked === "number" ? record.checked : 0,
    message: typeof record.message === "string" ? record.message : "",
    notified: typeof record.notified === "number" ? record.notified : 0,
  };
}

export function checkForUpdateAndNotify(repo: string, marker: string, now = Date.now() / 1000): string {
  try {
    const cached = readMarker(marker);
    if (now - (cached.checked ?? 0) < checkPeriod) return cached.message ?? "";
    const result = fetchReleaseRefsAndCheckForUpdate(repo);
    const { message } = result;
    let notified = cached.notified ?? 0;
    if (message && now - notified > checkPeriod) {
      try {
        if (notify(message)) notified = now;
      } catch {
        console.error("Agentkit could not show a desktop update notification; the release notice remains available in this session.");
      }
    }
    try {
      mkdirSync(join(marker, ".."), { recursive: true });
      const temporary = `${marker}.${process.pid}.tmp`;
      try {
        writeFileSync(temporary, JSON.stringify({ checked: now, message, notified }));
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
  return fetchReleaseRefsAndCheckForUpdate(repo).message;
}

function fetchReleaseRefsAndCheckForUpdate(repo: string): UpdateCheck {
  const checkout = verifiedGitDirectoryArgs(repo);
  run("git", [...checkout, "fetch", "-q", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const current = exactCheckoutTag(checkout);
  const latest = latestPublishedRelease(checkout)?.tag;
  const message = latest && current !== latest && !isGitAncestor(checkout, latest, "HEAD", "Git ancestry check failed")
    ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: node ${shellQuote(join(repo, "hooks", "runtime", "install.mjs"))} --update`
    : "";
  return { current, latest, message };
}

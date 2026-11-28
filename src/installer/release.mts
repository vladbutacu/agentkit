import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gitCheckout, run } from "./git.mjs";

const checkPeriod = 24 * 3600;

function describe(checkout: string[], ...args: string[]): string | undefined {
  try {
    return run("git", [...checkout, "describe", "--tags", ...args]);
  } catch {
    return undefined;
  }
}

export function exactTag(repo: string): string | undefined {
  try {
    return describe(gitCheckout(repo), "--exact-match", "HEAD");
  } catch {
    return undefined;
  }
}

function contains(checkout: string[], tag: string): boolean {
  try {
    run("git", [...checkout, "merge-base", "--is-ancestor", tag, "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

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

function readMarker(path: string): Marker {
  if (!existsSync(path)) return {};
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!data || typeof data !== "object") return {};
  const record = data as Record<string, unknown>;
  return {
    checked: typeof record.checked === "number" ? record.checked : 0,
    message: typeof record.message === "string" ? record.message : "",
    notified: typeof record.notified === "number" ? record.notified : 0,
  };
}

export function checkUpdate(repo: string, marker: string, now = Date.now() / 1000): string {
  try {
    const checkout = gitCheckout(repo);
    const cached = readMarker(marker);
    if (now - (cached.checked ?? 0) < checkPeriod) return cached.message ?? "";

    run("git", [...checkout, "fetch", "-q", "--tags", "origin"]);
    const current = describe(checkout, "--exact-match", "HEAD");
    const latest = describe(checkout, "--abbrev=0", "origin/main");
    const message = latest && current !== latest && !contains(checkout, latest)
      ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: make -C ${JSON.stringify(repo)} update`
      : "";
    let notified = cached.notified ?? 0;
    if (message && now - notified > checkPeriod) {
      try {
        if (notify(message)) notified = now;
      } catch {
        // A failed desktop notification should leave the session notice available.
      }
    }
    mkdirSync(dirname(marker), { recursive: true });
    const temporary = `${marker}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify({ checked: now, current: current ?? null, latest: latest ?? null, message, notified }));
      renameSync(temporary, marker);
    } finally {
      rmSync(temporary, { force: true });
    }
    return message;
  } catch {
    return "";
  }
}

if (import.meta.main) {
  const [repo, marker] = process.argv.slice(2);
  if (repo && marker) {
    const message = checkUpdate(repo, marker);
    if (message) console.log(message);
  }
}

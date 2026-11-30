import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);

// .typescript-build/src/installer/updates/notice-entry.mjs
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// .typescript-build/src/installer/updates/notice.mjs
import { existsSync as existsSync2, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join as join2 } from "node:path";

// .typescript-build/src/installer/installer-commands.mjs
import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnOnHost } from "../../hooks/runtime/process.mjs";
function run(command, args) {
  const result = runStatus(command, args);
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command}${result.diagnostic ? `: ${result.diagnostic}` : ""}`, {
      cause: result.error
    });
  }
  return result.stdout.trim();
}
function runStatus(command, args) {
  const result = spawnOnHost(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 6e5,
    windowsHide: true
  });
  const diagnostic = result.error ? `spawn error ${"code" in result.error ? String(result.error.code) : "unknown"}` : result.stderr.trim().replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/g, "[redacted]@").replace(/((?:token|password|secret|authorization)=)[^\s&]+/gi, "$1[redacted]").slice(0, 240);
  return { status: result.status ?? -1, stdout: result.stdout ?? "", diagnostic, error: result.error };
}
function verifiedGitDirectoryArgs(directory) {
  const root = realpathSync(directory);
  const metadata = join(root, ".git");
  if (!existsSync(metadata) || process.env.GIT_COMMON_DIR)
    throw new Error(`No verified Git checkout at ${root}`);
  const checkout = ["-C", root];
  const [top, discovered, expected, extra] = run("git", [
    ...checkout,
    "rev-parse",
    "--show-toplevel",
    "--absolute-git-dir",
    "--resolve-git-dir",
    metadata
  ]).split(/\r?\n/);
  const samePath = (left, right) => {
    const a = statSync(left, { bigint: true });
    const b = statSync(right, { bigint: true });
    return a.dev === b.dev && a.ino === b.ino;
  };
  if (!top || !discovered || !expected || extra !== void 0 || !samePath(top, root) || !samePath(discovered, expected)) {
    throw new Error(`Git resolved a different checkout for ${root}`);
  }
  return checkout;
}

// .typescript-build/hooks/runtime/value.mjs
var maxErrorDepth = 4;
var maxErrorEntries = 8;
var maxErrorMessageLength = 500;
function safeErrorMessage(message) {
  const redacted = message.replace(/\b(https?:\/\/)[^/\s@]+@/gi, "$1[redacted]@").replace(/([?&](?:access_token|token|password|passwd|secret|key)=)[^&\s]+/gi, "$1[redacted]").replace(/((?:^|\s)(?:access_token|token|password|passwd|secret|authorization)=)[^\s&]+/gi, "$1[redacted]");
  return redacted.length > maxErrorMessageLength ? `${redacted.slice(0, maxErrorMessageLength)}\u2026` : redacted;
}
function errorText(error) {
  const lines = [];
  const seen = /* @__PURE__ */ new Set();
  let entries = 0;
  let omitted = false;
  const visit = (value, depth, label) => {
    if (entries >= maxErrorEntries) {
      omitted = true;
      return;
    }
    entries++;
    if (!(value instanceof Error)) {
      const message = typeof value === "string" ? value : "Unknown error";
      lines.push(`${"  ".repeat(depth)}${label}${safeErrorMessage(message)}`);
      return;
    }
    if (seen.has(value)) {
      lines.push(`${"  ".repeat(depth)}${label}Repeated error omitted.`);
      return;
    }
    seen.add(value);
    lines.push(`${"  ".repeat(depth)}${label}${safeErrorMessage(value.message)}`);
    if (depth >= maxErrorDepth - 1) {
      if (value instanceof AggregateError && value.errors.length || value.cause !== void 0)
        omitted = true;
      return;
    }
    if (value instanceof AggregateError) {
      for (const nested of value.errors)
        visit(nested, depth + 1, "Related failure: ");
    }
    if (value.cause !== void 0)
      visit(value.cause, depth + 1, "Caused by: ");
  };
  visit(error, 0, "");
  if (omitted)
    lines.push("Additional error details omitted.");
  return lines.join("\n");
}

// .typescript-build/src/installer/updates/releases.mjs
function version(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match)
    return void 0;
  const parsed = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parsed.every(Number.isSafeInteger) ? parsed : void 0;
}
function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
function describe(checkout, ...args) {
  const result = runStatus("git", [...checkout, "describe", "--tags", ...args]);
  if (result.status === 0)
    return result.stdout.trim();
  const diagnostic = result.diagnostic ?? `git exited ${result.status}`;
  if ((args.includes("--exact-match") || args.includes("--abbrev=0")) && /no tag exactly matches|no names found/i.test(diagnostic))
    return void 0;
  throw new Error(`Git describe failed (${result.status}): ${diagnostic}`, { cause: result.error });
}
function exactCheckoutTag(checkout) {
  return describe(checkout, "--exact-match", "HEAD");
}
function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}
function isGitAncestor(git, ancestor, descendant, context) {
  const result = runStatus("git", [...git, "merge-base", "--is-ancestor", ancestor, descendant]);
  if (result.status === 0)
    return true;
  if (result.status === 1)
    return false;
  throw new Error(`${context} (${result.status}): ${result.diagnostic ?? "unknown error"}`, { cause: result.error });
}
function publishedReleases(git) {
  const releases = /* @__PURE__ */ new Map();
  for (const line of run("git", [...git, "ls-remote", "--tags", "origin"]).split(/\r?\n/)) {
    const match = /^([a-f0-9]{40}|[a-f0-9]{64})\s+refs\/tags\/(v\d+\.\d+\.\d+)(\^\{\})?$/.exec(line);
    const commit = match?.[1];
    const tag = match?.[2];
    if (!commit || !tag)
      continue;
    const parsed = version(tag.slice(1));
    if (parsed && (match?.[3] || !releases.has(tag)))
      releases.set(tag, { tag, commit, version: parsed });
  }
  return [...releases.values()].sort((a, b) => compareVersions(b.version, a.version));
}
function latestPublishedRelease(git, releases = publishedReleases(git)) {
  return releases.find(({ commit }) => isGitAncestor(git, commit, "refs/remotes/origin/main", `Could not check whether ${commit} is on origin/main`));
}

// .typescript-build/src/installer/updates/notice.mjs
var checkPeriod = 24 * 3600;
function notify(message) {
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
function readMarker(path) {
  if (!existsSync2(path))
    return {};
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError)
      return {};
    throw error;
  }
  if (!data || typeof data !== "object")
    return {};
  const record = data;
  return {
    checked: typeof record.checked === "number" ? record.checked : 0,
    message: typeof record.message === "string" ? record.message : "",
    notified: typeof record.notified === "number" ? record.notified : 0
  };
}
function checkForUpdateAndNotify(repo, marker, now = Date.now() / 1e3) {
  try {
    const cached = readMarker(marker);
    if (now - (cached.checked ?? 0) < checkPeriod)
      return cached.message ?? "";
    const result = fetchReleaseRefsAndCheckForUpdate(repo);
    const { message } = result;
    let notified = cached.notified ?? 0;
    if (message && now - notified > checkPeriod) {
      try {
        if (notify(message))
          notified = now;
      } catch {
        console.error("Agentkit could not show a desktop update notification; the release notice remains available in this session.");
      }
    }
    try {
      mkdirSync(join2(marker, ".."), { recursive: true });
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
function fetchReleaseRefsAndCheckForUpdate(repo) {
  const checkout = verifiedGitDirectoryArgs(repo);
  run("git", [...checkout, "fetch", "-q", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const current = exactCheckoutTag(checkout);
  const latest = latestPublishedRelease(checkout)?.tag;
  const message = latest && current !== latest && !isGitAncestor(checkout, latest, "HEAD", "Git ancestry check failed") ? `agentkit ${latest} available (running ${current ?? "an unreleased tree"}). Run: node ${shellQuote(join2(repo, "hooks", "runtime", "install.mjs"))} --update` : "";
  return { current, latest, message };
}

// .typescript-build/src/installer/updates/notice-entry.mjs
function main(args) {
  const [repo, marker] = args;
  if (repo && marker) {
    const message = checkForUpdateAndNotify(repo, marker);
    if (message)
      console.log(message);
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  main(process.argv.slice(2));
export {
  main
};

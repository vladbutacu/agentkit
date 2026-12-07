#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { executable } from "../../hooks/runtime/process.mts";
import { errorText, isRecord } from "../../hooks/runtime/value.mts";
import { requestServiceOpen } from "../../hooks/telemetry/service-transport.mts";
import { run, verifiedGitDirectoryArgs } from "../../src/installer/installer-commands.mts";
import { installPaths, requirePermanentSource } from "../../src/installer/paths.mts";
import { resolved, within } from "../../src/installer/files.mts";
import { stageArchive, latestArchive, publishedArchive } from "../../src/installer/updates/archive-assets.mts";
import { compareVersions, version } from "../../src/installer/updates/releases.mts";
import packageInfo from "./package.json" with { type: "json" };

const marker = ".agentkit-package";
const manifest = ".codex-plugin/plugin.json";
const serviceEntry = "hooks/runtime/control-service.mjs";
const dashboardEntry = "hooks/telemetry/dashboard.mjs";
const generatedArchiveFiles = new Set([marker, "Makefile", "hooks/band/evals-enabled.ts"]);

type BootstrapContext = {
  home?: string;
  fetcher?: typeof fetch;
  confirm?: (prompt: string) => Promise<boolean>;
  activate?: (repo: string) => Promise<void>;
  say?: (message: string) => void;
};

function requireNode(required: string) {
  const minimum = version(required);
  const current = version(process.versions.node);
  if (!minimum || !current || current[0] !== minimum[0] || compareVersions(current, minimum) < 0) {
    throw new Error(`Install Node.js ${required} or a newer release in the same major version before setting up Agentkit Control.`);
  }
}

function ensureFile(root: string, file: string): string {
  const path = join(root, file);
  const info = lstatSync(path);
  if (!info.isFile() || realpathSync(path) !== path) throw new Error(`Expected an ordinary Agentkit release file at ${path}.`);
  return path;
}

function gitReleaseHead(repo: string, release: string): string {
  const checkout = verifiedGitDirectoryArgs(repo);
  const git = (...args: string[]) => run("git", [...checkout, "--no-replace-objects", "-c", "core.fsmonitor=false", ...args]);
  const origin = git("config", "--local", "--no-includes", "--get-all", "remote.origin.url");
  if (!/^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)VladButacu\/agentkit(?:\.git)?$/i.test(origin)) {
    throw new Error("The Git checkout must use the official Agentkit origin.");
  }
  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "HEAD") {
    throw new Error("Git bootstrap requires a detached official Agentkit release. Use the existing Agentkit updater or choose an unused permanent path with --install-dir.");
  }
  const head = git("rev-parse", "HEAD");
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head) ||
      git("rev-parse", "--verify", `refs/tags/v${release}^{commit}`) !== head ||
      git("diff-index", "--cached", "--no-ext-diff", "--no-textconv", "--name-only", head, "--")) {
    throw new Error("Git bootstrap requires a clean checkout pinned to its Agentkit release tag.");
  }
  return head;
}

function sourceVersion(repo: string): { version: string; head?: string } | undefined {
  const existing = lstatSync(repo, { throwIfNoEntry: false });
  if (!existing) return;
  let release: string;
  const metadata = existing.isDirectory() ? lstatSync(join(repo, ".git"), { throwIfNoEntry: false }) : undefined;
  try {
    if (!existing.isDirectory() || (metadata ? !metadata.isDirectory() :
        readFileSync(ensureFile(repo, marker), "utf8") !== "agentkit\n")) throw new Error("Unrecognized release directory");
    const info: unknown = JSON.parse(readFileSync(ensureFile(repo, manifest), "utf8"));
    if (!isRecord(info) || info.name !== "agentkit" || typeof info.version !== "string" || !version(info.version)) {
      throw new Error("Invalid release manifest");
    }
    release = info.version;
  } catch (cause) {
    throw new Error(`The install path ${repo} is occupied by something other than an Agentkit release. Choose an unused permanent path with --install-dir.`, { cause });
  }
  return metadata ? { version: release, head: gitReleaseHead(repo, release) } : { version: release };
}

async function verifyOfficialCommit(release: string, head: string, fetcher: typeof fetch = fetch) {
  const endpoint = `https://api.github.com/repos/VladButacu/agentkit/commits/v${release}`;
  const response = await fetcher(endpoint, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Agentkit" },
    redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  const result: unknown = response.ok ? await response.json() : null;
  if (!isRecord(result) || result.sha !== head) {
    throw new Error(`The Git checkout does not match the official Agentkit v${release} commit.`);
  }
}

function verifyGitWorktree(repo: string, head: string) {
  const fail = () => { throw new Error("The Git checkout has changed. Use a clean Agentkit release checkout or choose an unused permanent path with --install-dir."); };
  const expected = new Map<string, { hash: string; size: number }>();
  const tree = run("git", [...verifiedGitDirectoryArgs(repo), "--no-replace-objects", "ls-tree", "-rlz", head]);
  for (const entry of tree.split("\0").filter(Boolean)) {
    const file = /^100(?:644|755) blob ([a-f0-9]+) +([0-9]+)\t([\s\S]+)$/.exec(entry);
    const [, hash, size, name] = file ?? [];
    if (!hash || size === undefined || !name) return fail();
    expected.set(name, { hash, size: Number(size) });
  }
  const visit = (directory: string, prefix = "") => {
    for (const name of readdirSync(directory)) {
      if (!prefix && name === ".git") continue;
      const path = join(directory, name);
      const relative = prefix + name;
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        visit(path, relative + "/");
        continue;
      }
      const item = expected.get(relative);
      if (!item || !stat.isFile() || stat.size !== item.size || realpathSync(path) !== path) return fail();
      const hash = createHash(head.length === 40 ? "sha1" : "sha256").update(`blob ${item.size}\0`).update(readFileSync(path)).digest("hex");
      if (hash !== item.hash) return fail();
      expected.delete(relative);
    }
  };
  visit(repo);
  if (expected.size) fail();
}

function verifyInstalledCopy(repo: string, staged: string, git: boolean) {
  const expected = readdirSync(staged, { recursive: true, encoding: "utf8" }).sort();
  const actual = git ? undefined : readdirSync(repo, { recursive: true, encoding: "utf8" }).sort();
  const matches = (!actual || expected.length === actual.length) && expected.every((name, index) => {
    if (actual && name !== actual[index]) return false;
    if (git && generatedArchiveFiles.has(name.split(sep).join("/"))) return true;
    const source = join(staged, name);
    const target = join(repo, name);
    const from = lstatSync(source);
    if (git && from.isDirectory()) return true;
    const to = lstatSync(target, { throwIfNoEntry: false });
    if (from.isDirectory()) return Boolean(to?.isDirectory());
    return to?.isFile() && (!git || realpathSync(target) === target) && to.size === from.size && readFileSync(source).equals(readFileSync(target));
  });
  if (!matches) throw new Error(`The existing installation at ${repo} does not match the official release. Restore its original files or choose an unused permanent path with --install-dir.`);
}

export function validateControlRelease(root: string) {
  requireNode(readFileSync(ensureFile(root, ".node-version"), "utf8").trim());
  for (const file of [serviceEntry, dashboardEntry]) {
    if (!lstatSync(join(root, file), { throwIfNoEntry: false })) {
      throw new Error("This release has no Agentkit Control service. Update Agentkit to a release that includes Control and run setup again.");
    }
    ensureFile(root, file);
  }
}

function publish(staged: string, repo: string) {
  const lock = repo + ".bootstrap-lock";
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch (cause) { throw new Error(`Could not reserve the install path ${repo}. Check whether another setup is running.`, { cause }); }
  try {
    if (lstatSync(repo, { throwIfNoEntry: false })) throw new Error(`The install path became occupied during setup: ${repo}.`);
    renameSync(staged, repo);
  } finally { rmdirSync(lock); }
}

async function confirmStartup(prompt: string) {
  if (!process.stdin.isTTY) throw new Error("For unattended setup, pass --start-at-login to approve startup registration.");
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  try { return /^y(?:es)?$/i.test((await terminal.question(prompt)).trim()); }
  finally { terminal.close(); }
}

function runPermanentNode(entry: string, args: string[], repo: string) {
  const result = spawnSync(process.execPath, [entry, ...args], { cwd: repo, windowsHide: true, stdio: "inherit", timeout: 40_000 });
  if (result.error || result.status !== 0) {
    throw new Error("Agentkit Control could not complete service setup. Check the operating system message and rerun setup.", { cause: result.error });
  }
}

async function activateService(repo: string) {
  runPermanentNode(join(repo, serviceEntry), ["install"], repo);
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      await requestServiceOpen();
      break;
    } catch (cause) {
      if (Date.now() >= deadline) {
        throw new Error("Agentkit Control was registered but did not respond. Run the permanent Control service installer with repair before opening it.", { cause });
      }
      await delay(250);
    }
  }
  runPermanentNode(join(installPaths(repo).state, "control-service", "launcher.mjs"), ["--open"], repo);
}

export async function runBootstrap(args: readonly string[], context: BootstrapContext = {}) {
  const { values } = parseArgs({
    args: [...args], options: { "install-dir": { type: "string" }, "start-at-login": { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
  const say = context.say ?? console.log;
  if (values.help) {
    say("Usage: agentkit-control [--install-dir DIRECTORY] [--start-at-login]");
    return;
  }
  const home = context.home ?? homedir();
  const requested = resolve(values["install-dir"] ?? join(home, ".agentkit"));
  const repo = join(realpathSync(dirname(requested)), basename(requested));
  requirePermanentSource({ ...installPaths(repo), home });
  const npmCache = process.env.npm_config_cache || (process.platform === "win32"
    ? join(process.env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "npm-cache")
    : join(home, ".npm"));
  if (within(repo, resolved(npmCache))) throw new Error("Choose a permanent install directory outside the npm cache.");
  if (!["darwin", "win32", "linux"].includes(process.platform)) throw new Error("Agentkit Control requires macOS, Windows, or Linux.");
  requireNode(packageInfo.engines.node.split(" ")[0]!.slice(2));
  const installed = sourceVersion(repo);
  const prompt = [
    `Agentkit installation: ${repo}`,
    "Control stores telemetry and settings locally. Existing update preferences stay in effect. You can choose an update policy in Settings.",
    "Start Agentkit Control at login and open the dashboard? [y/N] ",
  ].join("\n");
  if (!values["start-at-login"] && !await (context.confirm ?? confirmStartup)(prompt)) {
    say("Startup was declined. The existing command-line and assisted installers are still available.");
    return;
  }
  if (values["start-at-login"]) say(prompt.slice(0, prompt.lastIndexOf("\n")));
  if (!executable("tar")) throw new Error("Install tar and rerun Agentkit Control setup.");
  if (!executable("git")) say("Git is unavailable. Install it before setting up integrations that require Git.");
  if (installed?.head) await verifyOfficialCommit(installed.version, installed.head, context.fetcher);
  const release = installed ? await publishedArchive(installed.version, context.fetcher) : await latestArchive(context.fetcher);
  const directory = mkdtempSync(join(realpathSync(installed ? tmpdir() : dirname(repo)), ".agentkit-bootstrap-"));
  try {
    const staged = await stageArchive(release, directory, context.fetcher);
    validateControlRelease(staged);
    if (installed) {
      if (installed.head && gitReleaseHead(repo, installed.version) !== installed.head) {
        throw new Error("The Git checkout changed while Agentkit Control setup prepared the release.");
      }
      if (installed.head) verifyGitWorktree(repo, installed.head);
      verifyInstalledCopy(repo, staged, Boolean(installed.head));
    } else publish(staged, repo);
  } finally { rmSync(directory, { recursive: true, force: true }); }
  await (context.activate ?? activateService)(repo);
}

if (import.meta.main) {
  try { await runBootstrap(process.argv.slice(2)); }
  catch (error) {
    console.error(errorText(error));
    process.exitCode = 1;
  }
}

#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { executable } from "../../hooks/runtime/process.mts";
import { errorText, isRecord } from "../../hooks/runtime/value.mts";
import { requestServiceOpen } from "../../hooks/telemetry/service-transport.mts";
import { installPaths, requirePermanentSource } from "../../src/installer/paths.mts";
import { resolved, within } from "../../src/installer/files.mts";
import { stageArchive, latestArchive, publishedArchive } from "../../src/installer/updates/archive-assets.mts";
import { compareVersions, version } from "../../src/installer/updates/releases.mts";
import packageInfo from "./package.json" with { type: "json" };

const marker = ".agentkit-package";
const manifest = ".codex-plugin/plugin.json";
const serviceEntry = "hooks/runtime/control-service.mjs";
const dashboardEntry = "hooks/telemetry/dashboard.mjs";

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

function sourceVersion(repo: string): string | undefined {
  const existing = lstatSync(repo, { throwIfNoEntry: false });
  if (!existing) return;
  try {
    if (!existing.isDirectory() || lstatSync(join(repo, ".git"), { throwIfNoEntry: false }) ||
        readFileSync(ensureFile(repo, marker), "utf8") !== "agentkit\n") throw new Error("Unrecognized release directory");
    const info: unknown = JSON.parse(readFileSync(ensureFile(repo, manifest), "utf8"));
    if (!isRecord(info) || info.name !== "agentkit" || typeof info.version !== "string" || !version(info.version)) {
      throw new Error("Invalid release manifest");
    }
    return info.version;
  } catch (cause) {
    throw new Error(`The install path ${repo} is occupied. Choose an unused permanent path with --install-dir.`, { cause });
  }
}

function verifyInstalledCopy(repo: string, staged: string) {
  const files = (root: string) => readdirSync(root, { recursive: true, encoding: "utf8" }).sort();
  const expected = files(staged);
  const actual = files(repo);
  const matches = expected.length === actual.length && expected.every((name, index) => {
    if (name !== actual[index]) return false;
    const source = join(staged, name);
    const target = join(repo, name);
    const from = lstatSync(source);
    const to = lstatSync(target);
    if (from.isDirectory()) return to.isDirectory();
    return to.isFile() && to.size === from.size && readFileSync(source).equals(readFileSync(target));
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
    say("Startup was declined. Run setup again to install Agentkit Control.");
    return;
  }
  if (values["start-at-login"]) say(prompt.slice(0, prompt.lastIndexOf("\n")));
  if (!executable("tar")) throw new Error("Install tar and rerun Agentkit Control setup.");
  if (!executable("git")) say("Git is unavailable. Install it before setting up integrations that require Git.");
  const release = installed ? await publishedArchive(installed, context.fetcher) : await latestArchive(context.fetcher);
  const directory = mkdtempSync(join(realpathSync(installed ? tmpdir() : dirname(repo)), ".agentkit-bootstrap-"));
  try {
    const staged = await stageArchive(release, directory, context.fetcher);
    validateControlRelease(staged);
    if (installed) verifyInstalledCopy(repo, staged);
    else publish(staged, repo);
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

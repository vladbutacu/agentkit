import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { acquireWriterLock } from "./writer-lock.mts";
import { isArchiveInstall, updateArchive, type ArchiveSource } from "./archive-update.mts";
import { verifiedGitDirectoryArgs, run } from "../installer-commands.mts";
import { compareVersions, latestPublishedRelease, publishedReleases, version, type Release } from "./releases.mts";
import { validToolSelection } from "../paths.mts";
import type { profileEnvironment, Tool } from "../paths.mts";
import { withCleanup } from "../../../hooks/runtime/value.mts";
import { installerDependencyManifest, parseInstallerDependencies } from "./runtime-manifest.mts";
export type ReviewedUpdate = {
  version: string;
  beforeApply: () => Promise<void>;
  afterRefresh: () => Promise<void>;
};

type UpdateOptions = {
  reviewed?: ReviewedUpdate;
  state?: string; tools?: readonly Tool[]; archiveSource?: ArchiveSource; profiles?: ReturnType<typeof profileEnvironment>;
} & ({ automatic: true; state: string; loadTools: () => readonly Tool[]; archive?: boolean }
  | { automatic?: false; archive?: boolean; loadTools?: never });
type ReleaseInstallOptions = { automatic: boolean; tools?: readonly Tool[]; environment?: NodeJS.ProcessEnv };
type UpdateLock = { release: () => void; preload: string; path: string };
type ReleasePlan = { native: boolean; canRefresh: boolean };

const entry = "hooks/runtime/install.mjs";

export function supportsNode(required: string): boolean {
  const target = version(required);
  const current = version(process.versions.node);
  return !!target && !!current && current[0] === target[0] && compareVersions(current, target) >= 0;
}

function tagFile(checkout: string[], tag: string, file: string): string | undefined {
  const paths = run("git", [...checkout, "--literal-pathspecs", "ls-tree", "-r", "--name-only", tag, "--", file]);
  if (!paths.split(/\r?\n/).includes(file)) return undefined;
  return run("git", [...checkout, "show", `${tag}:${file}`]);
}

function checkAutomaticInstaller(tag: string, installer: string, required: string,
  dependencies: readonly { file: string; contents: string }[]): void {
  const stage = mkdtempSync(join(realpathSync(tmpdir()), "agentkit-upgrade-check-"));
  withCleanup(`automatic installer check at ${stage}`, () => {
    const stagedEntry = join(stage, entry);
    mkdirSync(dirname(stagedEntry), { recursive: true });
    writeFileSync(stagedEntry, installer);
    for (const { file, contents } of dependencies) {
      const target = join(stage, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, contents);
    }
    writeFileSync(join(stage, ".node-version"), required + "\n");
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const check = spawnSync(process.execPath, [
      "--permission", `--allow-fs-read=${stage}`, stagedEntry, "--help",
    ], { cwd: stage, env, encoding: "utf8", timeout: 30_000, windowsHide: true });
    if (check.error || check.status !== 0) {
      throw new Error(`${tag} installer could not start: ${check.error?.message ?? check.stderr.trim()}`);
    }
    const options = /^Options: (.*)$/m.exec(check.stdout)?.[1]?.trim().split(/\s+/) ?? [];
    for (const flag of ["--refresh-native", "--run-auto-update"]) {
      if (!options.includes(flag)) throw new Error(`${tag} installer does not support ${flag}`);
    }
  }, () => rmSync(stage, { recursive: true, force: true }));
}

function releaseInstallerDependencies(git: string[], commit: string): { file: string; contents: string }[] {
  const manifest = tagFile(git, commit, installerDependencyManifest);
  if (!manifest) throw new Error(`Missing installer runtime dependency manifest for ${commit}`);
  return parseInstallerDependencies(manifest).map((file) => {
    const contents = tagFile(git, commit, file);
    if (contents === undefined) throw new Error(`Missing installer runtime dependency ${file} for ${commit}`);
    return { file, contents };
  });
}

function prepareRelease(git: string[], tag: string, commit: string, automatic: boolean): ReleasePlan {
  const installer = tagFile(git, commit, entry);
  const native = installer !== undefined;
  const canRefresh = /"refresh-native"\s*:/.test(installer ?? "");
  if (installer !== undefined) {
    const required = tagFile(git, commit, ".node-version");
    if (!required || !version(required)) throw new Error(`Missing or invalid Node.js requirement for ${tag}`);
    if (!supportsNode(required)) throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
    if (automatic) checkAutomaticInstaller(tag, installer, required, releaseInstallerDependencies(git, commit));
  } else if (automatic) {
    throw new Error(`${tag} does not include the Node.js installer`);
  }
  if (automatic) requireCleanCheckout(git);
  return { native, canRefresh };
}

function installRelease(repo: string, git: string[], tag: string, commit: string, options: ReleaseInstallOptions,
  lock?: UpdateLock, plan = prepareRelease(git, tag, commit, options.automatic)): number {
  const { native, canRefresh } = plan;
  run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", commit]);
  const args = native && lock ? ["--import", lock.preload] : [];
  args.push(join(repo, native ? entry : "install.sh"));
  if (native && options.tools?.length) args.push("--tools", options.tools.join(","));
  if (options.automatic || canRefresh) args.push("--refresh-native");
  const result = spawnSync(native ? process.execPath : "sh", args, {
    ...(options.environment ? { env: options.environment } : {}),
    cwd: repo, stdio: options.automatic ? ["ignore", "inherit", "inherit"] : "inherit", windowsHide: true,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function requireCleanCheckout(git: string[]): void {
  if (run("git", [...git, "rev-parse", "--abbrev-ref", "HEAD"]) !== "HEAD") {
    throw new Error("Automatic updates require a detached Agentkit release checkout");
  }
  if (run("git", [...git, "status", "--porcelain", "--untracked-files=all"])) {
    throw new Error("Automatic update skipped because the Agentkit checkout has uncommitted changes");
  }
}

export function requireAutomaticCheckout(repo: string): void {
  const git = verifiedGitDirectoryArgs(repo);
  requireCleanCheckout(git);
  const tags = run("git", [...git, "tag", "--points-at", "HEAD"]);
  if (!/^v\d+\.\d+\.\d+$/m.test(tags)) {
    throw new Error("Automatic updates require a checkout pinned to a stable Agentkit release tag");
  }
}

type PendingUpdate = { version: 1; repo: string; commit: string; tools: Tool[] } | { version: 0; repo: string; commit: string };

function readPending(path: string, repo: string): PendingUpdate | undefined {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return undefined;
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Invalid pending Agentkit update record: ${path}`);
  const text = readFileSync(path, "utf8");
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) {
    const commit = text.trim();
    if (/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(commit)) return { version: 0, repo, commit };
    throw new Error(`Invalid pending Agentkit update record: ${path}`, { cause });
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid pending Agentkit update record: ${path}`);
  const record = value as Record<string, unknown>;
  if (record.version !== 1 || record.repo !== repo || typeof record.commit !== "string" ||
      !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(record.commit) || !validToolSelection(record.tools)) {
    throw new Error(`Pending Agentkit update record does not match this installation: ${path}`);
  }
  return { version: 1, repo, commit: record.commit, tools: record.tools as Tool[] };
}

function writePending(path: string, record: PendingUpdate): void {
  const folder = mkdtempSync(join(dirname(path), ".pending-update-"));
  withCleanup(`pending update publication at ${path}`, () => {
    const pending = join(folder, "record.json");
    writeFileSync(pending, JSON.stringify(record) + "\n", { flag: "wx", mode: 0o600 });
    renameSync(pending, path);
  }, () => rmSync(folder, { recursive: true, force: true }));
}

async function installWithPendingUpdate(path: string | undefined, record: PendingUpdate | undefined, install: () => number,
  afterRefresh?: () => Promise<void>): Promise<number> {
  if (path && record) writePending(path, record);
  const status = install();
  if (status === 0) {
    await afterRefresh?.();
    if (path && record) rmSync(path, { force: true });
  }
  return status;
}

function pendingPath(state: string, gitDirectory: string): string {
  return join(state, `pending-update-${createHash("sha256").update(gitDirectory).digest("hex")}`);
}

async function automaticUpdate(repo: string, git: ["-C", string], state: string, lock: UpdateLock, tools: readonly Tool[],
  environment: NodeJS.ProcessEnv | undefined, reviewed?: ReviewedUpdate): Promise<number> {
  const head = run("git", [...git, "rev-parse", "HEAD"]);
  const releases = publishedReleases(git);
  const current = releases.find(({ commit }) => commit === head);
  if (!current) throw new Error("Automatic updates require a checkout pinned to a published Agentkit release");
  const latest = latestPublishedRelease(git, reviewed ? releases.filter(release => release.tag === `v${reviewed.version}`) : releases);
  if (!latest) throw new Error(reviewed ? "The reviewed release is no longer published." : "No published Agentkit release found on origin/main");

  const pending = pendingPath(state, git[1]);
  const existing = readPending(pending, realpathSync(repo));
  const legacyRetry = existing?.version === 0 && existing.commit === head;
  const pendingRelease = existing?.version === 1 ? releases.find(({ commit }) => commit === existing.commit) : undefined;
  if (existing?.version === 1 && !pendingRelease) throw new Error("Pending Agentkit update release is no longer published");
  if (reviewed && pendingRelease && pendingRelease.tag !== latest.tag) {
    throw new Error("Finish the pending Agentkit update before selecting another release.");
  }
  const newer = compareVersions(latest.version, current.version) > 0;
  if (!newer && existing?.version !== 1 && !legacyRetry) return 0;
  const target = pendingRelease ?? (legacyRetry ? current : latest);
  const selectedTools = existing?.version === 1 ? existing.tools : [...tools];

  if ((!reviewed || selectedTools.length > 0) && !validToolSelection(selectedTools)) {
    throw new Error("Automatic update requires valid saved Agentkit host selections");
  }
  const releaseOptions = { automatic: true, tools: selectedTools, environment };
  const plan = prepareRelease(git, target.tag, target.commit, releaseOptions.automatic);
  await reviewed?.beforeApply();
  if (reviewed && !selectedTools.length) {
    run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", target.commit]);
    await reviewed.afterRefresh();
    return 0;
  }
  return installWithPendingUpdate(pending,
    { version: 1, repo: realpathSync(repo), commit: target.commit, tools: [...selectedTools] },
    () => installRelease(repo, git, target.tag, target.commit, releaseOptions, lock, plan), reviewed?.afterRefresh);
}

export async function update(repo: string, options: UpdateOptions = {}): Promise<number> {
  const { automatic, state, tools } = options;
  const environment = options.profiles ? { ...process.env, ...options.profiles } : undefined;
  if (automatic && !state) throw new Error("Automatic updates require installer state");
  if (options.reviewed && (!automatic || !version(options.reviewed.version))) throw new Error("Invalid reviewed Agentkit update.");
  const lock = state ? acquireWriterLock(state) : undefined;
  if (state && !lock) {
    if (options.reviewed) throw new Error("An Agentkit change is already running.");
    console.log("An Agentkit update is already running");
    return 0;
  }
  const automaticContext = automatic ? { state: state!, lock: lock! } : undefined;
  let updateFailure: unknown;
  const rememberStatus = (status: number) => {
    if (status !== 0) updateFailure = new Error(`Agentkit update command exited with status ${status}`);
    return status;
  };
  try {
    const selectedTools: readonly Tool[] = automaticContext ? options.loadTools!() ?? tools ?? [] : tools ?? [];
    if (options.archive || isArchiveInstall(repo)) {
      if (!state || !lock) throw new Error("Agentkit archive updates require installer state");
      return rememberStatus(await updateArchive(repo, state, {
        ...(options.archiveSource ? { source: options.archiveSource } : {}),
        ...(selectedTools.length ? { tools: selectedTools } : {}),
        ...(automaticContext && !options.reviewed ? { requireTools: true } : {}),
        ...(options.reviewed ? { target: options.reviewed.version, beforeApply: options.reviewed.beforeApply,
          afterRefresh: options.reviewed.afterRefresh } : {}),
        validate(folder, tag) {
          const required = readFileSync(join(folder, ".node-version"), "utf8").trim();
          if (!supportsNode(required)) throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
          const manifest = readFileSync(join(folder, installerDependencyManifest), "utf8");
          const dependencies = parseInstallerDependencies(manifest).map((file) => ({
            file, contents: readFileSync(join(folder, file), "utf8"),
          }));
          checkAutomaticInstaller(tag, readFileSync(join(folder, entry), "utf8"), required, dependencies);
        },
        refresh(savedTools) {
          const refreshTools = savedTools ?? selectedTools;
          if (options.reviewed && refreshTools.length === 0) return 0;
          if (automaticContext && !validToolSelection(refreshTools)) {
            throw new Error("Automatic updates require valid saved Agentkit host selections");
          }
          const args = ["--import", lock.preload, join(repo, entry), "--refresh-native"];
          if (refreshTools.length) args.push("--tools", refreshTools.join(","));
          const result = spawnSync(process.execPath, args, {
            ...(environment ? { env: environment } : {}),
            cwd: repo, stdio: automatic ? ["ignore", "inherit", "inherit"] : "inherit", windowsHide: true,
          });
          if (result.error) throw result.error;
          return result.status ?? 1;
        },
      }));
    }
    const git = verifiedGitDirectoryArgs(repo);
    if (automatic) requireCleanCheckout(git);
    run("git", [...git, "fetch", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
    if (automaticContext) return rememberStatus(await automaticUpdate(
      repo, git, automaticContext.state, automaticContext.lock, selectedTools, environment, options.reviewed));
    const published = publishedReleases(git);
    const latest = latestPublishedRelease(git, published);
    const pending = state ? pendingPath(state, realpathSync(repo)) : undefined;
    const existing = pending ? readPending(pending, realpathSync(repo)) : undefined;
    const target = existing?.version === 1 ? published.find(({ commit }) => commit === existing.commit) : latest;
    if (!target && !existing) throw new Error("No published stable Agentkit release found on origin/main");
    if (!target) throw new Error("Pending Agentkit update release is no longer published");
    const refreshTools: readonly Tool[] = existing?.version === 1 ? existing.tools : tools ?? [];
    const plan = prepareRelease(git, target.tag, target.commit, false);
    const shouldJournal = Boolean(pending && (existing?.version === 1 || plan.canRefresh && validToolSelection(refreshTools)));
    const status = await installWithPendingUpdate(shouldJournal ? pending : undefined,
      shouldJournal ? { version: 1, repo: realpathSync(repo), commit: target.commit, tools: [...refreshTools] } : undefined,
      () => installRelease(repo, git, target.tag, target.commit, { automatic: false, tools: refreshTools, environment }, lock, plan));
    return rememberStatus(status);
  } catch (error) {
    updateFailure = error;
    throw error;
  } finally {
    try {
      lock?.release();
    } catch (cleanupError) {
      const message = `Could not release Agentkit update lock at ${lock?.path ?? "the update lock"}`;
      if (updateFailure !== undefined) throw new AggregateError([updateFailure, cleanupError], message);
      throw new Error(message, { cause: cleanupError });
    }
  }
}

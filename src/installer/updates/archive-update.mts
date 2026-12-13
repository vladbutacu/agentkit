import { createHash } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { latestArchive, publishedArchive, stageArchive } from "./archive-assets.mts";
import { resolved, within } from "../files.mts";
import { isRecord } from "../../../hooks/runtime/value.mts";
import { validToolSelection, type Tool } from "../paths.mts";
import { shellQuote } from "./releases.mts";
import { compareVersions, version as parseVersion } from "./releases.mts";
import { withCleanup } from "../../../hooks/runtime/value.mts";
import { recoveryDiagnostic as diagnostic } from "../diagnostics.mts";

const marker = ".agentkit-package";
const archiveEntry = join("hooks", "runtime", "install.mjs");
const official = { latest: latestArchive, published: publishedArchive, stage: stageArchive };
export type ArchiveSource = typeof official;
type ArchiveUpdate = {
  source?: ArchiveSource;
  tools?: readonly Tool[];
  requireTools?: boolean;
  target?: string;
  beforeApply?: () => Promise<void>;
  afterRefresh?: () => Promise<void>;
  validate: (folder: string, tag: string) => void | Promise<void>;
  refresh: (tools?: readonly Tool[]) => number;
};

function stat(path: string) {
  return lstatSync(path, { throwIfNoEntry: false });
}

export function isArchiveInstall(repo: string): boolean {
  const file = join(repo, marker);
  return stat(repo)?.isDirectory() === true && !stat(join(repo, ".git")) &&
    stat(file)?.isFile() === true && readFileSync(file, "utf8") === "agentkit\n";
}

export function archiveBackup(repo: string): string {
  return repo + ".agentkit-previous";
}

function newer(candidate: string, current: string): boolean {
  const candidateVersion = parseVersion(candidate);
  const currentVersion = parseVersion(current);
  if (!candidateVersion || !currentVersion) throw new Error("Invalid Agentkit archive version");
  return compareVersions(candidateVersion, currentVersion) > 0;
}

function installedVersion(root: string): string {
  if (!isArchiveInstall(root)) throw new Error(`Not an Agentkit release archive: ${root}`);
  const manifest = join(root, ".codex-plugin", "plugin.json");
  if (realpathSync(manifest) !== manifest) throw new Error("Agentkit archive manifest must be a regular file");
  const value: unknown = JSON.parse(readFileSync(manifest, "utf8"));
  if (!isRecord(value)) throw new Error("Invalid Agentkit archive manifest");
  const { name, version } = value;
  if (name !== "agentkit" || typeof version !== "string") throw new Error("Invalid Agentkit archive manifest");
  if (!parseVersion(version)) throw new Error("Invalid Agentkit archive manifest");
  return version;
}

export async function checkArchiveForUpdate(repo: string, source: ArchiveSource = official): Promise<string> {
  const current = installedVersion(repo);
  const latest = await source.latest();
  return newer(latest.version, current)
    ? `agentkit v${latest.version} available (running v${current}). Run: node ${shellQuote(join(repo, archiveEntry))} --update`
    : "";
}

function treeHash(root: string): string {
  const hash = createHash("sha256");
  let size = 0;
  let count = 0;
  for (const item of readdirSync(root, { recursive: true, encoding: "utf8" }).sort()) {
    const path = join(root, item);
    const info = lstatSync(path);
    if (++count > 10_000 || (!info.isDirectory() && !info.isFile())) return "";
    size += info.isFile() ? info.size : 0;
    if (size > 128 * 1024 * 1024) return "";
    const ownerMode = process.platform === "win32" ? 0 : info.mode & 0o700;
    hash.update(JSON.stringify([item, info.isDirectory() ? "directory" : info.size, ownerMode]));
    if (info.isFile()) hash.update(readFileSync(path));
  }
  return hash.digest("hex");
}

export function archiveJournal(state: string, repo: string): string {
  return join(state, `archive-update-${createHash("sha256").update(repo).digest("hex")}.json`);
}

type Journal = { version: string; before: string; after: string; installer: string; tools?: Tool[] };

function readJournal(path: string): Journal | undefined {
  const info = stat(path);
  if (!info) return undefined;
  if (!info.isFile() || info.size > 1024) throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  const text = readFileSync(path, "utf8");
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (cause) { throw new Error(`Invalid Agentkit archive recovery record: ${path}`, { cause }); }
  if (!isRecord(value)) throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  const { version, before, after, installer } = value;
  const tools = value.tools;
  if (typeof version !== "string" || typeof before !== "string" || typeof after !== "string" ||
      typeof installer !== "string" || ![before, after, installer].every((entry) => /^[a-f0-9]{64}$/.test(entry)) ||
      (tools !== undefined && !validToolSelection(tools))) {
    throw new Error(`Invalid Agentkit archive recovery record: ${path}`);
  }
  try {
    if (!parseVersion(version)) throw new Error("Invalid Agentkit archive version");
  } catch (cause) {
    throw new Error(`Invalid Agentkit archive recovery record version: ${path}`, { cause });
  }
  return { version, before, after, installer, ...(tools ? { tools: tools as Tool[] } : {}) };
}

function rollbackPublication(previous: string, repo: string, journalFile: string, publication: unknown): Error {
  const failures: unknown[] = [];
  try { renameSync(previous, repo); }
  catch (error) { failures.push(error); }
  if (!failures.length) {
    try { rmSync(journalFile); }
    catch (error) { failures.push(error); }
  }
  const cause = publication instanceof Error ? publication : new Error(diagnostic(publication));
  return failures.length
    ? new AggregateError([cause, ...failures], "Archive publication failed and rollback was incomplete. Recovery artifacts remain for inspection.")
    : new Error(`Archive publication failed and the previous release was restored: ${diagnostic(cause)}`, { cause });
}

function writeJournal(path: string, record: Journal): void {
  const folder = mkdtempSync(join(dirname(path), ".archive-recovery-"));
  withCleanup(`archive recovery journal at ${path}`, () => {
    const pending = join(folder, "recovery.json");
    writeFileSync(pending, JSON.stringify(record), { flag: "wx", mode: 0o600 });
    if (stat(path)) throw new Error("An Agentkit archive recovery record already exists");
    renameSync(pending, path);
  }, () => rmSync(folder, { recursive: true, force: true }));
}

function finishArchive(previous: string, journalFile: string, before: string): void {
  if (treeHash(previous) !== before) throw new Error(`Agentkit was updated. A locally modified backup remains at ${previous}`);
  const cleanup = mkdtempSync(join(dirname(previous), ".agentkit-cleanup-"));
  const staged = join(cleanup, "previous");
  renameSync(previous, staged);
  try {
    rmSync(journalFile);
  } catch (error) {
    try {
      renameSync(staged, previous);
    } catch (restoreError) {
      throw new AggregateError([error, restoreError],
        `Could not remove the archive recovery journal or restore its backup at ${previous}`);
    }
    throw error;
  }
  rmSync(cleanup, { recursive: true, force: true });
}

async function refreshAndFinalize(previous: string, journalFile: string, before: string,
  refresh: () => number, afterRefresh?: () => Promise<void>): Promise<number> {
  const status = refresh();
  if (status === 0) {
    await afterRefresh?.();
    finishArchive(previous, journalFile, before);
  }
  return status;
}

export async function updateArchive(repo: string, state: string, options: ArchiveUpdate): Promise<number> {
  repo = join(realpathSync(dirname(repo)), basename(repo));
  const previous = archiveBackup(repo);
  if (within(resolved(process.cwd()), repo) || within(resolved(process.cwd()), previous)) {
    throw new Error("Run the Agentkit archive updater from outside the installation directory.");
  }
  const stateRoot = resolved(state);
  const overlap = (root: string) => within(stateRoot, root);
  if (overlap(repo) || overlap(previous)) throw new Error("Agentkit archive update state must be outside the installation");
  const journalFile = archiveJournal(state, repo);
  const journal = readJournal(journalFile);
  // Only a journal with its backup beside it marks an update still in progress. A journal
  // alone is left over from a finished update and is dropped below.
  if (options.target && journal && stat(previous) && journal.version !== options.target) {
    throw new Error("Finish the pending Agentkit update before selecting another release.");
  }
  const pendingTools = stat(previous) ? journal?.tools : undefined;
  const effectiveTools = pendingTools ?? (options.tools?.length ? options.tools : undefined);
  if (effectiveTools?.length && !validToolSelection([...effectiveTools])) {
    throw new Error("Invalid Agentkit archive host selection");
  }
  let publicationFailure: unknown;
  if (options.requireTools && !effectiveTools?.length) {
    throw new Error("Automatic update requires valid saved Agentkit host selections");
  }
  if (stat(previous)) {
    if (!journal || !isArchiveInstall(previous)) throw new Error(`Refusing to replace existing archive backup: ${previous}`);
    if (!stat(repo)) {
      if (treeHash(previous) !== journal.before) throw new Error("Agentkit archive backup was locally modified");
      renameSync(previous, repo);
    } else {
      if (installedVersion(repo) !== journal.version || treeHash(repo) !== journal.after) {
        throw new Error("Pending Agentkit archive update was locally modified");
      }
      await options.beforeApply?.();
      return refreshAndFinalize(previous, journalFile, journal.before, () => options.refresh(effectiveTools), options.afterRefresh);
    }
  }
  if (journal) rmSync(journalFile);
  const current = installedVersion(repo);
  const source = options.source ?? official;
  const latest = await (options.target ? source.published(options.target) : source.latest());
  if (options.target && latest.version !== options.target) throw new Error("Release does not match the reviewed version.");
  if (!newer(latest.version, current)) return 0;

  const scratch = mkdtempSync(join(dirname(repo), ".agentkit-update-"));
  try {
    const beforeDir = join(scratch, "current");
    const afterDir = join(scratch, "next");
    mkdirSync(beforeDir);
    mkdirSync(afterDir);
    const beforePackage = await source.stage(await source.published(current), beforeDir);
    const before = treeHash(beforePackage);
    if (!before || treeHash(repo) !== before) throw new Error("Agentkit archive is locally modified. Move your changes out before updating.");
    const afterPackage = await source.stage(latest, afterDir);
    if (installedVersion(afterPackage) !== latest.version) throw new Error("Agentkit archive version does not match the release");
    const after = treeHash(afterPackage);
    if (!after) throw new Error("Unexpected files in Agentkit release archive");
    await options.validate(afterPackage, `v${latest.version}`);
    await options.beforeApply?.();
    const installer = createHash("sha256").update(readFileSync(join(beforePackage, archiveEntry))).digest("hex");
    writeJournal(journalFile, { version: latest.version, before, after, installer,
      ...(effectiveTools?.length ? { tools: [...effectiveTools] } : {}) });
    const installed = stat(repo);
    if (!installed?.isDirectory() || treeHash(repo) !== before || stat(previous)) {
      throw new Error("Agentkit archive changed while preparing the update");
    }
    if (process.platform !== "win32") chmodSync(afterPackage, installed.mode & 0o777);
    renameSync(repo, previous);
    try {
      renameSync(afterPackage, repo);
    } catch (error) {
      throw rollbackPublication(previous, repo, journalFile, error);
    }
    const status = await refreshAndFinalize(previous, journalFile, before, () => options.refresh(effectiveTools), options.afterRefresh);
    if (status !== 0) publicationFailure = new Error(`Agentkit archive host refresh failed with exit status ${status}`);
    return status;
  } catch (error) {
    publicationFailure = error;
    throw error;
  // V8 reports an unreachable continuation after this try, because every path returns or throws.
  /* node:coverage ignore next */
  } finally {
    try {
      rmSync(scratch, { recursive: true, force: true });
    } catch (cleanupError) {
      const message = `Could not remove Agentkit archive update scratch directory ${scratch}`;
      if (publicationFailure !== undefined) throw new AggregateError([publicationFailure, cleanupError], message);
      throw new Error(message, { cause: cleanupError });
    }
  }
}

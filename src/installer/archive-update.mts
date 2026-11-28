import { createHash } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { latestArchive, publishedArchive, stageArchive } from "./archive-assets.mjs";
import { resolved, within } from "./files.mjs";

const marker = ".agentkit-package";
const archiveEntry = join("hooks", "runtime", "install.mjs");
const official = { latest: latestArchive, published: publishedArchive, stage: stageArchive };
type ArchiveUpdate = {
  source?: typeof official;
  validate: (folder: string, tag: string) => void;
  refresh: () => number;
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

function parts(version: string): number[] {
  const values = version.split(".").map(Number);
  if (!/^\d+\.\d+\.\d+$/.test(version) || !values.every(Number.isSafeInteger)) {
    throw new Error("Invalid Agentkit archive version");
  }
  return values;
}

function newer(candidate: string, current: string): boolean {
  const reference = parts(current);
  return (parts(candidate).map((value, index) => value - reference[index]!).find((difference) => difference !== 0) ?? 0) > 0;
}

function installedVersion(root: string): string {
  if (!isArchiveInstall(root)) throw new Error(`Not an Agentkit release archive: ${root}`);
  const manifest = join(root, ".codex-plugin", "plugin.json");
  if (realpathSync(manifest) !== manifest) throw new Error("Agentkit archive manifest must be a regular file");
  const { name, version } = JSON.parse(readFileSync(manifest, "utf8"));
  if (name !== "agentkit" || typeof version !== "string") throw new Error("Invalid Agentkit archive manifest");
  parts(version);
  return version;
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

type Journal = { version: string; before: string; after: string; installer: string };

function readJournal(path: string): Journal | undefined {
  const info = stat(path);
  if (!info) return undefined;
  if (!info.isFile() || info.size > 1024) throw new Error("Invalid Agentkit archive recovery record");
  const { version, before, after, installer } = JSON.parse(readFileSync(path, "utf8"));
  if (typeof version !== "string" || ![before, after, installer].every((value) =>
    typeof value === "string" && /^[a-f0-9]{64}$/.test(value))) {
    throw new Error("Invalid Agentkit archive recovery record");
  }
  parts(version);
  return { version, before, after, installer };
}

function writeJournal(path: string, record: Journal): void {
  const folder = mkdtempSync(join(dirname(path), ".archive-recovery-"));
  try {
    const pending = join(folder, "recovery.json");
    writeFileSync(pending, JSON.stringify(record), { flag: "wx", mode: 0o600 });
    if (stat(path)) throw new Error("An Agentkit archive recovery record already exists");
    renameSync(pending, path);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function finishArchive(previous: string, journalFile: string, before: string): void {
  if (treeHash(previous) !== before) throw new Error(`Agentkit was updated. A locally modified backup remains at ${previous}`);
  const cleanup = mkdtempSync(join(dirname(previous), ".agentkit-cleanup-"));
  try {
    renameSync(previous, join(cleanup, "previous"));
    rmSync(journalFile);
  } finally {
    rmSync(cleanup, { recursive: true, force: true });
  }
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
  if (stat(previous)) {
    if (!journal || !isArchiveInstall(previous)) throw new Error(`Refusing to replace existing archive backup: ${previous}`);
    if (!stat(repo)) {
      if (treeHash(previous) !== journal.before) throw new Error("Agentkit archive backup was locally modified");
      renameSync(previous, repo);
    } else {
      if (installedVersion(repo) !== journal.version || treeHash(repo) !== journal.after) {
        throw new Error("Pending Agentkit archive update was locally modified");
      }
      const status = options.refresh();
      if (status === 0) finishArchive(previous, journalFile, journal.before);
      return status;
    }
  }
  if (journal) rmSync(journalFile);
  const current = installedVersion(repo);
  const source = options.source ?? official;
  const latest = await source.latest();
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
    options.validate(afterPackage, `v${latest.version}`);
    const installer = createHash("sha256").update(readFileSync(join(beforePackage, archiveEntry))).digest("hex");
    writeJournal(journalFile, { version: latest.version, before, after, installer });
    const installed = stat(repo);
    if (!installed?.isDirectory() || treeHash(repo) !== before || stat(previous)) {
      throw new Error("Agentkit archive changed while preparing the update");
    }
    if (process.platform !== "win32") chmodSync(afterPackage, installed.mode & 0o777);
    renameSync(repo, previous);
    try {
      renameSync(afterPackage, repo);
    } catch (error) {
      renameSync(previous, repo);
      rmSync(journalFile);
      throw error;
    }
    const status = options.refresh();
    if (status === 0) finishArchive(previous, journalFile, before);
    return status;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

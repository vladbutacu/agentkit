import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync,
  rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isArchiveInstall, updateArchive } from "./archive-update.mjs";
import { gitCheckout, run } from "./git.mjs";

type Version = [number, number, number];
type UpdateOptions = { automatic?: boolean; archive?: boolean; state?: string; tools?: readonly string[] };
type Release = { tag: string; commit: string; version: Version };
type UpdateLock = { release: () => void; preload: string };

const entry = "hooks/runtime/install.mjs";

function version(value: string): Version | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!match) return undefined;
  const parsed: Version = [Number(match[1]), Number(match[2]), Number(match[3])];
  return parsed.every(Number.isSafeInteger) ? parsed : undefined;
}

function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function supportsNode(required: string): boolean {
  const target = version(required);
  const current = version(process.versions.node);
  return !!target && !!current && current[0] === target[0] && compareVersions(current, target) >= 0;
}

function tagFile(checkout: string[], tag: string, file: string): string | undefined {
  try {
    return run("git", [...checkout, "show", `${tag}:${file}`]);
  } catch {
    return undefined;
  }
}

function checkAutomaticInstaller(tag: string, installer: string, required: string): void {
  const stage = mkdtempSync(join(realpathSync(tmpdir()), "agentkit-upgrade-check-"));
  try {
    const stagedEntry = join(stage, entry);
    mkdirSync(dirname(stagedEntry), { recursive: true });
    writeFileSync(stagedEntry, installer);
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
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function installRelease(repo: string, git: string[], tag: string, commit: string, options: UpdateOptions, lock?: UpdateLock): number {
  const installer = tagFile(git, commit, entry);
  const native = installer !== undefined;
  const canRefresh = /"refresh-native"\s*:/.test(installer ?? "");
  if (installer !== undefined) {
    const required = tagFile(git, commit, ".node-version");
    if (!required || !version(required)) throw new Error(`Missing or invalid Node.js requirement for ${tag}`);
    if (!supportsNode(required)) throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
    if (options.automatic) checkAutomaticInstaller(tag, installer, required);
  } else if (options.automatic) {
    throw new Error(`${tag} does not include the Node.js installer`);
  }
  if (options.automatic) requireCleanCheckout(git);
  run("git", [...git, "checkout", "--no-overwrite-ignore", "--detach", commit]);
  const args = native && lock ? ["--import", lock.preload] : [];
  args.push(join(repo, native ? entry : "install.sh"));
  if (native && options.tools?.length) args.push("--tools", options.tools.join(","));
  if (options.automatic || canRefresh) args.push("--refresh-native");
  const result = spawnSync(native ? process.execPath : "sh", args, {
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
  const git = gitCheckout(repo);
  requireCleanCheckout(git);
  const tags = run("git", [...git, "tag", "--points-at", "HEAD"]);
  if (!/^v\d+\.\d+\.\d+$/m.test(tags)) {
    throw new Error("Automatic updates require a checkout pinned to a stable Agentkit release tag");
  }
}

function publishedReleases(git: string[]): Release[] {
  const releases = new Map<string, Release>();
  for (const line of run("git", [...git, "ls-remote", "--tags", "origin"]).split(/\r?\n/)) {
    const match = /^([a-f0-9]{40}|[a-f0-9]{64})\s+refs\/tags\/(v\d+\.\d+\.\d+)(\^\{\})?$/.exec(line);
    const commit = match?.[1];
    const tag = match?.[2];
    if (!commit || !tag) continue;
    const parsed = version(tag.slice(1));
    if (parsed && (match?.[3] || !releases.has(tag))) releases.set(tag, { tag, commit, version: parsed });
  }
  return [...releases.values()].sort((a, b) => compareVersions(b.version, a.version));
}

function onMain(git: string[], commit: string): boolean {
  try {
    run("git", [...git, "merge-base", "--is-ancestor", commit, "refs/remotes/origin/main"]);
    return true;
  } catch {
    return false;
  }
}

function automaticUpdate(repo: string, git: string[], state: string, options: UpdateOptions, lock: UpdateLock): number {
  const head = run("git", [...git, "rev-parse", "HEAD"]);
  const releases = publishedReleases(git);
  const current = releases.find(({ commit }) => commit === head);
  if (!current) throw new Error("Automatic updates require a checkout pinned to a published Agentkit release");
  const latest = releases.find(({ commit }) => onMain(git, commit));
  if (!latest) throw new Error("No published Agentkit release found on origin/main");

  const pending = join(state, `pending-update-${createHash("sha256").update(git[1] ?? repo).digest("hex")}`);
  const failed = existsSync(pending) && readFileSync(pending, "utf8") === head;
  const newer = compareVersions(latest.version, current.version) > 0;
  if (!newer && !failed) return 0;
  const target = newer ? latest : current;

  // Keep a failed host refresh retryable even when the checkout already advanced.
  writeFileSync(pending, target.commit, { mode: 0o600 });
  const status = installRelease(repo, git, target.tag, target.commit, options, lock);
  if (status === 0) rmSync(pending, { force: true });
  return status;
}

function processRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    throw error;
  }
}

function removeEmptyLock(lock: string): void {
  try {
    rmdirSync(lock);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTEMPTY" && code !== "EEXIST") throw error;
  }
}

function installerLease(lock: string, nonce: string, owner: string): string {
  // The installer claims its lease before it can change host settings.
  return "data:text/javascript," + encodeURIComponent(`
    import { existsSync, rmSync, writeFileSync } from "node:fs";
    import { join } from "node:path";
    const lock = ${JSON.stringify(lock)};
    const child = join(lock, process.pid + "-" + ${JSON.stringify(nonce)});
    writeFileSync(child, "", { flag: "wx" });
    process.on("exit", () => rmSync(child, { force: true }));
    if (!existsSync(join(lock, ${JSON.stringify(owner)}))) {
      throw new Error("Agentkit update lock was released before the installer started");
    }
  `);
}

function updateLock(state: string): UpdateLock | undefined {
  mkdirSync(state, { recursive: true });
  const lock = join(state, "update.lock");
  const candidate = mkdtempSync(join(state, ".update-lock-"));
  const nonce = basename(candidate);
  const owner = `${process.pid}-${nonce}`;
  try {
    writeFileSync(join(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync(candidate, lock);
        return {
          release: () => {
            unlinkSync(join(lock, owner));
            removeEmptyLock(lock);
          },
          preload: installerLease(lock, nonce, owner),
        };
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EEXIST" && code !== "ENOTEMPTY" && !(process.platform === "win32" && code === "EPERM")) throw error;
      }
      let previous: string[];
      try {
        previous = readdirSync(lock);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        continue;
      }
      if (previous.some((marker) => {
        const pid = /^(\d+)-\.update-lock-[a-zA-Z0-9]+$/.exec(marker)?.[1];
        return !pid || Number(pid) < 1 || processRunning(Number(pid));
      })) return undefined;
      // The unique marker prevents a second contender from removing a replacement lock.
      for (const marker of previous) rmSync(join(lock, marker), { force: true });
      removeEmptyLock(lock);
    }
    return undefined;
  } finally {
    rmSync(candidate, { recursive: true, force: true });
  }
}

export async function update(repo: string, options: UpdateOptions = {}): Promise<number> {
  const { automatic, state, tools } = options;
  if (automatic && (!state || !tools?.length)) throw new Error("Automatic updates require saved Agentkit host selections");
  const lock = state ? updateLock(state) : undefined;
  if (state && !lock) {
    console.log("An Agentkit update is already running");
    return 0;
  }
  try {
    if (options.archive || isArchiveInstall(repo)) {
      if (!state || !lock) throw new Error("Agentkit archive updates require installer state");
      return await updateArchive(repo, state, {
        validate(folder, tag) {
          const required = readFileSync(join(folder, ".node-version"), "utf8").trim();
          if (!supportsNode(required)) throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
          checkAutomaticInstaller(tag, readFileSync(join(folder, entry), "utf8"), required);
        },
        refresh() {
          const args = ["--import", lock.preload, join(repo, entry), "--refresh-native"];
          if (tools?.length) args.push("--tools", tools.join(","));
          const result = spawnSync(process.execPath, args, {
            cwd: repo, stdio: automatic ? ["ignore", "inherit", "inherit"] : "inherit", windowsHide: true,
          });
          if (result.error) throw result.error;
          return result.status ?? 1;
        },
      });
    }
    const git = gitCheckout(repo);
    if (automatic) requireCleanCheckout(git);
    run("git", [...git, "fetch", "--tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
    if (automatic && state && lock) return automaticUpdate(repo, git, state, options, lock);
    const tag = run("git", [...git, "describe", "--tags", "--abbrev=0", "origin/main"]);
    return installRelease(repo, git, tag, tag, options, lock);
  } finally {
    lock?.release();
  }
}

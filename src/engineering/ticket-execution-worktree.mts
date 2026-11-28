import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export type CommandOptions = { cwd: string; input?: string; stdout?: number; stderr?: number };
export type CommandResult = { exitCode: number; stdout: string; stderr: string };
export type CommandRunner = (command: string[], options: CommandOptions) => CommandResult;

export const runCommand: CommandRunner = ([binary, ...args], options) => {
  if (!binary) throw new Error("Command is required");
  const result = spawnSync(binary, args, {
    cwd: options.cwd,
    input: options.input,
    stdio: ["pipe", options.stdout ?? "pipe", options.stderr ?? "pipe"],
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`Command interrupted by ${result.signal ?? "an unknown signal"}`);
  return { exitCode: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
};

export function resolveExisting(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return join(resolveExisting(dirname(absolute)), basename(absolute));
  }
}

export type WorktreeSnapshot = { fingerprint: string; paths: string[]; tracked_diff: string; head: string };

export function sameDirectory(left: string, right: string): boolean {
  const a = statSync(left, { bigint: true });
  const b = statSync(right, { bigint: true });
  return a.dev === b.dev && a.ino === b.ino;
}

export class TicketWorktree {
  private readonly parent: string;

  constructor(private readonly repository: string, private readonly run: CommandRunner) {
    this.parent = join(dirname(repository), `.${basename(repository)}-ticket-worktrees`);
  }

  ensure(existing?: string): string {
    if (existing) {
      this.validate(existing);
      return existing;
    }
    const path = join(this.parent, randomUUID());
    mkdirSync(this.parent, { recursive: true });
    const result = this.run(["git", "worktree", "add", "--detach", path, "HEAD"], { cwd: this.repository });
    if (result.exitCode) throw new Error(`Cannot create isolated ticket worktree: ${result.stderr}`);
    this.validate(path);
    return path;
  }

  validate(path: string): void {
    if (!sameDirectory(dirname(resolveExisting(path)), this.parent) ||
      !statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error("Persisted ticket worktree is outside its owned worktree directory");
    }
    if (!sameDirectory(this.commonDirectory(path), this.commonDirectory(this.repository))) {
      throw new Error("Persisted ticket worktree belongs to a different checkout");
    }
  }

  snapshot(path: string): WorktreeSnapshot {
    const head = this.git(path, "rev-parse", "HEAD").trim();
    const tracked = this.git(path, "diff", "--binary", head);
    const paths = this.git(path, "ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
    const digest = createHash("sha256");
    const hashPart = (part: string | Buffer) => { digest.update(createHash("sha256").update(part).digest()); };
    hashPart(head);
    hashPart(tracked);
    for (const name of paths) {
      const entry = join(path, name);
      const isOutside = (target: string) => {
        const offset = relative(path, target);
        return !offset || isAbsolute(offset) || offset === ".." || offset.startsWith(`..${sep}`);
      };
      const stat = lstatSync(entry);
      const target = stat.isSymbolicLink() ? readlinkSync(entry) : undefined;
      if (isOutside(resolveExisting(target === undefined ? entry : resolve(dirname(entry), target)))) {
        throw new Error("Untracked path escapes the ticket worktree");
      }
      hashPart(name);
      if (target !== undefined) {
        hashPart("symlink");
        hashPart(target);
      } else if (stat.isFile()) {
        hashPart(stat.mode & 0o100 ? "executable" : "file");
        hashPart(readFileSync(entry));
      } else {
        hashPart("other");
      }
    }
    for (const name of this.git(path, "diff", "--name-only", head).split("\n").filter(Boolean)) {
      if (!paths.includes(name)) paths.push(name);
    }
    return { fingerprint: digest.digest("hex"), paths, tracked_diff: tracked, head };
  }

  private git(cwd: string, ...args: string[]): string {
    const result = this.run(["git", ...args], { cwd });
    if (result.exitCode) throw new Error(`Cannot inspect ticket worktree: ${result.stderr}`);
    return result.stdout.replace(/\r\n?/g, "\n");
  }

  private commonDirectory(cwd: string): string {
    const result = this.run(["git", "rev-parse", "--git-common-dir"], { cwd });
    if (result.exitCode) throw new Error(`Cannot verify ticket worktree ownership: ${result.stderr}`);
    return resolveExisting(resolve(cwd, result.stdout.trim()));
  }
}

export function withLogs<T>(output: string, error: string | undefined, action: (stdout: number, stderr: number) => T): T {
  mkdirSync(dirname(output), { recursive: true });
  const out = openSync(output, "w", 0o600);
  try {
    if (!error) return action(out, out);
    const err = openSync(error, "w", 0o600);
    try {
      return action(out, err);
    } finally {
      closeSync(err);
    }
  } finally {
    closeSync(out);
  }
}

export function runGate(repository: string, command: string[],
  { commandRunner = runCommand, outputPath }: { commandRunner?: CommandRunner; outputPath?: string } = {}) {
  if (!command.length) throw new Error("Verification command is required");
  const result = outputPath === undefined ? commandRunner(command, { cwd: repository }) :
    withLogs(outputPath, undefined, (stdout, stderr) => commandRunner(command, { cwd: repository, stdout, stderr }));
  const output = outputPath === undefined ? result.stdout + result.stderr : readFileSync(outputPath, "utf8");
  return { passed: result.exitCode === 0, exit_code: result.exitCode, command, output, log: outputPath ?? "" };
}

import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, lstatSync, realpathSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { runCommand } from "./ticket-execution-command.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { withCleanup, type SynchronousCallback } from "../../hooks/runtime/value.mts";

const wait = new Int32Array(new SharedArrayBuffer(4));
const unavailable = (error: unknown, code: string) => isRecord(error) && error.code === code;
// Windows keeps a removed name until its last open handle closes, and reports EPERM or EBUSY for it meanwhile.
export const pendingDelete = (error: unknown, platform: string = process.platform) =>
  platform === "win32" && (unavailable(error, "EPERM") || unavailable(error, "EBUSY"));

function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (!unavailable(error, "ENOENT") && !pendingDelete(error)) throw error;
    return undefined;
  }
}

export function lockOwnerLiveness(content: string | undefined): "alive" | "dead" | "unknown" {
  const [, pid] = content?.match(/^([1-9][0-9]*) [a-f0-9-]+$/) ?? [];
  if (!pid) return "unknown";
  try {
    process.kill(Number(pid), 0);
    return "alive";
  } catch (error) {
    return unavailable(error, "ESRCH") ? "dead" : "alive";
  }
}

export function reclaimDeadOwner(lock: string, owner: string): void {
  const content = readIfPresent(lock);
  if (lockOwnerLiveness(content) !== "dead") return;

  // The claimant's own lock file records its PID so another process can recover a stopped reaper.
  const recovery = `${lock}.reap`;
  const claim = readIfPresent(owner);
  if (!claim) return;
  try {
    linkSync(owner, recovery);
  } catch (error) {
    if (!unavailable(error, "EEXIST")) {
      // shortcut: the claimant's file can only vanish between its read and this link, a race tests cannot time.
      /* node:coverage ignore next */
      if (unavailable(error, "ENOENT") || pendingDelete(error)) return;
      throw error;
    }
    const existing = readIfPresent(recovery);
    if (lockOwnerLiveness(existing) === "dead" && readIfPresent(recovery) === existing) {
      try { unlinkSync(recovery); }
      // shortcut: a pending delete (EPERM, EBUSY) only exists on Windows, so no test on another system can reach the second test.
      /* node:coverage ignore next */
      catch (unlinkError) { if (!unavailable(unlinkError, "ENOENT") && !pendingDelete(unlinkError)) throw unlinkError; }
    }
    return;
  }
  withCleanup(`ticket execution record reaper at ${recovery}`, () => {
    if (readIfPresent(recovery) === claim && readIfPresent(lock) === content) unlinkSync(lock);
  }, () => {
    if (readIfPresent(recovery) === claim) unlinkSync(recovery);
  });
}

/** Throws the operation's failure, joined with any cleanup failures, or the cleanup failures alone. */
export function settle(operationFailed: boolean, operationFailure: unknown, cleanupFailures: unknown[], both: string, only: string): void {
  if (operationFailed && cleanupFailures.length) throw new AggregateError([operationFailure, ...cleanupFailures], both);
  if (operationFailed) throw operationFailure;
  if (cleanupFailures.length) throw new AggregateError(cleanupFailures, only);
}

export class ExecutionRecord<T> {
  private readonly path: string;
  private readonly readRecord: (path: string) => T | undefined;

  constructor(path: string, readRecord: (path: string) => T | undefined) {
    this.path = path;
    this.readRecord = readRecord;
  }

  load(): T | undefined {
    return this.readRecord(this.path);
  }

  locked<R>(action: SynchronousCallback<(record: T | undefined) => R>): R {
    mkdirSync(dirname(this.path), { recursive: true });
    // The Python implementation left its advisory lock file in place even after release.
    const lock = `${this.path}.node-lock`;
    const token = randomUUID();
    const owner = `${lock}.${token}`;
    writeFileSync(owner, `${process.pid} ${token}`, { flag: "wx", mode: 0o600 });
    let acquired = false;
    let result: R;
    let operationFailure: unknown;
    let operationFailed = false;
    try {
      const cutoff = Date.now() + 30_000;
      for (;;) {
        try {
          linkSync(owner, lock);
          acquired = true;
          break;
        } catch (error) {
          if (!unavailable(error, "EEXIST") && !pendingDelete(error)) throw error;
          reclaimDeadOwner(lock, owner);
          if (Date.now() >= cutoff) throw new Error(`Ticket execution record is locked: ${this.path}`);
          Atomics.wait(wait, 0, 0, 25);
        }
      }
      result = action(this.load());
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    const cleanupFailures: unknown[] = [];
    if (acquired) {
      try { unlinkSync(lock); } catch (error) { cleanupFailures.push(error); }
    }
    try { rmSync(owner, { force: true }); } catch (error) { cleanupFailures.push(error); }
    settle(operationFailed, operationFailure, cleanupFailures,
      `Ticket execution record operation and lock cleanup failed at ${this.path}`,
      `Ticket execution record lock cleanup failed at ${this.path}`);
    return result!;
  }

  save(record: T): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    let descriptor: number | undefined;
    let operationFailure: unknown;
    let operationFailed = false;
    try {
      descriptor = openSync(temporary, "wx", 0o600);
      writeFileSync(descriptor, JSON.stringify(record, null, 2) + "\n");
      fsyncSync(descriptor);
      closeSync(descriptor);
      descriptor = undefined;
      renameSync(temporary, this.path);
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    const cleanupFailures: unknown[] = [];
    if (descriptor !== undefined) {
      try { closeSync(descriptor); } catch (error) { cleanupFailures.push(error); }
    }
    try { rmSync(temporary, { force: true }); } catch (error) { cleanupFailures.push(error); }
    settle(operationFailed, operationFailure, cleanupFailures,
      `Ticket execution record write and cleanup failed at ${this.path}`,
      `Ticket execution record cleanup failed at ${this.path}`);
  }
}

export function evidenceDigest(root: string, scope: string, id: string, context: string, paths: string[]): string {
  if (!context.trim()) throw new Error("provide the verification inputs");
  const names = paths.map((name) => {
    const local = relative(root, resolve(root, name));
    if (!local || isAbsolute(name) || isAbsolute(local) || local.split(sep)[0] === "..") {
      throw new Error(`expected a checkout-relative path: ${name}`);
    }
    return local;
  }).sort();
  const files = names.map((local) => {
    const path = resolve(root, local);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return [local, null];
    if (!stat.isFile() || realpathSync(path) !== path) throw new Error(`expected a regular checkout file: ${local}`);
    return [local, stat.mode, createHash("sha256").update(readFileSync(path)).digest("hex")];
  });
  const index = runCommand(["git", "--literal-pathspecs", "ls-files", "--stage", "-z", "--", ...names], { cwd: root });
  if (index.exitCode !== 0) throw new Error(`cannot verify staged content: ${index.stderr}`);
  return createHash("sha256").update(JSON.stringify([scope, id, context, files, index.stdout])).digest("hex");
}

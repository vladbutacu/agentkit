import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isRecord } from "../../hooks/engineering/session-stats.mjs";

const wait = new Int32Array(new SharedArrayBuffer(4));
const unavailable = (error: unknown, code: string) => isRecord(error) && error.code === code;

function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (!unavailable(error, "ENOENT")) throw error;
    return undefined;
  }
}

function reclaimDeadOwner(lock: string): void {
  const content = readIfPresent(lock);
  const [, pid, token] = content?.match(/^([1-9][0-9]*) ([a-f0-9-]+)$/) ?? [];
  if (!pid || !token) return;
  try {
    process.kill(Number(pid), 0);
    return;
  } catch (error) {
    if (!unavailable(error, "ESRCH")) return;
  }

  // Only one contender may unlink a dead owner's lock. Recheck in case the owner changed.
  const recovery = `${lock}.reap-${token}`;
  try {
    linkSync(lock, recovery);
  } catch (error) {
    if (!unavailable(error, "EEXIST") && !unavailable(error, "ENOENT")) throw error;
    return;
  }
  try {
    if (readIfPresent(recovery) === content && readIfPresent(lock) === content) unlinkSync(lock);
  } finally {
    rmSync(recovery, { force: true });
  }
}

export class ExecutionRecord<T> {
  constructor(private readonly path: string, private readonly decode: (value: unknown) => T) {}

  load(): T | undefined {
    const text = readIfPresent(this.path);
    return text === undefined ? undefined : this.decode(JSON.parse(text));
  }

  locked<R>(action: (record: T | undefined) => R, beforeLoad?: () => void): R {
    mkdirSync(dirname(this.path), { recursive: true });
    // The Python implementation left its advisory lock file in place even after release.
    const lock = `${this.path}.node-lock`;
    const token = randomUUID();
    const owner = `${lock}.${token}`;
    writeFileSync(owner, `${process.pid} ${token}`, { flag: "wx", mode: 0o600 });
    try {
      const cutoff = Date.now() + 30_000;
      for (;;) {
        try {
          linkSync(owner, lock);
          break;
        } catch (error) {
          if (!unavailable(error, "EEXIST")) throw error;
          reclaimDeadOwner(lock);
          if (Date.now() >= cutoff) throw new Error(`Ticket execution record is locked: ${this.path}`);
          Atomics.wait(wait, 0, 0, 25);
        }
      }
      try {
        beforeLoad?.();
        return action(this.load());
      } finally {
        unlinkSync(lock);
      }
    } finally {
      rmSync(owner, { force: true });
    }
  }

  save(record: T): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    try {
      const descriptor = openSync(temporary, "wx", 0o600);
      try {
        writeFileSync(descriptor, JSON.stringify(record, null, 2) + "\n");
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
      renameSync(temporary, this.path);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}

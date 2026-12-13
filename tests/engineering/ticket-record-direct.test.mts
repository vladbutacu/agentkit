import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { mock, test, type TestContext } from "node:test";
import {
  ExecutionRecord, lockOwnerLiveness, pendingDelete, reclaimDeadOwner, settle,
} from "../../src/engineering/ticket-execution-record.mts";

const posix = process.platform !== "win32";
const listing = (path: string) => readdirSync(path);
const failure = (code: string) => Object.assign(new Error(code), { code });

function folder(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "agentkit record direct "));
  t.after(() => {
    try { chmodSync(root, 0o700); } catch { /* removed or never restricted */ }
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
  return Number(child.stdout);
}

test("a deleted file that Windows still holds counts as pending only on Windows", () => {
  for (const code of ["EPERM", "EBUSY"]) {
    assert.equal(pendingDelete(failure(code), "win32"), true, code);
    assert.equal(pendingDelete(failure(code), "linux"), false, code);
  }
  assert.equal(pendingDelete(failure("ENOENT"), "win32"), false);
  assert.equal(pendingDelete("text", "win32"), false);
  assert.equal(pendingDelete(failure("EPERM")), process.platform === "win32");
});

test("a lock owner is unknown without a recorded pid, alive while it runs, and dead once it is gone", () => {
  assert.equal(lockOwnerLiveness(undefined), "unknown");
  assert.equal(lockOwnerLiveness("not a lock"), "unknown");
  assert.equal(lockOwnerLiveness("0 abc"), "unknown");
  assert.equal(lockOwnerLiveness(`${process.pid} abc-123`), "alive");
  assert.equal(lockOwnerLiveness(`${deadPid()} abc-123`), "dead");
  if (posix && process.getuid?.() !== 0) assert.equal(lockOwnerLiveness("1 abc-123"), "alive");
});

test("a dead owner's lock is reclaimed once, and a live or missing one is left alone", (t) => {
  const root = folder(t);
  const lock = join(root, "record.node-lock");
  const owner = join(root, "record.node-lock.token");
  const dead = `${deadPid()} dead-1234`;
  reclaimDeadOwner(lock, owner);
  writeFileSync(lock, `${process.pid} beef-1234`);
  writeFileSync(owner, `${process.pid} cafe-1234`);
  reclaimDeadOwner(lock, owner);
  assert.ok(existsSync(lock), "a live owner keeps its lock");
  writeFileSync(lock, dead);
  rmSync(owner);
  reclaimDeadOwner(lock, owner);
  assert.ok(existsSync(lock), "without a claim of our own nothing is reclaimed");
  writeFileSync(owner, `${process.pid} cafe-1234`);
  reclaimDeadOwner(lock, owner);
  assert.ok(!existsSync(lock));
  assert.ok(!existsSync(`${lock}.reap`));
});

test("a stopped reaper's claim is cleared, and a live reaper's claim is respected", (t) => {
  const root = folder(t);
  const lock = join(root, "record.node-lock");
  const owner = join(root, "record.node-lock.token");
  const recovery = `${lock}.reap`;
  writeFileSync(lock, `${deadPid()} dead-1234`);
  writeFileSync(owner, `${process.pid} cafe-1234`);
  writeFileSync(recovery, `${process.pid} beef-5678`);
  reclaimDeadOwner(lock, owner);
  assert.ok(existsSync(lock) && existsSync(recovery), "a live reaper keeps its claim");
  writeFileSync(recovery, `${deadPid()} dead-5678`);
  reclaimDeadOwner(lock, owner);
  assert.ok(!existsSync(recovery), "a stopped reaper's claim is removed");
  assert.ok(existsSync(lock), "the lock itself waits for the next attempt");
  reclaimDeadOwner(lock, owner);
  assert.ok(!existsSync(lock));
});

test("a reclaim that cannot link its claim reports the failure", { skip: !posix || process.getuid?.() === 0 }, (t) => {
  const root = folder(t);
  const lock = join(root, "record.node-lock");
  const owner = join(root, "record.node-lock.token");
  writeFileSync(lock, `${deadPid()} dead-1234`);
  writeFileSync(owner, `${process.pid} cafe-1234`);
  chmodSync(root, 0o500);
  assert.throws(() => reclaimDeadOwner(lock, owner), /EACCES|EPERM/);
});

test("a lock file that cannot be read reports the failure instead of waiting", { skip: !posix }, (t) => {
  const root = folder(t);
  const lock = join(root, "record.node-lock");
  mkdirSync(lock);
  assert.throws(() => reclaimDeadOwner(lock, join(root, "owner")), /EISDIR/);
});

test("a failed operation and failed cleanup are reported together, and each alone keeps its own message", () => {
  const first = new Error("operation");
  const second = new Error("cleanup");
  assert.doesNotThrow(() => settle(false, undefined, [], "both", "only"));
  assert.throws(() => settle(true, first, [], "both", "only"), (error) => error === first);
  assert.throws(() => settle(false, undefined, [second], "both", "only"), (error: AggregateError) =>
    error.message === "only" && error.errors.length === 1 && error.errors[0] === second);
  assert.throws(() => settle(true, first, [second], "both", "only"), (error: AggregateError) =>
    error.message === "both" && error.errors[0] === first && error.errors[1] === second);
});

test("a record is read, saved and locked through its own reader", (t) => {
  const root = folder(t);
  const path = join(root, "nested", "record.json");
  const record = new ExecutionRecord<{ n: number }>(path, (file) => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined);
  assert.equal(record.load(), undefined);
  assert.equal(record.locked((current) => current === undefined), true);
  record.save({ n: 1 });
  assert.deepEqual(record.load(), { n: 1 });
  assert.equal(record.locked((current) => current?.n), 1);
  assert.equal(readFileSync(path, "utf8"), '{\n  "n": 1\n}\n');
});

test("a record that cannot be written closes its file and leaves no temporary file", (t) => {
  const root = folder(t);
  const record = new ExecutionRecord<unknown>(join(root, "record.json"), () => undefined);
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => record.save(circular), /circular/i);
  assert.deepEqual(listing(root), []);
});

test("cleanup failures are reported with the failure that caused them", { skip: !posix || process.getuid?.() === 0 }, (t) => {
  const root = folder(t);
  const path = join(root, "record.json");
  const record = new ExecutionRecord<unknown>(path, () => undefined);
  const lock = (): void => { chmodSync(root, 0o500); };
  assert.throws(() => record.locked(lock), (error: AggregateError) =>
    error instanceof AggregateError && /lock cleanup failed at/.test(error.message) && error.errors.length === 2);
  chmodSync(root, 0o700);
  rmSync(`${path}.node-lock`, { force: true });
  assert.throws(() => record.locked(() => { lock(); throw new Error("operation"); }), (error: AggregateError) =>
    error instanceof AggregateError && /operation and lock cleanup failed at/.test(error.message) && error.errors[0].message === "operation");
  chmodSync(root, 0o700);
  for (const entry of listing(root)) rmSync(join(root, entry), { force: true });
  const sabotage = { toJSON() { chmodSync(root, 0o500); return "x"; } };
  assert.throws(() => record.save(sabotage), (error: AggregateError) =>
    error instanceof AggregateError && /write and cleanup failed at/.test(error.message));
  chmodSync(root, 0o700);
  for (const entry of listing(root)) rmSync(join(root, entry), { force: true });
  const failing = { toJSON() { chmodSync(root, 0o500); throw new Error("encode"); } };
  assert.throws(() => record.save(failing), (error: AggregateError) =>
    error instanceof AggregateError && /write and cleanup failed at/.test(error.message) && error.errors[0].message === "encode");
});


/** Replaces a node:fs function for the rest of the test, in both the CommonJS object and the ES module bindings. */
function patchFs<K extends "linkSync" | "closeSync">(t: TestContext, name: K, replacement: (typeof fs)[K]): void {
  const original = fs[name];
  (fs as Record<string, unknown>)[name] = replacement;
  syncBuiltinESMExports();
  t.after(() => { (fs as Record<string, unknown>)[name] = original; syncBuiltinESMExports(); });
}

test("a lock that cannot be linked for another reason reports it and leaves nothing behind", (t) => {
  const root = folder(t);
  const record = new ExecutionRecord<unknown>(join(root, "record.json"), () => undefined);
  patchFs(t, "linkSync", () => { throw failure("EXDEV"); });
  assert.throws(() => record.locked(() => 1), /EXDEV/);
  assert.deepEqual(listing(root), []);
});

test("a lock held by a live owner stops waiting after the deadline", (t) => {
  const root = folder(t);
  const path = join(root, "record.json");
  const record = new ExecutionRecord<unknown>(path, () => undefined);
  writeFileSync(`${path}.node-lock`, `${process.pid} beef-1234`);
  const start = Date.now();
  let calls = 0;
  mock.method(Date, "now", () => start + (calls++ === 0 ? 0 : 31_000));
  t.after(() => mock.restoreAll());
  assert.throws(() => record.locked(() => 1), /Ticket execution record is locked/);
  mock.restoreAll();
  assert.deepEqual(listing(root), ["record.json.node-lock"]);
});

test("a file that will not close after a failed write is reported with that failure", (t) => {
  const root = folder(t);
  const record = new ExecutionRecord<unknown>(join(root, "record.json"), () => undefined);
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  const real = fs.closeSync;
  const open: number[] = [];
  patchFs(t, "closeSync", (descriptor: number) => { open.push(descriptor); throw failure("EIO"); });
  assert.throws(() => record.save(circular), (error: AggregateError) =>
    error instanceof AggregateError && /write and cleanup failed at/.test(error.message) && error.errors.length === 2);
  for (const descriptor of open) real(descriptor);
  assert.deepEqual(listing(root), []);
});

import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { acquireWriterLock, joinWriterLock } from "../../src/installer/updates/writer-lock.mts";

const lockModule = new URL("../../src/installer/updates/writer-lock.mts", import.meta.url).href;

function stateFolder(t: TestContext): string {
  const state = mkdtempSync(join(realpathSync(tmpdir()), "agentkit updates writer lock "));
  t.after(() => {
    try { chmodSync(state, 0o755); } catch { /* removed already */ }
    rmSync(state, { recursive: true, force: true });
  });
  return state;
}

async function until(check: () => boolean, what: string, timeout = 30_000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function setPlatform(t: TestContext, value: NodeJS.Platform): void {
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...original, value });
  t.after(() => Object.defineProperty(process, "platform", original));
}

// Replaces one fs function for the module under test; named imports of built-ins follow after syncBuiltinESMExports.
function stubFs<K extends "rmdirSync" | "renameSync" | "readdirSync">(t: TestContext, name: K,
  replacement: (...args: never[]) => unknown) {
  const mocked = t.mock.method(fs, name, replacement as never);
  syncBuiltinESMExports();
  t.after(() => { mocked.mock.restore(); syncBuiltinESMExports(); });
  return mocked.mock;
}

function failure(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

function exitedPid(): number {
  const child = spawnSync(process.execPath, ["-e", ""]);
  assert.ok(child.pid);
  return child.pid;
}

test("a lock left by a dead process is taken over and its markers are removed", (t) => {
  const state = stateFolder(t);
  const lock = join(state, "update.lock");
  mkdirSync(lock);
  writeFileSync(join(lock, `${exitedPid()}-.update-lock-AbC123`), "");
  const taken = acquireWriterLock(state);
  assert.ok(taken);
  assert.equal(readdirSync(lock).length, 1);
  taken.release();
  assert.equal(existsSync(lock), false);
});

test("markers that do not name a live process keep the lock held", { skip: process.platform === "win32" }, (t) => {
  const state = stateFolder(t);
  const lock = join(state, "update.lock");
  mkdirSync(lock);
  // Process 1 exists but cannot be signalled by an ordinary user: that still counts as running.
  writeFileSync(join(lock, "1-.update-lock-abc"), "");
  assert.equal(acquireWriterLock(state), undefined);
  rmSync(join(lock, "1-.update-lock-abc"));
  for (const marker of ["forged", "0-.update-lock-abc", `${process.pid}-.update-lock-live`]) {
    writeFileSync(join(lock, marker), "");
    assert.equal(acquireWriterLock(state), undefined, marker);
    rmSync(join(lock, marker));
  }
  const free = acquireWriterLock(state);
  assert.ok(free);
  free.release();
});

test("an unexpected error while probing an owner is not treated as a dead owner", (t) => {
  const state = stateFolder(t);
  const lock = join(state, "update.lock");
  mkdirSync(lock);
  writeFileSync(join(lock, "99999999999999999999-.update-lock-abc"), "");
  assert.throws(() => acquireWriterLock(state), /pid|out of range/i);
  assert.ok(existsSync(lock));
  assert.deepEqual(readdirSync(state).filter((name) => name.startsWith(".update-lock-")), []);
});

test("a lock that disappears while it is inspected is simply retried", (t) => {
  const state = stateFolder(t);
  const real = fs.readdirSync;
  let vanished = false;
  stubFs(t, "readdirSync", ((path: string, ...rest: never[]) => {
    if (!vanished && String(path).endsWith("update.lock")) {
      vanished = true;
      rmSync(path, { recursive: true, force: true });
      throw failure("ENOENT");
    }
    return (real as (...args: unknown[]) => unknown)(path, ...rest);
  }) as never);
  mkdirSync(join(state, "update.lock"));
  writeFileSync(join(state, "update.lock", "x"), "");
  const lock = acquireWriterLock(state);
  assert.ok(lock);
  assert.equal(vanished, true);
  lock.release();
});

test("an unreadable lock folder is an error rather than a free lock", (t) => {
  const state = stateFolder(t);
  mkdirSync(join(state, "update.lock"));
  writeFileSync(join(state, "update.lock", "x"), "");
  const real = fs.readdirSync;
  stubFs(t, "readdirSync", ((path: string, ...rest: never[]) => {
    if (String(path).endsWith("update.lock")) throw failure("EACCES");
    return (real as (...args: unknown[]) => unknown)(path, ...rest);
  }) as never);
  assert.throws(() => acquireWriterLock(state), /EACCES/);
});

test("publishing the lock fails loudly for unexpected errors and leaves no candidate behind", (t) => {
  const state = stateFolder(t);
  stubFs(t, "renameSync", (() => { throw failure("EACCES"); }) as never);
  assert.throws(() => acquireWriterLock(state), /EACCES/);
  assert.deepEqual(readdirSync(state), []);
});

test("Windows reports a busy lock folder as EPERM and the writer waits instead of failing", (t) => {
  const state = stateFolder(t);
  setPlatform(t, "win32");
  stubFs(t, "renameSync", (() => { throw failure("EPERM"); }) as never);
  mkdirSync(join(state, "update.lock"));
  writeFileSync(join(state, "update.lock", `${process.pid}-.update-lock-held`), "");
  assert.equal(acquireWriterLock(state), undefined);
});

test("Windows treats a folder that is busy while being cleared as still held", (t) => {
  const state = stateFolder(t);
  const lock = join(state, "update.lock");
  mkdirSync(lock);
  writeFileSync(join(lock, `${exitedPid()}-.update-lock-stale`), "");
  setPlatform(t, "win32");
  let code = "EPERM";
  stubFs(t, "rmdirSync", (() => { throw failure(code); }) as never);
  stubFs(t, "renameSync", (() => { throw failure("EPERM"); }) as never);
  for (code of ["EPERM", "EBUSY"]) assert.equal(acquireWriterLock(state), undefined, code);
});

test("an unexpected failure while clearing a stale lock is reported", (t) => {
  const state = stateFolder(t);
  const lock = join(state, "update.lock");
  mkdirSync(lock);
  writeFileSync(join(lock, `${exitedPid()}-.update-lock-stale`), "");
  stubFs(t, "rmdirSync", (() => { throw failure("EACCES"); }) as never);
  assert.throws(() => acquireWriterLock(state), /EACCES/);
});

test("releasing leaves a lock that other writers still mark, and tolerates one already gone", (t) => {
  const state = stateFolder(t);
  const lock = acquireWriterLock(state);
  assert.ok(lock);
  writeFileSync(join(lock.path, "99999999-.update-lock-child"), "");
  lock.release();
  assert.ok(existsSync(lock.path));
  rmSync(lock.path, { recursive: true });
  const second = acquireWriterLock(state);
  assert.ok(second);
  rmSync(join(second.path, readdirSync(second.path)[0]!));
  rmSync(second.path, { recursive: true });
  assert.throws(() => second.release(), /ENOENT/);
});

test("releasing reports an unexpected removal failure", (t) => {
  const state = stateFolder(t);
  const lock = acquireWriterLock(state);
  assert.ok(lock);
  const stub = stubFs(t, "rmdirSync", (() => { throw failure("EACCES"); }) as never);
  assert.throws(() => lock.release(), /EACCES/);
  stub.restore();
  syncBuiltinESMExports();
  rmSync(lock.path, { recursive: true, force: true });
});

test("a joined lease is invalid for another state, after its owner is released and without a lease", (t) => {
  const state = stateFolder(t);
  assert.equal(joinWriterLock(state), undefined);
  const lock = acquireWriterLock(state);
  assert.ok(lock);
  const probe = (target: string, remove = "") => spawnSync(process.execPath, ["--import", lock.preload, "--input-type=module", "-e",
    `import { joinWriterLock } from ${JSON.stringify(lockModule)}; import { rmSync } from "node:fs";
     if (${JSON.stringify(remove)}) rmSync(${JSON.stringify(remove)});
     process.exitCode = joinWriterLock(${JSON.stringify(target)}) ? 0 : 2;`], { encoding: "utf8" });
  assert.equal(probe(state).status, 0);
  assert.equal(probe(join(state, "other")).status, 2);
  const owner = join(lock.path, readdirSync(lock.path)[0]!);
  assert.equal(probe(state, owner).status, 2);
  writeFileSync(owner, "");
  lock.release();
});

test("the legacy lease check ignores a missing lock and reports an unreadable one", (t) => {
  const state = stateFolder(t);
  const legacyImport = "data:text/javascript," + encodeURIComponent("// legacy preload placeholder");
  const probe = () => spawnSync(process.execPath, ["--import", legacyImport, "--input-type=module", "-e",
    `import { joinWriterLock } from ${JSON.stringify(lockModule)}; process.exitCode = joinWriterLock(${JSON.stringify(state)}) ? 0 : 2;`,
    "--", "--refresh-native"], { encoding: "utf8" });
  assert.equal(probe().status, 2);
  assert.equal(probe().stderr, "");
  // Markers from the parent whose names carry no valid lock nonce, or no matching child marker, never grant a lease.
  mkdirSync(join(state, "update.lock"));
  writeFileSync(join(state, "update.lock", `${process.pid}-forged`), "");
  writeFileSync(join(state, "update.lock", `${process.pid}-.update-lock-orphan`), "");
  assert.equal(probe().status, 2);
  rmSync(join(state, "update.lock"), { recursive: true });
  writeFileSync(join(state, "update.lock"), "not a folder");
  const broken = probe();
  assert.notEqual(broken.status, 0);
  assert.notEqual(broken.status, 2);
  assert.match(broken.stderr, /ENOTDIR/);
});

test("the legacy lease check needs a preloaded module", (t) => {
  const state = stateFolder(t);
  const lock = acquireWriterLock(state);
  assert.ok(lock);
  const withRefresh = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { joinWriterLock } from ${JSON.stringify(lockModule)}; process.exitCode = joinWriterLock(${JSON.stringify(state)}) ? 0 : 2;`,
    "--", "--refresh-native"], { encoding: "utf8" });
  assert.equal(withRefresh.status, 2);
  lock.release();
});

// Each child tries to take the lock; the holder waits for a signal file so the others must find it busy.
const contender = `
  import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
  import { join } from "node:path";
  import { acquireWriterLock } from ${JSON.stringify(lockModule)};
  const [state, folder, go] = process.argv.slice(1);
  const lock = acquireWriterLock(state);
  if (!lock) { writeFileSync(join(folder, "busy-" + process.pid), ""); process.exit(0); }
  writeFileSync(join(folder, "active-" + process.pid), "");
  const concurrent = readdirSync(folder).filter((name) => name.startsWith("active-")).length;
  if (concurrent !== 1) writeFileSync(join(folder, "overlap-" + process.pid), "");
  const deadline = Date.now() + 30000;
  while (!existsSync(go) && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  rmSync(join(folder, "active-" + process.pid));
  lock.release();
`;

test("changes started together never both hold the writer lock", async (t) => {
  const state = stateFolder(t);
  const folder = mkdtempSync(join(realpathSync(tmpdir()), "agentkit updates contenders "));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const go = join(folder, "go");
  const children: ChildProcess[] = [];
  const exits: Promise<number | null>[] = [];
  for (let index = 0; index < 6; index++) {
    const child = spawn(process.execPath, ["--input-type=module", "-e", contender, "--", state, folder, go], { stdio: "ignore" });
    children.push(child);
    exits.push(new Promise((resolve) => child.on("exit", resolve)));
  }
  t.after(() => { for (const child of children) child.kill(); });
  const names = () => readdirSync(folder);
  await until(() => names().filter((name) => name.startsWith("busy-")).length === 5, "five contenders to find the lock busy");
  assert.equal(names().filter((name) => name.startsWith("active-")).length, 1);
  assert.equal(names().some((name) => name.startsWith("overlap-")), false);
  writeFileSync(go, "");
  assert.deepEqual(await Promise.all(exits), [0, 0, 0, 0, 0, 0]);
  assert.equal(names().some((name) => name.startsWith("overlap-")), false);
  const after = acquireWriterLock(state);
  assert.ok(after);
  after.release();
});

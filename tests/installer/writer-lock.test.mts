import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { acquireWriterLock, joinWriterLock } from "../../src/installer/updates/writer-lock.mts";

test("writer lock excludes a second writer and releases for the next writer", async (t) => {
  const state = await mkdtemp(join(tmpdir(), "agentkit writer lock "));
  t.after(() => rm(state, { recursive: true, force: true }));
  const first = acquireWriterLock(state);
  assert.ok(first);
  assert.equal(acquireWriterLock(state), undefined);
  first.release();
  const second = acquireWriterLock(state);
  assert.ok(second);
  second.release();
});

test("inherited installer lease permits joining without reacquiring", async (t) => {
  const state = await mkdtemp(join(tmpdir(), "agentkit writer lock "));
  t.after(() => rm(state, { recursive: true, force: true }));
  const lease = acquireWriterLock(state);
  assert.ok(lease);
  const testModule = new URL("../../src/installer/updates/writer-lock.mts", import.meta.url).href;
  const result = spawnSync(process.execPath, ["--import", new URL("../../hooks/runtime/value.mts", import.meta.url).href, "--import", lease.preload, "--input-type=module", "-e",
    `import { joinWriterLock } from ${JSON.stringify(testModule)}; const joined=joinWriterLock(${JSON.stringify(state)}); if (!joined) process.exit(2); joined.release();`], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(acquireWriterLock(state), undefined);
  lease.release();
  const next = acquireWriterLock(state);
  assert.ok(next);
  next.release();
});

function shippedLease(lock: string, nonce: string, owner: string): string {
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

test("the v0.26.0 updater can hand its lock to the refreshed installer", async (t) => {
  const state = await mkdtemp(join(tmpdir(), "agentkit legacy writer lock "));
  t.after(() => rm(state, { recursive: true, force: true }));
  const lease = acquireWriterLock(state);
  assert.ok(lease);
  try {
    const owner = (await readdir(lease.path))[0];
    assert.ok(owner);
    const nonce = owner.slice(String(process.pid).length + 1);
    const testModule = new URL("../../src/installer/updates/writer-lock.mts", import.meta.url).href;
    const attempt = (preload: string, setup = "") => {
      const result = spawnSync(process.execPath, ["--import", preload, "--input-type=module", "-e",
        `import { rmSync } from "node:fs"; import { joinWriterLock } from ${JSON.stringify(testModule)};
         ${setup} const joined = joinWriterLock(${JSON.stringify(state)}); if (!joined) process.exitCode = 2;
         else joined.release();`, "--", "--refresh-native"], { encoding: "utf8" });
      assert.ifError(result.error);
      assert.equal(result.stderr, "");
      return result.status;
    };
    const legacy = shippedLease(lease.path, nonce, owner);
    assert.equal(attempt(legacy), 0);
    assert.equal(acquireWriterLock(state), undefined);
    assert.equal(attempt(legacy + "%0A"), 2);

    const unrelatedOwner = "99999999-" + nonce;
    await writeFile(join(lease.path, unrelatedOwner), "");
    assert.equal(attempt(shippedLease(lease.path, nonce, unrelatedOwner)), 2);
    await rm(join(lease.path, unrelatedOwner));
    const released = attempt(legacy, `
      rmSync(${JSON.stringify(join(lease.path, owner))});
    `);
    await writeFile(join(lease.path, owner), "");
    assert.equal(released, 2);
  } finally {
    lease.release();
  }
});

test("a bare environment variable cannot join a writer lock", async (t) => {
  const state = await mkdtemp(join(tmpdir(), "agentkit writer lock "));
  t.after(() => rm(state, { recursive: true, force: true }));
  await mkdir(join(state, "update.lock"));
  await writeFile(join(state, "update.lock", "99999999-.update-lock-forged"), "");
  process.env.AGENTKIT_UPDATE_LOCK = join(state, "update.lock");
  try {
    assert.equal(joinWriterLock(state), undefined);
  } finally {
    delete process.env.AGENTKIT_UPDATE_LOCK;
  }
});

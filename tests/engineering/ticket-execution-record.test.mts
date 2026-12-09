import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import type { ExecutionRecord as ExecutionRecordType } from "../../src/engineering/ticket-execution-record.mjs";

const compiled = join(process.cwd(), ".typescript-build/src/engineering/ticket-execution-record.mjs");
const { ExecutionRecord } = await import(pathToFileURL(compiled).href) as typeof import("../../src/engineering/ticket-execution-record.mjs");

declare const typedRecord: ExecutionRecordType<number>;
if (false) {
  const syncResult: number = typedRecord.locked((record) => record ?? 0);
  void syncResult;
  // @ts-expect-error lock callbacks must finish before the lock is released
  typedRecord.locked(() => Promise.resolve(1));
  const unionResult = (record: number | undefined): number | Promise<void> => record ?? Promise.resolve();
  // @ts-expect-error a union containing a promise-like result is not synchronous
  typedRecord.locked(unionResult);
}

function testRecord(path: string): InstanceType<typeof ExecutionRecord<unknown>> {
  return new ExecutionRecord(path, (file) => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    }
  });
}

test("ticket record write removes its temporary file when publication fails", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit record write "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "record");
  mkdirSync(path);
  const record = testRecord(path);

  assert.throws(() => record.save({ status: "pending" }), /EISDIR|EPERM|illegal operation/i);
  assert.deepEqual(readdirSync(root), ["record"]);
});

test("ticket record lock cleanup preserves the action failure", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit record lock "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "record.json");
  const lock = `${path}.node-lock`;
  const record = testRecord(path);

  assert.throws(() => record.locked(() => {
    rmSync(lock);
    mkdirSync(lock);
    throw new Error("primary action failed");
  }), (error: unknown) => {
    assert.ok(error instanceof AggregateError);
    assert.match(error.message, /operation and lock cleanup failed/);
    assert.match(String(error.errors[0]), /primary action failed/);
    assert.ok(error.errors.length > 1);
    return true;
  });
});

test("ticket record lock cleanup reports cleanup-only failures", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit record cleanup "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "record.json");
  const lock = `${path}.node-lock`;
  const record = testRecord(path);

  assert.throws(() => record.locked(() => {
    rmSync(lock);
    mkdirSync(lock);
    return "completed";
  }), (error: unknown) => {
    assert.ok(error instanceof AggregateError);
    assert.match(error.message, /lock cleanup failed/);
    assert.equal(error.errors.length, 1);
    return true;
  });
});

test("ticket record lock rethrows undefined instead of returning an unassigned result", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit record undefined "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const record = testRecord(join(root, "record.json"));

  assert.throws(() => record.locked(() => { throw undefined; }), (error) => error === undefined);
});

test("ticket record contenders recover a dead reaper marker and serialize", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit record reap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "record.json");
  const lock = `${path}.node-lock`;
  const dead = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
  assert.equal(dead.status, 0, dead.stderr);
  const token = "deadbeef-1234";
  writeFileSync(lock, `${dead.stdout} ${token}`);
  writeFileSync(`${lock}.reap`, `${dead.stdout} ${token}`);
  const log = join(root, "lock.log");
  const recordModule = pathToFileURL(compiled).href;
  const script = `import { appendFileSync } from "node:fs";
    import { ExecutionRecord } from ${JSON.stringify(recordModule)};
    new ExecutionRecord(process.argv[1], () => undefined).locked(() => {
      appendFileSync(process.argv[2], "enter\\n");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      appendFileSync(process.argv[2], "exit\\n");
    });`;
  const contenders = [spawn(process.execPath, ["--input-type=module", "-e", script, path, log]),
    spawn(process.execPath, ["--input-type=module", "-e", script, path, log])];
  const results = await Promise.all(contenders.map((child) => new Promise<{ code: number | null; error?: Error }>((resolve) => {
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk; });
    child.once("error", (error) => resolve({ code: null, error }));
    child.once("close", (code) => {
      if (code !== 0) t.diagnostic(stderr);
      resolve({ code });
    });
  })));
  assert.deepEqual(results, [{ code: 0 }, { code: 0 }]);
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), ["enter", "exit", "enter", "exit"]);
  assert.equal(existsSync(lock), false);
  assert.equal(existsSync(`${lock}.reap`), false);
});

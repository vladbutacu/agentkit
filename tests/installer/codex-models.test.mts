import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import childProcess from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { listCodexModels } from "../../src/installer/codex-models.mts";

test("Codex model discovery reports temporary-home cleanup failures without failing setup", async (t) => {
  const originalSpawn = childProcess.spawn;
  const originalRemove = fs.rmSync;
  const diagnostics: string[] = [];
  const originalError = console.error;
  class Child extends EventEmitter {
    readonly stdin = Object.assign(new EventEmitter(), {
      end() {},
      write: (line: string) => {
        const request = JSON.parse(line) as { id?: number };
        const response = request.id === 1 ? { id: 1, result: {} } : { id: 2, result: { data: [] } };
        queueMicrotask(() => this.stdout.emit("data", `${JSON.stringify(response)}\n`));
      },
    });
    readonly stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    exitCode: number | null = null;
    kill() {
      queueMicrotask(() => {
        this.exitCode = 0;
        this.emit("close", 0);
      });
      return true;
    }
  }
  childProcess.spawn = (() => new Child()) as unknown as typeof childProcess.spawn;
  fs.rmSync = ((path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path).includes("agentkit-codex-models-")) throw new Error("synthetic cleanup failure");
    return originalRemove(path, options);
  }) as typeof fs.rmSync;
  console.error = (message?: unknown) => diagnostics.push(String(message));
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.spawn = originalSpawn;
    fs.rmSync = originalRemove;
    console.error = originalError;
    syncBuiltinESMExports();
  });

  assert.deepEqual(await listCodexModels(), []);
  assert.deepEqual(diagnostics, ["Agentkit could not remove its temporary Codex model directory."]);
});

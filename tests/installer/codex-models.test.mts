import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import childProcess from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { listCodexModels } from "../../src/installer/codex-models.mts";

test("Codex model discovery reads models from the app server", async (t) => {
  const bin = fs.mkdtempSync(join(tmpdir(), "agentkit-codex-test-"));
  const originalPath = process.env.PATH;
  const originalPathext = process.env.PATHEXT;
  const windows = process.platform === "win32";
  const helper = join(bin, "server.mjs");
  fs.writeFileSync(helper, `import { createInterface } from "node:readline";
    createInterface({ input: process.stdin }).on("line", (line) => {
      const request = JSON.parse(line);
      if (request.id === 1) console.log(JSON.stringify({ id: 1, result: {} }));
      if (request.id === 2) console.log(JSON.stringify({ id: 2, result: { data: [{ id: "model-a", model: "model-a", displayName: "Model A", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "high" }] }] } }));
    });`);
  fs.writeFileSync(join(bin, windows ? "codex.cmd" : "codex"), windows
    ? `@echo off\r\n"${process.execPath}" "${helper}"\r\n`
    : `#!/bin/sh\nexec "${process.execPath}" "${helper}"\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${windows ? ";" : ":"}${originalPath ?? ""}`;
  if (windows) process.env.PATHEXT = ".EXE;.CMD;.BAT";
  t.after(() => {
    if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath;
    if (originalPathext === undefined) delete process.env.PATHEXT; else process.env.PATHEXT = originalPathext;
    fs.rmSync(bin, { recursive: true, force: true });
  });
  assert.deepEqual(await listCodexModels(), [{ id: "model-a", label: "Model A", efforts: ["high"] }]);
});

test("Codex model discovery cleans up when spawning throws", async (t) => {
  const originalSpawn = childProcess.spawn;
  const originalRemove = fs.rmSync;
  let removed = false;
  childProcess.spawn = (() => { throw new TypeError("invalid command"); }) as typeof childProcess.spawn;
  fs.rmSync = ((path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path).includes("agentkit-codex-models-")) removed = true;
    return originalRemove(path, options);
  }) as typeof fs.rmSync;
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.spawn = originalSpawn;
    fs.rmSync = originalRemove;
    syncBuiltinESMExports();
  });
  assert.deepEqual(await listCodexModels(), []);
  assert.equal(removed, true);
});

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

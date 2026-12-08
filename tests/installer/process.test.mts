import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { spawnOnHost } from "../../hooks/runtime/process.mts";

test("Windows runs a batch file with a spaced argument", { skip: process.platform !== "win32" }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit process "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "echo.cmd");
  writeFileSync(command, "@echo off\r\necho %~1\r\n");
  const result = spawnOnHost(command, ["two words"], { encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), "two words");
});

test("Windows rejects command names that cannot be safely escaped", { skip: process.platform !== "win32" }, () => {
  assert.throws(() => spawnOnHost("unsafe%command.cmd", [], { encoding: "utf8" }), { code: "ERR_INVALID_ARG_VALUE" });
});

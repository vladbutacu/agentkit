import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCommand } from "../../src/engineering/ticket-execution-command.mts";

const node = process.execPath;

test("a command needs a program, and a missing program is an error", () => {
  assert.throws(() => runCommand([], { cwd: tmpdir() }), /Command is required/);
  assert.throws(() => runCommand([join(tmpdir(), "no-such-program-for-agentkit")], { cwd: tmpdir() }), /ENOENT/);
});

test("a command returns its exit status and both output streams, and takes standard input", () => {
  const result = runCommand([node, "-e", "process.stdout.write(require('fs').readFileSync(0, 'utf8')); console.error('warn'); process.exit(3)"],
    { cwd: tmpdir(), input: "typed" });
  assert.deepEqual(result, { exitCode: 3, stdout: "typed", stderr: "warn\n" });
});

test("a command runs in the folder it is given", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "agentkit command cwd "));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const result = runCommand([node, "-p", "process.cwd()"], { cwd: folder });
  assert.equal(result.stdout.trim(), realpathSync(folder));
});

test("output sent elsewhere is not captured", () => {
  const result = runCommand([node, "-e", "0"], { cwd: tmpdir(), stdout: 2, stderr: 2 });
  assert.deepEqual(result, { exitCode: 0, stdout: "", stderr: "" });
});

test("a command stopped by a signal is reported as interrupted", { skip: process.platform === "win32" }, () => {
  assert.throws(() => runCommand([node, "-e", "process.kill(process.pid, 'SIGTERM')"], { cwd: tmpdir() }),
    /Command interrupted by SIGTERM/);
});


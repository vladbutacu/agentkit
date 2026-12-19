import assert from "node:assert/strict";
import { test } from "node:test";
import { run, runStatus } from "../../src/installer/installer-commands.mts";

test("installer command failures preserve spawn cause and report its code", () => {
  const status = runStatus("agentkit-missing-command", []);
  assert.notEqual(status.status, 0);
  assert.equal(status.stdout, "");
  assert.equal((status.error as NodeJS.ErrnoException).code, "ENOENT");
  assert.throws(() => run("agentkit-missing-command", []), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /Command failed.*spawn error/);
    assert.equal((error.cause as NodeJS.ErrnoException).code, "ENOENT");
    return true;
  });
});

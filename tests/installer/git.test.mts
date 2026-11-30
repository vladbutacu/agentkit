import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitOrigin, run, runStatus } from "../../src/installer/installer-commands.mts";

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

test("Git origin lookup distinguishes an absent remote from a broken checkout", (t) => {
  const repo = mkdtempSync(join(tmpdir(), "agentkit origin "));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  assert.equal(gitOrigin(repo), undefined);
  execFileSync("git", ["init", "--quiet", repo]);
  assert.equal(gitOrigin(repo), undefined);
  execFileSync("git", ["-C", repo, "remote", "add", "origin", "https://example.test/repo.git"]);
  assert.equal(gitOrigin(repo), "https://example.test/repo.git");
  const config = join(repo, ".git", "config");
  const original = readFileSync(config, "utf8");
  writeFileSync(config, "not a valid git config\n");
  assert.throws(() => gitOrigin(repo), /Could not read Git origin|Command failed/);
  writeFileSync(config, original);
});

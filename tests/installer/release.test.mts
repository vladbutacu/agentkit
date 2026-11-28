import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../hooks/runtime/release.mjs", import.meta.url));

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test("the release probe uses a checkout's own HEAD and leaves enclosing repositories alone", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit release "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  const local = join(root, "installed");
  const extracted = join(local, "archive");
  const worktree = join(root, "linked");
  const marker = join(root, "state", "update-check.json");
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const command of ["osascript", "notify-send"]) {
    writeFileSync(join(bin, command), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  }
  mkdirSync(origin);
  git(origin, "init", "-b", "main");
  git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-m", "first");
  git(origin, "tag", "v1.0.0");
  git(root, "clone", origin, local);
  git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-m", "second");
  git(origin, "tag", "v1.1.0");
  mkdirSync(extracted);
  git(local, "worktree", "add", "--detach", worktree, "v1.0.0");

  const check = (repo: string, options: Record<string, string> = {}) => spawnSync(process.execPath,
    [entry, repo, marker], { encoding: "utf8", env: { ...process.env, PATH: [bin, process.env.PATH ?? ""].join(delimiter), ...options } });
  let result = check(extracted);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(existsSync(marker), false);
  assert.equal(git(local, "tag", "--list"), "v1.0.0");

  result = check(worktree, { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(existsSync(marker), false);

  result = check(worktree);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /v1\.1\.0 available \(running v1\.0\.0\)/);
  assert.equal(check(worktree).stdout, result.stdout);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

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
    const script = '#!/bin/sh\n[ "$AGENTKIT_TEST_NOTIFY_FAILURE" = "1" ] && exit 1\nexit 0\n';
    writeFileSync(join(bin, command), script, { mode: 0o755 });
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

  result = check(worktree, { GIT_COMMON_DIR: root });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(existsSync(marker), false);

  result = check(worktree);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /v1\.1\.0 available \(running v1\.0\.0\)/);
  assert.match(result.stdout, /Run: node '[^']*\/hooks\/runtime\/install\.mjs' --update/);
  assert.doesNotMatch(result.stdout, /make -C/);
  assert.equal(check(worktree).stdout, result.stdout);
  writeFileSync(marker, "{");
  result = check(worktree);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /v1\.1\.0 available/);
  assert.doesNotThrow(() => JSON.parse(readFileSync(marker, "utf8")));

  rmSync(marker);
  result = check(worktree, { AGENTKIT_TEST_NOTIFY_FAILURE: "1" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /v1\.1\.0 available/);
  assert.equal(result.stderr.trim(), "Agentkit could not show a desktop update notification; the release notice remains available in this session.");
  assert.equal(JSON.parse(readFileSync(marker, "utf8")).notified, 0);

  const blockedParent = join(root, "blocked-cache");
  writeFileSync(blockedParent, "not a directory");
  result = spawnSync(process.execPath, [entry, worktree, join(blockedParent, "update-check.json")], {
    encoding: "utf8", env: { ...process.env, PATH: [bin, process.env.PATH ?? ""].join(delimiter) },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /v1\.1\.0 available/);
  assert.match(result.stderr, /could not cache the update notice/i);
});

test("a failed Git describe probe is not cached as a completed notification check", { skip: process.platform === "win32" }, (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit release probe "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  const local = join(root, "installed");
  const marker = join(root, "state", "update-check.json");
  const bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(origin);
  git(origin, "init", "-b", "main");
  git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-m", "first");
  git(origin, "tag", "v1.0.0");
  git(root, "clone", origin, local);
  git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-m", "second");
  git(origin, "tag", "v1.1.0");
  const realGit = spawnSync("which", ["git"], { encoding: "utf8" }).stdout.trim();
  assert.ok(realGit);
  writeFileSync(join(bin, "git"), `#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
if (process.env.AGENTKIT_TEST_GIT_FAILURE && args.includes(process.env.AGENTKIT_TEST_GIT_FAILURE)) {
  process.stderr.write("fatal: injected Git failure\\n"); process.exit(2);
}
const result = spawnSync(${JSON.stringify(realGit)}, args, { stdio: "inherit" });
process.exit(result.status ?? 1);
`, { mode: 0o755 });
  const fakePath = [bin, process.env.PATH ?? ""].filter(Boolean).join(delimiter);
  const check = (path: string, failure?: string) => spawnSync(process.execPath, [entry, local, marker], {
    encoding: "utf8", env: { ...process.env, PATH: path, AGENTKIT_TEST_GIT_FAILURE: failure },
  });
  const failed = check(fakePath, "describe");
  assert.equal(failed.status, 0, failed.stderr);
  assert.equal(failed.stdout, "");
  assert.equal(existsSync(marker), false);

  const retried = check(process.env.PATH ?? "");
  assert.equal(retried.status, 0, retried.stderr);
  assert.match(retried.stdout, /v1\.1\.0 available/);
  assert.equal(existsSync(marker), true);

  rmSync(marker);
  const ancestryFailure = check(fakePath, "merge-base");
  assert.equal(ancestryFailure.status, 0, ancestryFailure.stderr);
  assert.equal(ancestryFailure.stdout, "");
  assert.equal(existsSync(marker), false);
  const ancestryRetry = check(process.env.PATH ?? "");
  assert.equal(ancestryRetry.status, 0, ancestryRetry.stderr);
  assert.match(ancestryRetry.stdout, /v1\.1\.0 available/);
  assert.equal(existsSync(marker), true);
});

test("importing the release entry does not run its CLI", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(entry).href)})`], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
});

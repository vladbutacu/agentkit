import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { executable } from "../../src/installer/paths.mts";
import { installerFixture, put } from "./installer-fixture.mts";

const installer = fileURLToPath(new URL("../../hooks/runtime/install.mjs", import.meta.url));

test("an update requiring a newer runtime leaves the installed revision in place", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit update "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  const local = join(root, "installed");
  mkdirSync(origin);
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = (message: string) =>
    git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-am", message);
  git(origin, "init", "-b", "main");
  mkdirSync(join(origin, "hooks", "runtime"), { recursive: true });
  copyFileSync(installer, join(origin, "hooks", "runtime", "install.mjs"));
  writeFileSync(join(origin, ".node-version"), "26.13.1\n");
  git(origin, "add", ".");
  commit("old release");
  git(origin, "tag", "v1.0.0");
  git(root, "clone", origin, local);
  const oldHead = git(local, "rev-parse", "HEAD");
  writeFileSync(join(origin, ".node-version"), "90.1.0\n");
  commit("unavailable runtime");
  git(origin, "tag", "v2.0.0");

  const update = spawnSync(process.execPath, [join(local, "hooks", "runtime", "install.mjs"), "--update"], {
    encoding: "utf8", cwd: local,
  });
  assert.equal(update.status, 1, update.stderr);
  assert.match(update.stderr, /v2\.0\.0 requires Node\.js 90\.1\.0/);
  assert.equal(git(local, "rev-parse", "HEAD"), oldHead);
  assert.equal(git(local, "symbolic-ref", "--short", "HEAD"), "main");
});

test("the launcher restores a pre-Node revision when the legacy updater checked out a tag without Node", {
  skip: process.platform === "win32",
}, (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  put(join(kit.repo, "scripts", "install.py"), "legacy entry point fixture\n");
  const old = kit.commit(kit.repo, "legacy release");
  kit.git(kit.repo, "tag", "v1.0.0");
  kit.git(kit.repo, "checkout", "--detach", "v1.0.0");
  const source = new URL("../../", import.meta.url);
  for (const name of ["install.sh", "hooks/runtime/check-node.mjs"]) {
    copyFileSync(new URL(name, source), join(kit.repo, name));
  }
  rmSync(join(kit.repo, "scripts"), { recursive: true });
  const current = kit.commit(kit.repo, "first Node release");
  kit.git(kit.repo, "tag", "v2.0.0");
  kit.git(kit.repo, "checkout", "--detach", "v1.0.0");
  kit.git(kit.repo, "checkout", "--detach", "v2.0.0");

  const restrictedPath = join(kit.root, "without node");
  mkdirSync(restrictedPath);
  for (const name of ["git", "dirname", "cat"]) {
    const path = executable(name);
    assert.ok(path, `Missing test prerequisite ${name}`);
    symlinkSync(path, join(restrictedPath, name));
  }
  const installed = spawnSync("/bin/sh", [join(kit.repo, "install.sh")], {
    cwd: kit.repo, env: { ...kit.env, PATH: restrictedPath, MAKELEVEL: "0" }, encoding: "utf8",
  });
  assert.equal(installed.status, 1);
  assert.match(installed.stderr, /Install Node\.js/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), current);

  const overridden = spawnSync("/bin/sh", [join(kit.repo, "install.sh")], {
    cwd: kit.repo, env: { ...kit.env, PATH: restrictedPath, MAKELEVEL: "1", GIT_WORK_TREE: kit.repo }, encoding: "utf8",
  });
  assert.equal(overridden.status, 1);
  assert.doesNotMatch(overridden.stderr, /Restored the previous Agentkit revision/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), current);

  const update = spawnSync("/bin/sh", [join(kit.repo, "install.sh")], {
    cwd: kit.repo, env: { ...kit.env, PATH: restrictedPath, MAKELEVEL: "1" }, encoding: "utf8",
  });
  assert.equal(update.status, 1);
  assert.match(update.stderr, /Restored the previous Agentkit revision/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), old);
});

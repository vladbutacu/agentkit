import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

function automaticUpdateFixture(t: Parameters<typeof installerFixture>[0], releaseOnly = false) {
  const kit = installerFixture(t);
  const origin = join(kit.root, "release source");
  const receipt = join(kit.root, "reinstall.jsonl");
  const entry = join("hooks", "runtime", "install.mjs");
  kit.init(origin);
  put(join(origin, ".node-version"), "26.13.1\n");
  put(join(origin, entry), "// old installer\n");
  const previous = kit.commit(origin, "previous release");
  kit.git(origin, "tag", "v1.0.0");
  const repo = kit.repo + "-installed";
  const cloneArgs = releaseOnly ? ["--branch", "v1.0.0", "--single-branch"] : [];
  kit.git(kit.root, "clone", ...cloneArgs, origin, repo);
  kit.git(repo, "checkout", "--detach", "v1.0.0");
  put(join(origin, entry), `
import { appendFileSync, writeFileSync } from "node:fs";
const supportedOptions = { "refresh-native": { type: "boolean" }, "run-auto-update": { type: "boolean" } };
if (process.argv.includes("--help")) {
  console.log("Options: " + Object.keys(supportedOptions).map((name) => "--" + name).join(" "));
  process.exit(0);
}
appendFileSync(process.env.AGENTKIT_TEST_UPDATE_RECEIPT, JSON.stringify(process.argv.slice(2)) + "\\n");
if (process.env.AGENTKIT_TEST_UPDATE_HOLD === "true") {
  await new Promise((done) => setTimeout(done, 2000));
  writeFileSync(process.env.AGENTKIT_TEST_UPDATE_RECEIPT + ".done", "");
}
process.exitCode = process.env.AGENTKIT_TEST_UPDATE_FAIL === "true" ? 7 : 0;
`);
  const latest = kit.commit(origin, "latest release");
  kit.git(origin, "tag", "v2.0.0");
  put(join(origin, "unreleased.txt"), "Development work.\n");
  const unreleased = kit.commit(origin, "unreleased work");
  const builtUpdater = new URL("../../.typescript-build/src/installer/update.mjs", import.meta.url).href;
  const args = [
    "--input-type=module", "-e",
    `import { update } from ${JSON.stringify(builtUpdater)}; try {
      process.exitCode = await update(process.argv[1], {
        automatic: true, state: process.argv[2], tools: ["codex", "cursor"],
      });
    } catch (error) { console.error(error.message); process.exitCode = 1; }`,
    repo, kit.state,
  ];
  const options = (extraEnv: NodeJS.ProcessEnv) => ({
    env: { ...kit.env, AGENTKIT_TEST_UPDATE_RECEIPT: receipt, ...extraEnv }, cwd: repo, encoding: "utf8" as const,
  });
  const invoke = (extraEnv: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath, args, options(extraEnv));
  const start = (extraEnv: NodeJS.ProcessEnv) => spawn(process.execPath, args, options(extraEnv));
  const receipts = () => existsSync(receipt) ? readFileSync(receipt, "utf8").trim().split("\n")
    .map((line) => JSON.parse(line) as string[]) : [];
  return { ...kit, repo, origin, previous, latest, unreleased, invoke, start, receipts, finished: receipt + ".done" };
}

test("automatic update installs the published stable tag and refreshes only the selected hosts", (t) => {
  const kit = automaticUpdateFixture(t);
  kit.git(kit.repo, "fetch", "origin");
  kit.git(kit.repo, "tag", "v9.0.0", kit.unreleased);
  kit.git(kit.origin, "tag", "v3.0.0-rc.1", kit.unreleased);

  const result = kit.invoke();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
  assert.deepEqual(kit.receipts(), [["--tools", "codex,cursor", "--refresh-native"]]);
  assert.equal(kit.invoke().status, 0);
  assert.equal(kit.receipts().length, 1);
});

test("automatic update leaves a modified or branch checkout untouched", (t) => {
  const kit = automaticUpdateFixture(t);
  put(join(kit.repo, "untracked.txt"), "User work.\n");
  const dirty = kit.invoke();
  assert.equal(dirty.status, 1, dirty.stdout + dirty.stderr);
  assert.match(dirty.stderr, /uncommitted changes/i);
  assert.equal(readFileSync(join(kit.repo, "untracked.txt"), "utf8"), "User work.\n");
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);

  rmSync(join(kit.repo, "untracked.txt"));
  kit.git(kit.repo, "checkout", "main");
  const branch = kit.invoke();
  assert.equal(branch.status, 1, branch.stdout + branch.stderr);
  assert.match(branch.stderr, /detached/i);
  assert.equal(kit.git(kit.repo, "symbolic-ref", "--short", "HEAD"), "main");
  assert.deepEqual(kit.receipts(), []);
});

test("Git updates preserve ignored files that a newer release would overwrite", (t) => {
  const kit = automaticUpdateFixture(t);
  const ignore = join(kit.root, "ignore");
  put(ignore, "unreleased.txt\n");
  kit.git(kit.repo, "config", "core.excludesFile", ignore);
  put(join(kit.repo, "unreleased.txt"), "Keep local data\n");
  kit.git(kit.origin, "tag", "v3.0.0", kit.unreleased);
  assert.equal(kit.git(kit.repo, "status", "--porcelain"), "");
  const result = kit.invoke();
  assert.notEqual(result.status, 0);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);
  assert.equal(readFileSync(join(kit.repo, "unreleased.txt"), "utf8"), "Keep local data\n");
});

test("an automatic update that fails to refresh hosts retries the installed release", (t) => {
  const kit = automaticUpdateFixture(t);
  const failed = kit.invoke({ AGENTKIT_TEST_UPDATE_FAIL: "true" });
  assert.equal(failed.status, 7, failed.stdout + failed.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
  assert.equal(kit.invoke().status, 0);
  assert.equal(kit.invoke().status, 0);
  assert.deepEqual(kit.receipts(), [
    ["--tools", "codex,cursor", "--refresh-native"],
    ["--tools", "codex,cursor", "--refresh-native"],
  ]);
});

test("a second automatic update leaves the running installer alone", async (t) => {
  const kit = automaticUpdateFixture(t);
  const first = kit.start({ AGENTKIT_TEST_UPDATE_HOLD: "true" });
  t.after(() => { if (first.exitCode === null) first.kill(); });
  const exited = once(first, "close");
  const deadline = Date.now() + 5_000;
  while (!kit.receipts().length && Date.now() < deadline) await delay(20);
  assert.equal(kit.receipts().length, 1, "first updater entered the installer");
  const second = kit.invoke();
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /already running/i);
  assert.deepEqual(await exited, [0, null]);
  assert.equal(kit.receipts().length, 1);
});

test("automatic update resolves origin main in a single-tag install", (t) => {
  const kit = automaticUpdateFixture(t, true);
  assert.equal(kit.git(kit.repo, "for-each-ref", "refs/remotes/origin/main"), "");
  const result = kit.invoke();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
});

test("automatic update refuses broken and incompatible installers before checkout", (t) => {
  const kit = automaticUpdateFixture(t);
  const entry = join(kit.origin, "hooks", "runtime", "install.mjs");
  put(entry, 'const options = { "refresh-native": { type: "boolean" } };\nconst broken = ;\n');
  kit.commit(kit.origin, "installer syntax error");
  kit.git(kit.origin, "tag", "v3.0.0");
  const broken = kit.invoke();
  assert.equal(broken.status, 1, broken.stdout + broken.stderr);
  assert.match(broken.stderr, /v3\.0\.0.*installer could not start/i);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);

  put(entry, "export const version = 4;\n");
  kit.commit(kit.origin, "installer cannot refresh native plugins");
  kit.git(kit.origin, "tag", "v4.0.0");
  const incompatible = kit.invoke();
  assert.equal(incompatible.status, 1, incompatible.stdout + incompatible.stderr);
  assert.match(incompatible.stderr, /v4\.0\.0.*--refresh-native/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);
  assert.deepEqual(kit.receipts(), []);
});

test("an automatic update waits while an orphaned installer is still running", {
  skip: process.platform === "win32",
}, async (t) => {
  const kit = automaticUpdateFixture(t);
  const first = kit.start({ AGENTKIT_TEST_UPDATE_HOLD: "true" });
  t.after(() => { if (first.exitCode === null && first.signalCode === null) first.kill(); });
  const exited = once(first, "exit");
  const deadline = Date.now() + 5_000;
  while (!kit.receipts().length && Date.now() < deadline) await delay(20);
  assert.equal(kit.receipts().length, 1, "first updater entered the installer");
  first.kill("SIGKILL");
  await exited;
  const second = kit.invoke();
  const installerDeadline = Date.now() + 15_000;
  while (!existsSync(kit.finished) && Date.now() < installerDeadline) await delay(20);
  assert.ok(existsSync(kit.finished), "orphaned installer completed");
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /already running/i);
  assert.equal(kit.receipts().length, 1);
  assert.equal(kit.invoke().status, 0);
  assert.equal(kit.receipts().length, 2);
});

test("automatic update checks installer imports before replacing the running release", (t) => {
  const kit = automaticUpdateFixture(t);
  put(join(kit.origin, "hooks", "runtime", "install.mjs"), `
import "./missing.mjs";
const options = { "refresh-native": { type: "boolean" }, "run-auto-update": { type: "boolean" } };
console.log("Options: --refresh-native --run-auto-update");
`);
  kit.commit(kit.origin, "installer missing its imported module");
  kit.git(kit.origin, "tag", "v3.0.0");
  const result = kit.invoke();

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /v3\.0\.0.*installer could not start/i);
  assert.match(result.stderr, /missing\.mjs/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);
});

test("automatic update rejects an installer whose help omits the scheduled option", (t) => {
  const kit = automaticUpdateFixture(t);
  put(join(kit.origin, "hooks", "runtime", "install.mjs"), `
const options = { "refresh-native": { type: "boolean" } };
if (process.argv.includes("--help")) console.log("Options: --refresh-native");
`);
  kit.commit(kit.origin, "installer without scheduled update support");
  kit.git(kit.origin, "tag", "v3.0.0");
  const result = kit.invoke();

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /v3\.0\.0.*--run-auto-update/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);
});

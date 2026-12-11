import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { executable } from "../../hooks/runtime/process.mjs";
import { installerFixture, put } from "./installer-fixture.mts";
import { isolatedGitEnvironment } from "../git-fixture.mts";

const installer = fileURLToPath(new URL("../../hooks/runtime/install.mjs", import.meta.url));

test("an update requiring a newer runtime leaves the installed revision in place", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit update "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  const local = join(root, "installed");
  const gitEnv = isolatedGitEnvironment(join(root, "git-global", "config"));
  mkdirSync(origin);
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: gitEnv });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const commit = (message: string) =>
    git(origin, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-am", message);
  git(origin, "init", "-b", "main");
  mkdirSync(join(origin, "hooks", "runtime"), { recursive: true });
  copyFileSync(installer, join(origin, "hooks", "runtime", "install.mjs"));
  copyFileSync(new URL("../../hooks/runtime/process.mjs", import.meta.url), join(origin, "hooks", "runtime", "process.mjs"));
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
    encoding: "utf8", cwd: local, env: gitEnv,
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
  put(join(origin, "hooks/runtime/install-dependencies.json"), "[]\n");
  const previous = kit.commit(origin, "previous release");
  kit.git(origin, "tag", "v1.0.0");
  const repo = kit.repo + "-installed";
  const cloneArgs = releaseOnly ? ["--branch", "v1.0.0", "--single-branch"] : [];
  kit.git(kit.root, "clone", ...cloneArgs, origin, repo);
  kit.git(repo, "checkout", "--detach", "v1.0.0");
  put(join(origin, entry), `
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
const supportedOptions = { "refresh-native": { type: "boolean" }, "run-auto-update": { type: "boolean" } };
if (process.argv.includes("--help")) {
  console.log("Options: " + Object.keys(supportedOptions).map((name) => "--" + name).join(" "));
  process.exit(0);
}
if (process.env.AGENTKIT_TEST_INSTALLER_READY && process.env.AGENTKIT_TEST_INSTALLER_RELEASE) {
  writeFileSync(process.env.AGENTKIT_TEST_INSTALLER_READY, String(process.pid));
  while (!existsSync(process.env.AGENTKIT_TEST_INSTALLER_RELEASE)) await new Promise((done) => setTimeout(done, 20));
}
appendFileSync(process.env.AGENTKIT_TEST_UPDATE_RECEIPT, JSON.stringify(process.argv.slice(2)) + "\\n");
if (process.env.AGENTKIT_TEST_PROFILES) {
  const { VIBE_HOME, FREEHAND_HOME, PI_CODING_AGENT_DIR } = process.env;
  writeFileSync(process.env.AGENTKIT_TEST_PROFILES, JSON.stringify({ VIBE_HOME, FREEHAND_HOME, PI_CODING_AGENT_DIR }));
}
if (process.env.AGENTKIT_TEST_INSTALLER_DONE) writeFileSync(process.env.AGENTKIT_TEST_INSTALLER_DONE, "done");
process.exitCode = process.env.AGENTKIT_TEST_UPDATE_FAIL === "true" ? 7 : 0;
`);
  const latest = kit.commit(origin, "latest release");
  kit.git(origin, "tag", "v2.0.0");
  put(join(origin, "unreleased.txt"), "Development work.\n");
  const unreleased = kit.commit(origin, "unreleased work");
  const builtUpdater = new URL("../../.typescript-build/src/installer/updates/update.mjs", import.meta.url).href;
  const builtValues = new URL("../../.typescript-build/hooks/runtime/value.mjs", import.meta.url).href;
  let selectedHosts = ["codex", "cursor"];
  const args = [
    "--input-type=module", "-e",
    `import { update } from ${JSON.stringify(builtUpdater)}; import { errorText } from ${JSON.stringify(builtValues)}; try {
      process.exitCode = await update(process.argv[1], {
        automatic: true, state: process.argv[2], tools: JSON.parse(process.env.AGENTKIT_TEST_HOSTS ?? "[]"),
        loadTools: () => JSON.parse(process.env.AGENTKIT_TEST_HOSTS ?? "[]"),
      });
    } catch (error) { console.error(errorText(error)); process.exitCode = 1; }`,
    repo, kit.state,
  ];
  const builtPaths = new URL("../../.typescript-build/src/installer/paths.mjs", import.meta.url).href;
  const manualArgs = [...args];
  manualArgs[2] = `import { installPaths, profileEnvironment } from ${JSON.stringify(builtPaths)}; ` +
    manualArgs[2]!.replace("automatic: true", "automatic: false, profiles: profileEnvironment(installPaths(process.argv[1]))");
  const options = (extraEnv: NodeJS.ProcessEnv) => ({
    env: { ...kit.env, AGENTKIT_TEST_UPDATE_RECEIPT: receipt, AGENTKIT_TEST_HOSTS: JSON.stringify(selectedHosts),
      AGENTKIT_TEST_PROFILES: join(kit.root, "profiles.json"), ...extraEnv }, cwd: repo, encoding: "utf8" as const,
  });
  const start = (extraEnv: NodeJS.ProcessEnv = {}) => spawn(process.execPath, args, {
    cwd: repo, env: { ...kit.env, AGENTKIT_TEST_UPDATE_RECEIPT: receipt, AGENTKIT_TEST_HOSTS: JSON.stringify(selectedHosts), ...extraEnv }, stdio: ["ignore", "pipe", "pipe"],
  });
  const invoke = (extraEnv: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath, args, options(extraEnv));
  const invokeManual = (extraEnv: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath, manualArgs, options(extraEnv));
  const receipts = () => existsSync(receipt) ? readFileSync(receipt, "utf8").trim().split("\n")
    .map((line) => JSON.parse(line) as string[]) : [];
  const setHosts = (hosts: string[]) => { selectedHosts = hosts; };
  return { ...kit, repo, origin, previous, latest, unreleased, invoke, invokeManual, start, receipts, setHosts };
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

test("manual update selects the same stable release as scheduled updates", (t) => {
  const kit = automaticUpdateFixture(t);
  kit.git(kit.origin, "tag", "v3.0.0-rc.1", kit.unreleased);
  const builtUpdater = new URL("../../.typescript-build/src/installer/updates/update.mjs", import.meta.url).href;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { update } from ${JSON.stringify(builtUpdater)}; process.exitCode = await update(process.argv[1]);`, kit.repo], {
    cwd: kit.repo,
    env: { ...kit.env, AGENTKIT_TEST_UPDATE_RECEIPT: join(kit.root, "manual-update.jsonl") },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
});

test("manual update refreshes the resolved Vibe, Freehand and Pi profiles", (t) => {
  const kit = automaticUpdateFixture(t);
  kit.env.FREEHAND_HOME = "relative freehand";
  kit.env.VIBE_HOME = "relative vibe";
  kit.env.PI_CODING_AGENT_DIR = "relative pi";
  const result = kit.invokeManual();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(kit.root, "profiles.json"), "utf8")), {
    FREEHAND_HOME: join(kit.repo, "relative freehand"), VIBE_HOME: join(kit.repo, "relative vibe"),
    PI_CODING_AGENT_DIR: join(kit.repo, "relative pi"),
  });
});

test("manual Git update retries the failed release with its original hosts", (t) => {
  const kit = automaticUpdateFixture(t);
  const failed = kit.invokeManual({ AGENTKIT_TEST_UPDATE_FAIL: "true" });
  assert.equal(failed.status, 7, failed.stdout + failed.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
  kit.git(kit.origin, "tag", "v3.0.0", kit.unreleased);
  kit.setHosts([]);

  const retried = kit.invokeManual();
  assert.equal(retried.status, 0, retried.stdout + retried.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
  assert.deepEqual(kit.receipts(), [
    ["--tools", "codex,cursor", "--refresh-native"],
    ["--tools", "codex,cursor", "--refresh-native"],
  ]);
  assert.equal(readdirSync(kit.state).some((name) => name.startsWith("pending-update-")), false);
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
  const pendingName = readdirSync(kit.state).find((name) => name.startsWith("pending-update-"));
  assert.ok(pendingName);
  const pending = JSON.parse(readFileSync(join(kit.state, pendingName), "utf8"));
  assert.deepEqual(pending.tools, ["codex", "cursor"]);
  kit.setHosts([]);
  assert.equal(kit.invoke().status, 0);
  assert.equal(kit.invoke().status, 0);
  assert.deepEqual(kit.receipts(), [
    ["--tools", "codex,cursor", "--refresh-native"],
    ["--tools", "codex,cursor", "--refresh-native"],
  ]);
});

test("an automatic update without saved hosts cannot start a fresh refresh", (t) => {
  const kit = automaticUpdateFixture(t);
  kit.setHosts([]);
  const before = kit.git(kit.repo, "rev-parse", "HEAD");
  const result = kit.invoke();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /valid saved Agentkit host selections/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), before);
  assert.deepEqual(kit.receipts(), []);
  assert.equal(readdirSync(kit.state).some((name) => name.startsWith("pending-update-")), false);
});

test("automatic updates reject malformed or unrelated pending host selections", (t) => {
  const kit = automaticUpdateFixture(t);
  const name = `pending-update-${createHash("sha256").update(kit.repo).digest("hex")}`;
  const path = join(kit.state, name);
  const head = kit.git(kit.repo, "rev-parse", "HEAD");
  put(path, JSON.stringify({ version: 1, repo: kit.repo + "-other", commit: kit.latest, tools: ["codex"] }));
  const unrelated = kit.invoke();
  assert.equal(unrelated.status, 1);
  assert.match(unrelated.stderr, /does not match this installation/);
  assert.ok(unrelated.stderr.includes(path));
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), head);
  put(path, JSON.stringify({ version: 1, repo: kit.repo, commit: "bad", tools: ["codex"] }));
  const malformed = kit.invoke();
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /does not match this installation/);
  assert.ok(malformed.stderr.includes(path));
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), head);
  for (const tools of [["unknown"], ["codex", "codex"], []]) {
    put(path, JSON.stringify({ version: 1, repo: kit.repo, commit: kit.latest, tools }));
    const invalidTools = kit.invoke();
    assert.equal(invalidTools.status, 1);
    assert.match(invalidTools.stderr, /does not match this installation/);
    assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), head);
  }
});

test("invalid pending update records identify their path and preserve the checkout", (t) => {
  const kit = automaticUpdateFixture(t);
  const path = join(kit.state, `pending-update-${createHash("sha256").update(kit.repo).digest("hex")}`);
  const head = kit.git(kit.repo, "rev-parse", "HEAD");
  mkdirSync(path, { recursive: true });
  const directory = kit.invoke();
  assert.equal(directory.status, 1);
  assert.ok(directory.stderr.includes(path));
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), head);
  rmSync(path, { recursive: true });

  put(path, "{");
  const malformed = kit.invoke();
  assert.equal(malformed.status, 1);
  assert.ok(malformed.stderr.includes(path));
  assert.match(malformed.stderr, /Caused by: Expected property name/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), head);

  put(path, JSON.stringify({ version: 1, repo: kit.repo + "-other", commit: kit.latest, tools: ["codex"] }));
  const mismatched = kit.invoke();
  assert.equal(mismatched.status, 1);
  assert.ok(mismatched.stderr.includes(path));
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), head);
  assert.deepEqual(kit.receipts(), []);
});

test("legacy pending commits retry with fresh validated host selections", (t) => {
  const kit = automaticUpdateFixture(t);
  const name = `pending-update-${createHash("sha256").update(kit.repo).digest("hex")}`;
  put(join(kit.state, name), kit.latest);
  kit.setHosts(["claude"]);
  const result = kit.invoke();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.latest);
  assert.deepEqual(kit.receipts(), [["--tools", "claude", "--refresh-native"]]);
});

test("an installer lease survives its killed updater and blocks contenders until it exits", {
  skip: process.platform === "win32",
}, async (t) => {
  const kit = automaticUpdateFixture(t);
  const ready = join(kit.root, "installer.ready");
  const done = join(kit.root, "installer.done");
  const releaseDirectory = mkdtempSync(join(tmpdir(), "agentkit-installer-release-"));
  const release = join(releaseDirectory, "release");
  let installerPid = 0;
  const updater = kit.start({ AGENTKIT_TEST_INSTALLER_READY: ready, AGENTKIT_TEST_INSTALLER_RELEASE: release,
    AGENTKIT_TEST_INSTALLER_DONE: done });
  const updaterExit = new Promise((resolve) => updater.once("exit", (code, signal) => resolve({ code, signal })));
  updater.stdout?.resume();
  updater.stderr?.resume();
  t.after(async () => {
    writeFileSync(release, "");
    if (updater.exitCode === null && updater.signalCode === null) {
      updater.kill("SIGKILL");
      await new Promise<void>((resolve) => updater.once("exit", () => resolve()));
    }
    const childDeadline = Date.now() + 5_000;
    const installerRunning = () => {
      try {
        process.kill(installerPid, 0);
        return true;
      } catch {
        return false;
      }
    };
    while (installerPid && installerRunning() && Date.now() < childDeadline) await delay(20);
    if (installerPid && installerRunning()) process.kill(installerPid, "SIGKILL");
    rmSync(releaseDirectory, { recursive: true, force: true });
  });

  const deadline = Date.now() + 15_000;
  while (!existsSync(ready) && Date.now() < deadline) await delay(20);
  assert.equal(existsSync(ready), true, "the production installer claimed its lease");
  installerPid = Number(readFileSync(ready, "utf8"));
  assert.ok(Number.isSafeInteger(installerPid) && installerPid > 0);
  const invokeBounded = async () => {
    const child = kit.start();
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk; });
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      child.once("exit", (code, signal) => resolve({ code, signal })));
    const result = await Promise.race([exited, delay(5_000).then(() => undefined)]);
    if (!result) {
      child.kill("SIGKILL");
      await exited;
      return { status: null, stdout, stderr, error: new Error("update contender exceeded its deadline") };
    }
    return { status: result.code, stdout, stderr, error: undefined };
  };
  const whileOwned = await invokeBounded();
  assert.equal(whileOwned.error, undefined, "a contender should finish before its deadline");
  assert.equal(whileOwned.status, 0, whileOwned.stdout + whileOwned.stderr);
  assert.match(whileOwned.stdout, /already running/i);

  updater.kill("SIGKILL");
  assert.deepEqual(await updaterExit, { code: null, signal: "SIGKILL" });
  const whileOrphaned = await invokeBounded();
  assert.equal(whileOrphaned.error, undefined, "a contender should finish before its deadline");
  assert.equal(whileOrphaned.status, 0, whileOrphaned.stdout + whileOrphaned.stderr);
  assert.match(whileOrphaned.stdout, /already running/i);
  assert.equal(kit.receipts().length, 0);

  writeFileSync(release, "");
  const completionDeadline = Date.now() + 5_000;
  while (!existsSync(done) && Date.now() < completionDeadline) await delay(20);
  assert.ok(existsSync(done), "the installer should finish after its release signal");
  const childDeadline = Date.now() + 5_000;
  const installerRunning = () => {
    try { process.kill(installerPid, 0); return true; }
    catch { return false; }
  };
  while (installerRunning() && Date.now() < childDeadline) await delay(20);
  assert.equal(installerRunning(), false, "the installer process should exit before retry");
  const retry = await invokeBounded();
  assert.equal(retry.status, 0, retry.stdout + retry.stderr);
  assert.equal(kit.receipts().length, 2);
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

test("automatic installer preflight preserves import failures when staging cleanup also fails", (t) => {
  const kit = automaticUpdateFixture(t);
  put(join(kit.origin, "hooks/runtime/install.mjs"), 'import "./missing.mjs";\nconsole.log("Options: --refresh-native --run-auto-update");\n');
  kit.commit(kit.origin, "installer import failure");
  kit.git(kit.origin, "tag", "v3.0.0");
  const preload = join(kit.root, "fail-check-cleanup.mjs");
  put(preload, `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const remove = fs.rmSync;
fs.rmSync = (path, options) => String(path).includes("agentkit-upgrade-check-")
  ? (() => { throw new Error("check cleanup refused"); })()
  : remove(path, options);
syncBuiltinESMExports();
`);
  const result = kit.invoke({ NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /Operation and cleanup failed at automatic installer check/);
  assert.match(result.stderr, /missing\.mjs/);
  assert.match(result.stderr, /check cleanup refused/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), kit.previous);
});

test("update lock candidate cleanup failures remain visible", (t) => {
  const kit = automaticUpdateFixture(t);
  const preload = join(kit.root, "fail-lock-cleanup.mjs");
  put(preload, `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const remove = fs.rmSync;
fs.rmSync = (path, options) => String(path).includes(".update-lock-")
  ? (() => { throw new Error("lock cleanup refused"); })()
  : remove(path, options);
const rename = fs.renameSync;
fs.renameSync = (from, to) => String(from).includes(".update-lock-") && String(to).endsWith("update.lock")
  ? (() => { throw new Error("lock claim refused"); })()
  : rename(from, to);
syncBuiltinESMExports();
`);
  const before = kit.git(kit.repo, "rev-parse", "HEAD");
  const result = kit.invoke({ NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /Operation and cleanup failed at update lock candidate/);
  assert.match(result.stderr, /lock claim refused/);
  assert.match(result.stderr, /lock cleanup refused/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), before);
});

test("automatic update probes an installer with its declared runtime dependency tree", (t) => {
  const kit = automaticUpdateFixture(t);
  copyFileSync(new URL("../../hooks/runtime/process.mjs", import.meta.url), join(kit.origin, "hooks/runtime/process.mjs"));
  put(join(kit.origin, "hooks/runtime/install-dependencies.json"), JSON.stringify([
    "hooks/runtime/process.mjs", "hooks/runtime/helpers/startup.mjs", "hooks/runtime/helpers/nested.mjs",
  ]));
  put(join(kit.origin, "hooks/runtime/helpers/startup.mjs"), 'import "./nested.mjs";\n');
  put(join(kit.origin, "hooks/runtime/helpers/nested.mjs"), "export {};\n");
  put(join(kit.origin, "hooks/runtime/install.mjs"), `
import { appendFileSync } from "node:fs";
import "./helpers/startup.mjs";
if (process.argv.includes("--help")) console.log("Options: --refresh-native --run-auto-update");
else appendFileSync(process.env.AGENTKIT_TEST_UPDATE_RECEIPT, JSON.stringify(process.argv.slice(2)) + "\\n");
`);
  kit.commit(kit.origin, "installer with its sibling runtime module");
  const latest = kit.git(kit.origin, "rev-parse", "HEAD");
  kit.git(kit.origin, "tag", "v3.0.0");

  const result = kit.invoke();

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), latest);
  assert.deepEqual(kit.receipts(), [["--tools", "codex,cursor", "--refresh-native"]]);
});

test("a Git file read failure does not select the legacy updater or change HEAD", { skip: process.platform === "win32" }, (t) => {
  const kit = automaticUpdateFixture(t);
  kit.git(kit.origin, "tag", "v3.0.0", kit.latest);
  const before = kit.git(kit.repo, "rev-parse", "HEAD");
  const realGit = executable("git");
  assert.ok(realGit);
  const bin = join(kit.root, "failing-git");
  mkdirSync(bin);
  put(join(bin, "git"), `#!/bin/sh\ncase " $* " in *" show "*) echo "simulated git show failure" >&2; exit 2;; esac\nexec ${JSON.stringify(realGit)} "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  kit.env.PATH = `${bin}:${process.env.PATH}`;

  const result = kit.invoke();

  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /simulated git show failure/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), before);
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

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { controlServiceAction, controlServiceDefinition } from "../../src/installer/control-service.mts";
import { runControlServiceCli, runControlServiceMain } from "../../src/installer/control-service-entry.mts";
import { deleteMaintenanceTask, dispatchControlMaintenance, maintainControlService, parseMaintenanceArgs } from "../../src/installer/control-maintenance.mts";
import { deleteControlWorkerTask, dispatchControlWorker } from "../../src/installer/control-worker-dispatch.mts";
import { controlTaskXml } from "../../src/installer/control-task-xml.mts";
import { recoveryDiagnostic } from "../../src/installer/diagnostics.mts";
import { commandLine, gitOrigin, run, runStatus, verifiedGitDirectoryArgs } from "../../src/installer/installer-commands.mts";
import { profileEnvironment, requirePermanentSource, sharedReaders, validToolSelection, type InstallPaths } from "../../src/installer/paths.mts";
import { executable } from "../../hooks/runtime/process.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";

const entry = fileURLToPath(new URL("../../src/installer/control-service-entry.mts", import.meta.url));
const taskId = "0123abcd-4567-89ab-cdef-0123456789ab";

function withEnv(t: TestContext, values: Record<string, string | undefined>) {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  t.after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
}

function fixture(t: TestContext) {
  withEnv(t, { USERNAME: "AgentkitTest", USERDOMAIN: undefined });
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agentkit control support & ")));
  // A detached worker the test starts can still hold the folder for a moment on Windows.
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const paths: InstallPaths = { home, repo: join(home, "Agentkit Release"), config: join(home, "config"),
    state: join(home, "state", "agentkit"), data: join(home, "data", "agentkit"), tools: {} as InstallPaths["tools"] };
  mkdirSync(paths.state, { recursive: true });
  return { home, paths };
}

// A fake service manager for Linux whose startup flag changes when the service is enabled or disabled.
function linuxManager(startup: { value: string }) {
  const calls: string[][] = [];
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (program === "systemctl" && args[1] === "show" && args[3] === "--property=UnitFileState") return startup.value;
    if (program === "systemctl" && args[1] === "show") return "active";
    if (program === "systemctl" && (args[1] === "enable" || args[1] === "disable")) {
      startup.value = args[1] === "enable" ? "enabled" : "disabled";
    }
    return "";
  };
  return { calls, command };
}

const noRuntime = { assertStopped: async () => {}, removeState: async () => {} };

test("task XML names the interactive user, escapes markup and differs for maintenance", (t) => {
  const { paths } = fixture(t);
  const definition = controlServiceDefinition(paths, "win32");
  withEnv(t, { USERNAME: "Ann <&>", USERDOMAIN: "CORP" });
  const service = controlTaskXml(definition, "marker & more");
  assert.match(service, /<Description>marker &amp; more<\/Description>/);
  assert.match(service, /<UserId>CORP\\Ann &lt;&amp;&gt;<\/UserId>/);
  assert.match(service, /<LogonTrigger>/);
  assert.match(service, /<RestartOnFailure>/);
  assert.match(service, /--service/);
  const worker = controlTaskXml(definition, "worker", "a b --flag");
  assert.doesNotMatch(worker, /LogonTrigger|RestartOnFailure/);
  assert.match(worker, /<Arguments>a b --flag<\/Arguments>/);
  withEnv(t, { USERNAME: undefined, USERDOMAIN: undefined, USER: "unix" });
  assert.match(controlTaskXml(definition, "m"), /<UserId>unix<\/UserId>/);
  withEnv(t, { USERNAME: undefined, USER: undefined });
  assert.throws(() => controlTaskXml(definition, "m"), /interactive Windows user/);
});

test("recovery diagnostics drop control characters and secrets and cap the length", () => {
  assert.equal(recoveryDiagnostic(new Error("a\nb\u0000c")), "a b c");
  assert.equal(recoveryDiagnostic("see https://user:pw@host/x token=abc&x=1 PASSWORD=zz"),
    "see [redacted]@host/x token=[redacted]&x=1 PASSWORD=[redacted]");
  assert.equal(recoveryDiagnostic("x".repeat(500)).length, 240);
});

test("command helpers quote arguments, run commands and report failures without leaking secrets", { skip: process.platform === "win32" && "runs a POSIX shell stand-in for the failing command" }, (t) => {
  assert.equal(commandLine(["git", "a b", "it's", "ok-1/2"]),
    process.platform === "win32" ? `"git" "a b" "it's" "ok-1/2"` : `git 'a b' 'it'"'"'s' ok-1/2`);
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  Object.defineProperty(process, "platform", { value: "win32" });
  assert.equal(commandLine(["a", "b c"]), `"a" "b c"`);
  Object.defineProperty(process, "platform", platform);

  assert.equal(run(process.execPath, ["-e", "process.stdout.write('  out \\n')"]), "out");
  assert.throws(() => run(process.execPath, ["-e", "console.error('failed https://u:p@h/ token=s'); process.exit(3)"]),
    /Command failed \(3\): .*failed \[redacted\]@h\/ token=\[redacted\]/);
  assert.throws(() => run(process.execPath, ["-e", "process.exit(4)"]), (error: Error) => /Command failed \(4\): [^:]*$/.test(error.message));
  const missing = runStatus("agentkit-no-such-command-xyz", []);
  assert.equal(missing.status, -1);
  assert.equal(missing.diagnostic, "spawn error ENOENT");
  assert.ok(missing.error);
  assert.throws(() => run("agentkit-no-such-command-xyz", []), (error: Error) => error.cause === undefined ? false : /spawn error ENOENT/.test(error.message));
  const killed = runStatus(process.execPath, ["-e", "process.kill(process.pid, 'SIGKILL')"]);
  assert.equal(killed.status, -1);
});

test("Git helpers verify the checkout and read the origin", (t) => {
  const { home } = fixture(t);
  const repo = join(home, "checkout");
  mkdirSync(repo);
  const git = (...args: string[]) => {
    const result = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  git("init", "--quiet");
  assert.deepEqual(verifiedGitDirectoryArgs(repo), ["-C", realpathSync(repo)]);
  assert.equal(gitOrigin(repo), undefined);
  git("remote", "add", "origin", "https://example.test/a.git");
  assert.equal(gitOrigin(repo), "https://example.test/a.git");
  assert.equal(gitOrigin(home), undefined);
  withEnv(t, { GIT_COMMON_DIR: join(repo, ".git") });
  assert.throws(() => verifiedGitDirectoryArgs(repo), /No verified Git checkout/);
  delete process.env.GIT_COMMON_DIR;
  const plain = join(home, "plain");
  mkdirSync(plain);
  assert.throws(() => verifiedGitDirectoryArgs(plain), /No verified Git checkout/);
  // An empty origin value reads as no origin.
  git("config", "remote.origin.url", "");
  assert.equal(gitOrigin(repo), undefined);
  // Git answering for a different repository than the folder is refused.
  const other = join(home, "other");
  mkdirSync(other);
  assert.equal(spawnSync("git", ["-C", other, "init", "--quiet"], { encoding: "utf8" }).status, 0);
  withEnv(t, { GIT_DIR: join(other, ".git") });
  assert.throws(() => verifiedGitDirectoryArgs(repo), /Git resolved a different checkout/);
});

test("an unreadable Git origin is reported with its exit status and a redacted reason", { skip: process.platform === "win32" }, (t) => {
  const { home } = fixture(t);
  const repo = join(home, "checkout");
  mkdirSync(repo);
  assert.equal(spawnSync("git", ["-C", repo, "init", "--quiet"], { encoding: "utf8" }).status, 0);
  // A stand-in git: real answers for the checkout checks, a chosen failure for reading the configuration.
  const real = executable("git")!;
  const bin = join(home, "bin");
  mkdirSync(bin);
  const script = join(bin, "git");
  writeFileSync(script, `#!/bin/sh\nfor argument in "$@"; do\n  if [ "$argument" = config ]; then\n    [ -n "$FAKE_GIT_MESSAGE" ] && echo "$FAKE_GIT_MESSAGE" >&2\n    exit "$FAKE_GIT_STATUS"\n  fi\ndone\nexec "${real}" "$@"\n`);
  chmodSync(script, 0o755);
  withEnv(t, { PATH: `${bin}:${process.env.PATH}`, FAKE_GIT_STATUS: "128", FAKE_GIT_MESSAGE: "fatal: broken token=abc" });
  assert.throws(() => gitOrigin(repo), /Could not read Git origin .*\(exit 128\): fatal: broken token=\[redacted\]/);
  withEnv(t, { FAKE_GIT_STATUS: "2", FAKE_GIT_MESSAGE: undefined });
  assert.throws(() => gitOrigin(repo), (error: Error) => /\(exit 2\)$/.test(error.message));
  withEnv(t, { FAKE_GIT_STATUS: "1", FAKE_GIT_MESSAGE: "fatal: reason" });
  assert.throws(() => gitOrigin(repo), /\(exit 1\): fatal: reason/);
  withEnv(t, { FAKE_GIT_STATUS: "1", FAKE_GIT_MESSAGE: undefined });
  assert.equal(gitOrigin(repo), undefined);
});

test("tool selections, profile variables and temporary release folders are validated", (t) => {
  const { home, paths } = fixture(t);
  assert.equal(validToolSelection(["codex", "claude"]), true);
  assert.equal(validToolSelection([]), false);
  assert.equal(validToolSelection("codex"), false);
  assert.equal(validToolSelection(["codex", "codex"]), false);
  assert.equal(validToolSelection(["nope"]), false);
  assert.ok(sharedReaders.has("pi"));
  assert.deepEqual(profileEnvironment({ ...paths, tools: { vibe: "v", freehand: "f", pi: "p" } as unknown as InstallPaths["tools"] }),
    { VIBE_HOME: "v", FREEHAND_HOME: "f", PI_CODING_AGENT_DIR: "p" });
  // A release inside the temporary folder is refused, unless the whole home is the temporary one.
  const outside = join(realpathSync(tmpdir()), `agentkit-permanent-check-${process.pid}`);
  mkdirSync(outside, { recursive: true });
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  assert.throws(() => requirePermanentSource({ ...paths, home: "/nonexistent-home", repo: outside }), /temporary directory/);
  requirePermanentSource(paths);
  requirePermanentSource({ ...paths, home: "/nonexistent-home", repo: "/nonexistent-home/.agentkit" });
  if (process.platform === "win32") return;
  for (const root of ["/tmp", "/var/tmp"]) {
    if (!existsSync(root)) continue;
    const folder = mkdtempSync(join(root, "agentkit-permanent-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    assert.throws(() => requirePermanentSource({ ...paths, home: "/nonexistent-home", repo: folder }), /temporary directory/);
  }
  assert.ok(home);
});

test("on Windows only the system temporary folder counts as temporary", (t) => {
  const { paths } = fixture(t);
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  Object.defineProperty(process, "platform", { value: "win32", configurable: true });
  assert.throws(() => requirePermanentSource({ ...paths, home: "/nonexistent-home", repo: tmpdir() }), /temporary directory/);
  requirePermanentSource({ ...paths, home: "/nonexistent-home", repo: "/nonexistent-home/.agentkit" });
});

test("maintenance requests accept only a repair or remove for an absolute state folder", (t) => {
  const { paths } = fixture(t);
  const state = paths.state;
  assert.deepEqual(parseMaintenanceArgs(["repair", state], paths, "linux"), { action: "repair", paths: { ...paths, state }, task: undefined });
  assert.equal(parseMaintenanceArgs(["remove", state, taskId], paths, "win32").task, taskId);
  for (const [argv, platform] of [
    [["other", state], "linux"], [["repair"], "linux"], [["repair", "relative/state"], "linux"],
    [["repair", state, "extra"], "linux"], [["repair", state, taskId, "more"], "win32"],
    [["repair", state], "win32"], [["repair", state, "not-a-task"], "win32"],
  ] as const) {
    assert.throws(() => parseMaintenanceArgs(argv, paths, platform), /Invalid Agentkit Control maintenance request/);
  }
});

test("a Windows worker task is created, run and always cleaned up", (t) => {
  const { paths } = fixture(t);
  const calls: string[][] = [];
  const name = `Agentkit Control update ${taskId}`;
  let xml = "";
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (args[0] === "/Create") xml = readFileSync(args[4]!, "utf8");
    if (args[0] === "/Query") return `<Description>${name}</Description>`;
    return "";
  };
  dispatchControlWorker(paths, "update", ["C:\\Program Files\\node.exe", "a\\", "plain"], { platform: "win32", command, id: taskId });
  assert.deepEqual(calls.map((call) => call[1]), ["/Create", "/Run"]);
  assert.match(xml, /&quot;C:\\Program Files\\node\.exe&quot; a\\ plain 0123abcd/);
  assert.deepEqual(readdirSync(paths.state), []);

  // A trailing backslash inside a quoted argument is doubled so the quote still closes.
  calls.length = 0;
  dispatchControlWorker(paths, "update", ["x y\\"], { platform: "win32", command, id: taskId });
  assert.match(xml, /&quot;x y\\\\&quot;/);

  // A failure while creating the task leaves nothing to delete.
  calls.length = 0;
  const createFails = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (args[0] === "/Create") throw new Error("create failed");
    return "";
  };
  assert.throws(() => dispatchControlWorker(paths, "update", ["a"], { platform: "win32", command: createFails, id: taskId }), /create failed/);
  assert.deepEqual(calls.map((call) => call[1]), ["/Create"]);
  assert.deepEqual(readdirSync(paths.state), []);

  // A failure while starting it deletes the created task.
  calls.length = 0;
  const runFails = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (args[0] === "/Run") throw new Error("run failed");
    if (args[0] === "/Query") return `<Description>${name}</Description>`;
    return "";
  };
  assert.throws(() => dispatchControlWorker(paths, "update", ["a"], { platform: "win32", command: runFails, id: taskId }), /run failed/);
  assert.deepEqual(calls.map((call) => call[1]), ["/Create", "/Run", "/Query", "/Delete"]);

  for (const bad of [{ id: "nope", args: ["a"] }, { id: taskId, args: ['a"b'] }, { id: taskId, args: ["a\nb"] }]) {
    assert.throws(() => dispatchControlWorker(paths, "update", bad.args, { platform: "win32", command, id: bad.id }), /Invalid Control worker arguments/);
  }
});

test("only a task this installation described can be deleted", () => {
  const calls: string[][] = [];
  const name = `Agentkit Control maintenance ${taskId}`;
  const owned = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    return args[0] === "/Query" ? `<Description>${name}</Description>` : "";
  };
  deleteControlWorkerTask("maintenance", taskId, owned);
  assert.deepEqual(calls[1], ["schtasks", "/Delete", "/F", "/TN", name]);
  deleteMaintenanceTask(taskId, owned);
  assert.throws(() => deleteControlWorkerTask("update", "bad", owned), /Invalid update task ID/);
  assert.throws(() => deleteControlWorkerTask("update", taskId, () => "<Description>other</Description>"), /unowned update task/);
});

test("a Linux worker is started through systemd-run and other systems spawn a detached Node", async (t) => {
  const { paths } = fixture(t);
  const calls: string[][] = [];
  const command = (program: string, args: readonly string[]) => { calls.push([program, ...args]); return ""; };
  dispatchControlWorker(paths, "update", ["entry.mjs", "--x"], { platform: "linux", command, env: ["--setenv=A=1"] });
  assert.deepEqual(calls[0], ["systemd-run", "--user", "--collect", "--quiet", "--setenv=A=1", "--", process.execPath, "entry.mjs", "--x"]);
  dispatchControlMaintenance(paths, "repair", "linux", command);
  assert.equal(calls[1]![0], "systemd-run");
  assert.ok(calls[1]!.includes("--maintenance") && calls[1]!.includes(paths.state));
  assert.ok(calls[1]!.some((argument) => argument.startsWith("--setenv=XDG_CONFIG_HOME=")));

  // The default branch spawns Node itself; a start failure reaches the error callback.
  const marker = join(paths.state, "ran");
  dispatchControlWorker(paths, "update", ["-e", `require('fs').writeFileSync(${JSON.stringify(marker)}, '1')`], { platform: "darwin" });
  const deadline = Date.now() + 15_000;
  while (!existsSync(marker) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(existsSync(marker));
  const missing = { ...paths, state: join(paths.home, "missing-state") };
  const failed = await new Promise<boolean>((resolve) => {
    dispatchControlWorker(missing, "update", ["-e", ""], { platform: "darwin", onError: () => resolve(true) });
  });
  assert.ok(failed);
  // Without a callback a start failure is ignored.
  dispatchControlWorker(missing, "update", ["-e", ""], { platform: "darwin" });
  await new Promise((resolve) => setImmediate(resolve));
  const messages: unknown[] = [];
  const log = console.error;
  console.error = (message: unknown) => { messages.push(message); };
  t.after(() => { console.error = log; });
  const reported = new Promise<void>((resolve) => { console.error = (message: unknown) => { messages.push(message); resolve(); }; });
  dispatchControlMaintenance(missing, "remove", "darwin");
  await reported;
  console.error = log;
  assert.deepEqual(messages, ["Could not start Agentkit Control maintenance."]);
});

test("Linux maintenance repairs and removes only an owned service and restores a disabled startup", async (t) => {
  const { paths } = fixture(t);
  const startup = { value: "enabled" };
  const { calls, command } = linuxManager(startup);
  await assert.rejects(maintainControlService("repair", paths, "linux", command), /does not have an owned service/);
  await controlServiceAction("install", paths, "linux", command, noRuntime);

  const lock = acquireWriterLock(paths.state)!;
  await assert.rejects(maintainControlService("repair", paths, "linux", command), /Wait for the other Agentkit operation/);
  lock.release();

  await maintainControlService("repair", paths, "linux", command);
  assert.equal(startup.value, "enabled");

  startup.value = "disabled";
  calls.length = 0;
  await maintainControlService("repair", paths, "linux", command);
  assert.equal(startup.value, "disabled");
  assert.ok(calls.some((call) => call[2] === "disable" && call.length === 4));

  await maintainControlService("remove", paths, "linux", command);
  assert.equal(existsSync(controlServiceDefinition(paths, "linux").registration), false);
});

test("macOS maintenance re-enables a disabled agent before repairing it", async (t) => {
  const { paths } = fixture(t);
  const definition = controlServiceDefinition(paths, "darwin");
  const domain = `gui/${process.getuid?.() ?? 0}`;
  let loaded = false;
  let disabled = true;
  const calls: string[][] = [];
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (args[0] === "print") {
      if (!loaded) throw new Error("Could not find service");
      return `path = ${definition.registration}\nprogram = ${definition.program}\narguments = {\n  ${definition.program}\n  ${definition.launcher}\n  --service\n}\nstate = running`;
    }
    if (args[0] === "print-disabled") return disabled ? `\t"${definition.label}" => disabled` : "";
    if (args[0] === "bootstrap") loaded = true;
    if (args[0] === "bootout") loaded = false;
    if (args[0] === "enable") disabled = false;
    if (args[0] === "disable") disabled = true;
    return "";
  };
  await controlServiceAction("install", paths, "darwin", command, noRuntime);
  disabled = true;
  calls.length = 0;
  await maintainControlService("repair", paths, "darwin", command);
  const verbs = calls.map((call) => call[1]);
  assert.ok(verbs.indexOf("enable") >= 0 && verbs.indexOf("enable") < verbs.indexOf("bootstrap"));
  assert.equal(disabled, true);
});

test("the Control service command line accepts one known action", async (t) => {
  const { paths } = fixture(t);
  await assert.rejects(runControlServiceCli([], paths), /Expected one of/);
  await assert.rejects(runControlServiceCli(["unknown"], paths), /Expected one of/);
  await assert.rejects(runControlServiceCli(["status", "extra"], paths), /Expected one of/);
  assert.deepEqual(await runControlServiceCli(["status"], paths, "linux", () => ""), { installed: false, running: false });
});

test("the Control service entry runs actions and maintenance and reports errors", (t) => {
  const { home } = fixture(t);
  const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_STATE_HOME: join(home, "state"),
    XDG_DATA_HOME: join(home, "data"), XDG_CONFIG_HOME: join(home, "config") };
  const start = (...args: string[]) => spawnSync(process.execPath, [entry, ...args], { env, encoding: "utf8" });
  const status = start("status");
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual(JSON.parse(status.stdout), { installed: false, running: false });
  const unknown = start("bogus");
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Expected one of/);
  const invalid = start("--maintenance", "repair");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid Agentkit Control maintenance request/);
  if (process.platform === "win32") return; // Windows maintenance also needs a task ID.
  const state = join(home, "state", "agentkit");
  mkdirSync(state, { recursive: true });
  const unowned = start("--maintenance", "repair", state);
  assert.equal(unowned.status, 1);
  assert.match(unowned.stderr, /does not have an owned service/);
});

test("the entry runs a Windows maintenance task, removes the service and then deletes its own task", async (t) => {
  const { paths } = fixture(t);
  const definition = controlServiceDefinition(paths, "win32");
  const name = `Agentkit Control maintenance ${taskId}`;
  const calls: string[][] = [];
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (args[0] === "/Query" && args[1] === "/FO") return "";
    if (args.includes("/XML")) return `<Description>${name}</Description><Description>Agentkit Control managed service:${definition.id}</Description>`;
    if (args[0] === "/Query") return "Status: Running";
    return "";
  };
  await controlServiceAction("install", paths, "win32", command, noRuntime);
  calls.length = 0;
  assert.equal(await runControlServiceMain(["--maintenance", "remove", paths.state, taskId], paths, "win32", command), undefined);
  assert.deepEqual(calls.at(-1), ["schtasks", "/Delete", "/F", "/TN", name]);
  assert.equal(existsSync(definition.record), false);
  // The task is deleted even when the maintenance itself fails.
  calls.length = 0;
  await assert.rejects(runControlServiceMain(["--maintenance", "repair", paths.state, taskId], paths, "win32", command), /does not have an owned service/);
  assert.deepEqual(calls.at(-1), ["schtasks", "/Delete", "/F", "/TN", name]);
  assert.equal(await runControlServiceMain(["status"], paths, "win32", command), `${JSON.stringify({ installed: false, running: false })}\n`);
  assert.equal(await runControlServiceMain(["stop"], paths, "win32", command), undefined);
});

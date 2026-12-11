import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import type { InstallPaths } from "../../src/installer/paths.mjs";
import type { DreamSelection } from "../../src/installer/choices.mjs";
const compiled = new URL("../../.typescript-build/src/installer/", import.meta.url);
const { InstallerFiles, readJson } = await import(new URL("files.mjs", compiled).href) as
  typeof import("../../src/installer/files.mjs");
const { syncVaultSchedule } = await import(new URL("schedule.mjs", compiled).href) as
  typeof import("../../src/installer/schedule.mjs");
const { syncUpdateSchedule, updateScheduleEnabled } = await import(new URL("updates/schedule.mjs", compiled).href) as
  typeof import("../../src/installer/updates/schedule.mjs");
const { removeVaultHooks } = await import(new URL("vault-wiring.mjs", compiled).href) as
  typeof import("../../src/installer/vault-wiring.mjs");

function fixture(t: TestContext, dryRun = false) {
  const home = mkdtempSync(join(tmpdir(), "agentkit schedule & "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const claude = join(home, ".claude");
  const codex = join(home, ".codex");
  const config = join(home, "config");
  const data = join(home, "data", "agentkit");
  const state = join(home, "state", "agentkit");
  const repo = join(home, 'checkout $active %example');
  const tools = { claude, codex, crew: join(home, ".kiro", "crew"), cursor: join(home, ".cursor"), kilo: join(home, ".kilo"),
    "kiro-ide": join(home, ".kiro"), "kiro-cli": join(home, ".kiro"), opencode: join(config, "opencode"),
    freehand: join(home, "custom Freehand profile"), vibe: join(home, "custom Vibe profile"), pi: join(home, "custom Pi profile") };
  const paths: InstallPaths = { repo, home, config, state, data, tools };
  const files = new InstallerFiles(home, repo, state, data, dryRun);
  const calls: string[][] = [];
  const command = (executable: string, args: readonly string[]) => { calls.push([executable, ...args]); return ""; };
  const sync = (platform: NodeJS.Platform, dream: DreamSelection) => syncVaultSchedule(files, paths, dream, platform, command);
  const write = (path: string, value: unknown) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  };
  return { paths, calls, files, sync, write, command };
}

const dream = { runner: "command", command: "quux-agent --fast", time: "02:05" };
const disabled = { runner: "none" };
const label = "io.github.vladbutacu.agentkit.vault-dream";

test("launchd uses the installed Node program and leaves an unchanged schedule alone", (t) => {
  const { paths, calls, sync } = fixture(t);
  sync("darwin", dream);
  const path = join(paths.home, "Library", "LaunchAgents", `${label}.plist`);
  const plist = readFileSync(path, "utf8");
  assert.match(plist, /<key>Hour<\/key>\s*<integer>2<\/integer>/);
  assert.match(plist, /vault-dream\.mjs/);
  assert.ok(plist.includes("&amp;"));
  const record = readJson(join(paths.state, "dream-schedule.json"));
  assert.ok(Array.isArray(record.program));
  assert.equal(realpathSync(String(record.program[0])), realpathSync(process.execPath));
  assert.deepEqual(readJson(join(paths.state, "dream-runner.json")), { runner: "command", command: "quux-agent --fast" });
  assert.ok(calls.some(([program, command]) => program === "launchctl" && command === "bootstrap"));
  calls.length = 0;
  sync("darwin", dream);
  assert.equal(calls.length, 0);
  sync("darwin", { ...dream, time: "22:00" });
  assert.ok(calls.some(([program, command]) => program === "launchctl" && command === "bootout"));
  sync("darwin", disabled);
  assert.ok(!existsSync(path));
  assert.ok(!existsSync(join(paths.state, "dream-runner.json")));
});

test("the dream schedule keeps the PATH link to Node so a versioned install path can change", { skip: process.platform === "win32" }, (t) => {
  const { paths, sync } = fixture(t);
  const bin = join(paths.home, "bin");
  mkdirSync(bin);
  const link = join(bin, "node");
  symlinkSync(process.execPath, link);
  const prior = process.env.PATH;
  t.after(() => { process.env.PATH = prior; });
  process.env.PATH = [bin, prior].join(delimiter);
  sync("linux", dream);
  const { program } = readJson(join(paths.state, "dream-schedule.json"));
  assert.ok(Array.isArray(program));
  assert.equal(program[0], link);
});

test("systemd escapes executable and argument paths and enables the timer", (t) => {
  const { paths, calls, sync } = fixture(t);
  sync("linux", dream);
  const units = join(paths.config, "systemd", "user");
  const service = readFileSync(join(units, "agentkit-vault-dream.service"), "utf8");
  const timer = readFileSync(join(units, "agentkit-vault-dream.timer"), "utf8");
  assert.ok(service.includes("checkout $$active %%example"));
  assert.match(service, /vault-dream\.mjs/);
  assert.match(timer, /Description=Nightly agentkit vault dream/);
  assert.match(timer, /OnCalendar=\*-\*-\* 02:05:00/);
  assert.ok(calls.some((args) => args.join(" ") === "systemctl --user enable --now agentkit-vault-dream.timer"));
  sync("linux", disabled);
  assert.ok(!existsSync(join(units, "agentkit-vault-dream.service")));
});

test("Task Scheduler quotes paths with spaces and keeps its existing registration name", (t) => {
  const { paths, calls, sync } = fixture(t);
  sync("win32", { ...dream, command: '"C:\\Program Files\\Quux\\quux.exe" --fast' });
  const create = calls.find((args) => args.includes("/Create"));
  assert.ok(create);
  const invocation = create[create.indexOf("/TR") + 1];
  assert.equal(create[create.indexOf("/ST") + 1], "02:05");
  assert.equal(create[create.indexOf("/TN") + 1], "agentkit vault dream");
  assert.ok(invocation?.includes(`"${join(paths.repo, "features", "obsidian", "scripts", "vault-dream.mjs")}"`));
  sync("win32", disabled);
  assert.ok(calls.some((args) => args.includes("/Delete")));
});

test("a rejected vault schedule removal preserves its record for retry", (t) => {
  const { paths, files, sync } = fixture(t);
  sync("win32", { ...dream, command: '"C:\\Program Files\\Quux\\quux.exe" --fast' });
  const record = join(paths.state, "dream-schedule.json");
  const command = (program: string, args: readonly string[]) => {
    if (program === "schtasks" && args[0] === "/Delete") throw new Error("scheduler rejected removal");
    if (program === "schtasks" && args[0] === "/Query") return '"\\agentkit vault dream","ready"';
    return "";
  };

  assert.throws(() => syncVaultSchedule(files, paths, disabled, "win32", command), /scheduler rejected removal/);
  assert.ok(existsSync(record));
});

test("a schedule record publication failure rolls back newly registered jobs", (t) => {
  const { paths, files, calls, command } = fixture(t);
  const writeStateJson = files.writeStateJson.bind(files);
  files.writeStateJson = (name, value) => {
    if (name === "dream-schedule.json" || name === "update-schedule.json") throw new Error(`failed to publish ${name}`);
    writeStateJson(name, value);
  };

  assert.throws(() => syncVaultSchedule(files, paths, dream, "linux", command), /failed to publish dream-schedule\.json/);
  assert.ok(calls.some(([program, ...args]) => program === "systemctl" && args.includes("disable")));
  assert.ok(!existsSync(join(paths.config, "systemd", "user", "agentkit-vault-dream.timer")));

  calls.length = 0;
  assert.throws(() => syncUpdateSchedule(files, paths, true, "win32", command), /failed to publish update-schedule\.json/);
  assert.ok(calls.some(([program, ...args]) => program === "schtasks" && args.includes("/Delete")));
  assert.ok(!existsSync(join(paths.state, "update-environment.cjs")));
});

test("a checkout cannot replace or disable another checkout's vault schedule", (t) => {
  const { paths, sync, calls } = fixture(t);
  sync("linux", dream);
  calls.length = 0;
  const otherRepo = `${paths.repo}-other`;
  const otherPaths = { ...paths, repo: otherRepo };
  const files = new InstallerFiles(paths.home, otherRepo, paths.state, paths.data);
  assert.throws(() => syncVaultSchedule(files, otherPaths, disabled, "linux", (program, args) => {
    calls.push([program, ...args]);
    return "";
  }), /another Agentkit installation/);
  assert.deepEqual(calls, []);
  assert.ok(existsSync(join(paths.state, "dream-schedule.json")));
});

test("Task Scheduler rejects launchers that cannot accept a multiline dream prompt", (t) => {
  const { calls, paths, sync } = fixture(t);
  assert.throws(() => sync("win32", { ...dream, command: '"C:\\Program Files\\Quux\\quux.cmd" --fast' }),
    /Windows.*multiline/);
  assert.deepEqual(calls, []);
  assert.ok(!existsSync(join(paths.state, "dream-runner.json")));
});

test("dry run does not register a schedule or write state", (t) => {
  const { paths, calls, sync } = fixture(t, true);
  sync("darwin", dream);
  assert.equal(calls.length, 0);
  assert.ok(!existsSync(join(paths.state, "dream-runner.json")));
});

test("launchd installs an independent daily update job and preserves the vault job when disabled", (t) => {
  const { paths, files, calls, sync, command } = fixture(t);
  sync("darwin", dream);
  calls.length = 0;
  assert.equal(updateScheduleEnabled(paths), false);
  syncUpdateSchedule(files, paths, false, "darwin", command);
  assert.equal(calls.length, 0);
  syncUpdateSchedule(files, paths, true, "darwin", command);
  const registered = calls.find(([program, verb]) => program === "launchctl" && verb === "bootstrap")?.at(-1);
  assert.ok(registered);
  const plist = readFileSync(registered, "utf8");
  assert.match(plist, /agentkit\.update\./);
  assert.match(plist, /install\.mjs<\/string><string>--run-auto-update<\/string>/);
  assert.match(plist, /<key>CODEX_HOME<\/key><string>[^<]*&amp;[^<]*\.codex<\/string>/);
  assert.match(plist, /<key>XDG_STATE_HOME<\/key><string>[^<]*&amp;[^<]*state<\/string>/);
  assert.equal(updateScheduleEnabled(paths), true);
  calls.length = 0;
  syncUpdateSchedule(files, paths, true, "darwin", command);
  assert.equal(calls.length, 0);
  syncUpdateSchedule(files, paths, false, "darwin", command);
  assert.equal(updateScheduleEnabled(paths), false);
  assert.ok(!existsSync(registered));
  assert.ok(existsSync(join(paths.home, "Library", "LaunchAgents", `${label}.plist`)));
  assert.ok(calls.every((args) => !args.join(" ").includes(label)));
});

test("systemd update jobs carry their own daily timer description", (t) => {
  const { paths, files, command } = fixture(t);
  syncUpdateSchedule(files, paths, true, "linux", command);
  const timer = readFileSync(join(paths.config, "systemd", "user", "agentkit-update-" +
    createHash("sha256").update(paths.state).digest("hex").slice(0, 16) + ".timer"), "utf8");
  assert.match(timer, /Description=Daily Agentkit release update/);
});

test("archive schedules recover from outside the release directory", (t) => {
  const { paths, files, command } = fixture(t);
  mkdirSync(paths.repo);
  writeFileSync(join(paths.repo, ".agentkit-package"), "agentkit\n");
  syncUpdateSchedule(files, paths, true, "darwin", command);
  const launcher = join(paths.state, "update-launcher.cjs");
  const { program } = readJson(join(paths.state, "update-schedule.json"));
  assert.ok(Array.isArray(program) && program.includes(launcher));

  const repo = realpathSync(paths.repo);
  rmSync(paths.repo, { recursive: true });
  const backup = paths.repo + ".agentkit-previous";
  const entry = join(backup, "hooks", "runtime", "install.mjs");
  mkdirSync(dirname(entry), { recursive: true });
  const installer = "console.log(JSON.stringify(process.argv.slice(2)));";
  writeFileSync(entry, installer);
  const unrelated = spawnSync(process.execPath, [launcher], { encoding: "utf8" });
  assert.notEqual(unrelated.status, 0);
  assert.match(unrelated.stderr, /Cannot verify the Agentkit archive recovery installer/);
  assert.equal(unrelated.stdout, "");
  const journal = join(paths.state, `archive-update-${createHash("sha256").update(repo).digest("hex")}.json`);
  writeFileSync(journal, JSON.stringify({ installer: "0".repeat(64) }));
  const modified = spawnSync(process.execPath, [launcher], { encoding: "utf8" });
  assert.notEqual(modified.status, 0);
  assert.match(modified.stderr, /Cannot verify the Agentkit archive recovery installer/);
  assert.equal(modified.stdout, "");
  writeFileSync(journal, JSON.stringify({ installer: createHash("sha256").update(installer).digest("hex") }));
  const recovered = spawnSync(process.execPath, [launcher], { encoding: "utf8" });
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.deepEqual(JSON.parse(recovered.stdout), ["--run-auto-update", "--recover-archive", repo]);
  renameSync(backup, paths.repo);
  syncUpdateSchedule(files, paths, false, "darwin", command);
  assert.ok(!existsSync(launcher));
});

test("an unchanged archive schedule repairs its missing or stale recovery launcher", (t) => {
  const { paths, files, command } = fixture(t);
  mkdirSync(paths.repo);
  writeFileSync(join(paths.repo, ".agentkit-package"), "agentkit\n");
  syncUpdateSchedule(files, paths, true, "darwin", command);
  const launcher = join(paths.state, "update-launcher.cjs");
  const expected = readFileSync(launcher, "utf8");
  rmSync(launcher);
  syncUpdateSchedule(files, paths, true, "darwin", command);
  assert.equal(readFileSync(launcher, "utf8"), expected);
  writeFileSync(launcher, "outdated recovery code\n");
  syncUpdateSchedule(files, paths, true, "darwin", command);
  assert.equal(readFileSync(launcher, "utf8"), expected);
});

test("systemd removes only its failed update registration and allows retry", (t) => {
  const { paths, files, calls, sync, command } = fixture(t);
  sync("linux", dream);
  const fail = (program: string, args: readonly string[]) => {
    command(program, args);
    if (args.includes("enable")) throw new Error("scheduler unavailable");
    return "";
  };
  assert.throws(() => syncUpdateSchedule(files, paths, true, "linux", fail), /scheduler unavailable/);
  assert.equal(updateScheduleEnabled(paths), false);
  syncUpdateSchedule(files, paths, true, "linux", command);
  const timer = calls.findLast((args) => args.includes("enable"))?.at(-1);
  assert.match(timer ?? "", /^agentkit-update-.*\.timer$/);
  const service = readFileSync(join(paths.config, "systemd", "user", timer!.replace(/\.timer$/, ".service")), "utf8");
  assert.match(service, /checkout \$\$active %%example.*--run-auto-update/);
  assert.match(service, /Environment="CLAUDE_CONFIG_DIR=[^"]*\.claude"/);
  assert.ok(service.includes(`Environment=${JSON.stringify(`VIBE_HOME=${paths.tools.vibe}`)}`));
  assert.ok(service.includes(`Environment=${JSON.stringify(`FREEHAND_HOME=${paths.tools.freehand}`)}`));
  assert.equal(updateScheduleEnabled(paths), true);
  const another = { ...paths, repo: join(paths.home, "another checkout") };
  const anotherFiles = new InstallerFiles(another.home, another.repo, another.state, another.data);
  assert.throws(() => syncUpdateSchedule(anotherFiles, another, true, "linux", command), /another Agentkit installation/);
  assert.equal(updateScheduleEnabled(another), false);
  const registrations = calls.length;
  syncUpdateSchedule(anotherFiles, another, false, "linux", command);
  assert.equal(calls.length, registrations);
  assert.equal(updateScheduleEnabled(paths), true);
  syncUpdateSchedule(files, paths, false, "linux", command);
  assert.ok(existsSync(join(paths.config, "systemd", "user", "agentkit-vault-dream.timer")));
});

test("scheduler cleanup preserves registration and cleanup failures and continues file cleanup", (t) => {
  const { paths, files } = fixture(t);
  const registerFailure = (program: string, args: readonly string[]) => {
    if (args.includes("enable")) throw new Error("registration denied");
    if (args.includes("disable")) throw new Error("cleanup denied");
    if (args.includes("list-units") || args.includes("list-unit-files")) throw new Error("scheduler state unavailable");
    return "";
  };
  assert.throws(() => syncUpdateSchedule(files, paths, true, "linux", registerFailure), (error: unknown) => {
    assert.ok(error instanceof AggregateError);
    assert.match(error.message, /registration denied/);
    assert.match(error.message, /cleanup denied/);
    assert.equal(error.errors.length, 2);
    return true;
  });
  const units = join(paths.config, "systemd", "user");
  assert.equal(existsSync(join(units, "agentkit-update-" + createHash("sha256").update(paths.state).digest("hex").slice(0, 16) + ".timer")), false);
  assert.equal(existsSync(join(paths.state, "update-schedule.json")), false);
});

test("Task Scheduler preserves Agentkit's host paths and never replaces an existing task", (t) => {
  const { paths, files, calls, command } = fixture(t);
  const fail = (program: string, args: readonly string[]) => {
    command(program, args);
    if (args.includes("/Create")) throw new Error("task already exists");
    return "";
  };
  assert.throws(() => syncUpdateSchedule(files, paths, true, "win32", fail), /task already exists/);
  assert.ok(!calls.some((args) => args.includes("/Delete")));
  assert.equal(updateScheduleEnabled(paths), false);
  syncUpdateSchedule(files, paths, true, "win32", command);
  const create = calls.findLast((args) => args.includes("/Create"));
  assert.ok(create);
  assert.ok(!create.includes("/F"));
  assert.match(create[create.indexOf("/TN") + 1] ?? "", /^agentkit update /);
  const invocation = create[create.indexOf("/TR") + 1];
  assert.match(invocation ?? "", /--run-auto-update/);
  assert.ok(invocation?.includes(`"${join(paths.repo, "hooks", "runtime", "install.mjs")}"`));
  assert.ok(readFileSync(join(paths.state, "update-environment.cjs"), "utf8").includes(JSON.stringify(paths.tools.codex)));
  syncUpdateSchedule(files, paths, false, "win32", command);
  assert.ok(!existsSync(join(paths.state, "update-environment.cjs")));
});

test("a failed native task deletion disables updates and retains ownership until retry", (t) => {
  const { paths, files, calls, command } = fixture(t);
  syncUpdateSchedule(files, paths, true, "win32", command);
  const task = calls.at(-1)?.at(-3);
  assert.match(task ?? "", /^agentkit update /);
  const recordPath = join(paths.state, "update-schedule.json");
  const preload = join(paths.state, "update-environment.cjs");
  const denyDeletion = (program: string, args: readonly string[]) => {
    command(program, args);
    if (args.includes("/Delete")) throw new Error("Access denied");
    return `"\\${task}","N/A","Ready"`;
  };
  assert.throws(() => syncUpdateSchedule(files, paths, false, "win32", denyDeletion), /Access denied/);
  assert.equal(updateScheduleEnabled(paths), false);
  assert.equal(readJson(recordPath).repo, resolve(paths.repo));
  assert.ok(existsSync(preload));

  const taskAlreadyRemoved = (program: string, args: readonly string[]) => {
    command(program, args);
    if (args.includes("/Delete")) throw new Error("Task not found");
    return '"\\Another task","N/A","Ready"';
  };
  syncUpdateSchedule(files, paths, false, "win32", taskAlreadyRemoved);
  assert.ok(!existsSync(recordPath));
  assert.ok(!existsSync(preload));
});

test("the update job resolves a relative Kiro agent configuration path at install time", (t) => {
  const { paths, files, command } = fixture(t);
  const prior = process.env.KIRO_AGENT_CONFIG_DIR;
  t.after(() => {
    if (prior === undefined) delete process.env.KIRO_AGENT_CONFIG_DIR;
    else process.env.KIRO_AGENT_CONFIG_DIR = prior;
  });
  process.env.KIRO_AGENT_CONFIG_DIR = "config/kiro agent profiles";
  syncUpdateSchedule(files, paths, true, "win32", command);
  const preload = readFileSync(join(paths.state, "update-environment.cjs"), "utf8");
  assert.ok(preload.includes(`"KIRO_AGENT_CONFIG_DIR":${JSON.stringify(resolve("config/kiro agent profiles"))}`));
});

test("legacy hook cleanup preserves foreign commands, even in the same hook group", (t) => {
  const { files, paths, write } = fixture(t);
  const before = { command: `py "${join(paths.repo, "features", "obsidian", "scripts", "vault_hook.py")}" start` };
  const older = { command: `py "${join(paths.repo, "plugins", "obsidian", "scripts", "vault_hook.py")}" start` };
  const foreign = { command: `py "${join(paths.home, "bin", "vault_hook.py")}" start` };
  const claude = join(paths.tools.claude, "settings.json");
  const codex = join(paths.tools.codex, "hooks.json");
  const cursor = join(paths.tools.cursor, "hooks.json");
  const shim = join(paths.data, "hooks", "vault-start.sh");
  const unrelated = join(paths.data, "hooks", "vault-user-script.sh");
  const crew = join(paths.tools.crew, "config.json");
  const kiroSpec = join(paths.tools["kiro-cli"], "agents", "agentkit.json");
  write(claude, { other: true, hooks: { SessionStart: [{ hooks: [before, foreign] }] } });
  write(codex, { hooks: { SessionStart: [{ hooks: [older] }] } });
  write(cursor, { version: 1, hooks: { sessionStart: [before], stop: [foreign] } });
  write(shim, {});
  write(unrelated, {});
  write(crew, { agent: { kiro_hooks: { agentSpawn: [{ command: shim }] } } });
  write(kiroSpec, { name: "agentkit", hooks: {} });
  removeVaultHooks(files, paths);
  assert.deepEqual(readJson(claude), { other: true, hooks: { SessionStart: [{ hooks: [foreign] }] } });
  assert.ok(!existsSync(codex));
  assert.deepEqual(readJson(cursor), { version: 1, hooks: { stop: [foreign] } });
  assert.deepEqual(readJson(crew), { agent: {} });
  assert.deepEqual(readJson(kiroSpec), { name: "agentkit", hooks: {} });
  assert.ok(!existsSync(shim));
  assert.ok(existsSync(unrelated));
});

test("legacy hook cleanup deletes only files owned by removed children", (t) => {
  const { files, paths, write } = fixture(t);
  const legacy = join(paths.data, "hooks");
  const removedFile = join(legacy, "vault-removed.sh");
  const metadataFile = join(legacy, "vault-metadata.sh");
  const sharedFile = join(legacy, "vault-shared.sh");
  const claude = join(paths.tools.claude, "settings.json");
  const codex = join(paths.tools.codex, "hooks.json");
  const own = (path: string) => ({ command: `py "${join(paths.repo, "features", "obsidian", "scripts", "vault_hook.py")}" start --shim "${path}"` });
  const foreign = { command: "echo user hook" };
  write(claude, { hooks: { SessionStart: [{ name: "preserve group", command: `run "${metadataFile}"`, hooks: [own(removedFile), foreign, own(sharedFile)] }] } });
  write(codex, { hooks: { SessionStart: [{ command: `run "${sharedFile}"`, hooks: [foreign] }] } });
  write(removedFile, {});
  write(metadataFile, {});
  write(sharedFile, {});

  removeVaultHooks(files, paths);

  assert.deepEqual(readJson(claude).hooks, { SessionStart: [{ name: "preserve group", command: `run "${metadataFile}"`, hooks: [foreign] }] });
  assert.ok(!existsSync(removedFile));
  assert.ok(existsSync(metadataFile));
  assert.ok(existsSync(sharedFile));
});

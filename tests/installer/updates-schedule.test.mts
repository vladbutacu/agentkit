import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { InstallerFiles, readJson } from "../../src/installer/files.mts";
import type { InstallPaths } from "../../src/installer/paths.mts";
import { syncUpdateSchedule, updateScheduleChoice, updateScheduleEnabled } from "../../src/installer/updates/schedule.mts";

function fixture(t: TestContext, dryRun = false) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), "agentkit updates schedule "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = join(home, "config");
  const data = join(home, "data", "agentkit");
  const state = join(home, "state", "agentkit");
  const repo = join(home, "checkout");
  const tools = { claude: join(home, ".claude"), codex: join(home, ".codex"), crew: join(home, ".kiro", "crew"),
    cursor: join(home, ".cursor"), kilo: join(home, ".kilo"), "kiro-ide": join(home, ".kiro"), "kiro-cli": join(home, ".kiro"),
    opencode: join(config, "opencode"), freehand: join(home, "freehand"), vibe: join(home, "vibe"), pi: join(home, "pi") };
  const paths: InstallPaths = { repo, home, config, state, data, tools };
  const files = new InstallerFiles(home, repo, state, data, dryRun);
  const calls: string[][] = [];
  let failing: ((program: string, args: readonly string[]) => boolean) | undefined;
  const command = (program: string, args: readonly string[]) => {
    calls.push([program, ...args]);
    if (failing?.(program, args)) throw new Error(`${program} ${args.join(" ")} refused`);
    return "";
  };
  return { home, paths, files, calls, command, repo, state, fail: (when?: typeof failing) => { failing = when; },
    record: () => join(state, "update-schedule.json"), launcher: join(state, "update-launcher.cjs"),
    preload: join(state, "update-environment.cjs") };
}

function unitFile(kit: ReturnType<typeof fixture>, suffix: string): string {
  const id = createHash("sha256").update(kit.state).digest("hex").slice(0, 16);
  return join(kit.paths.config, "systemd", "user", `agentkit-update-${id}.${suffix}`);
}

function archiveRepo(kit: ReturnType<typeof fixture>): void {
  mkdirSync(kit.repo, { recursive: true });
  writeFileSync(join(kit.repo, ".agentkit-package"), "agentkit\n");
}

function withEnvironment(t: TestContext, name: string, value: string | undefined): void {
  const previous = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

test("the stored choice only counts for the installation that wrote it", (t) => {
  const kit = fixture(t);
  assert.equal(updateScheduleChoice(kit.paths), undefined);
  assert.equal(updateScheduleEnabled(kit.paths), false);
  mkdirSync(kit.state, { recursive: true });
  writeFileSync(kit.record(), JSON.stringify({ repo: realpathSync(tmpdir()), enabled: true }));
  assert.equal(updateScheduleChoice(kit.paths), undefined);
  writeFileSync(kit.record(), JSON.stringify({ repo: kit.repo, enabled: "yes" }));
  assert.equal(updateScheduleChoice(kit.paths), undefined);
  writeFileSync(kit.record(), JSON.stringify({ repo: kit.repo, enabled: false }));
  assert.equal(updateScheduleChoice(kit.paths), false);
});

test("systemd registers, leaves an unchanged schedule alone and removes its files when disabled", (t) => {
  const kit = fixture(t);
  withEnvironment(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  assert.ok(existsSync(unitFile(kit, "service")));
  assert.ok(existsSync(unitFile(kit, "timer")));
  assert.equal(updateScheduleEnabled(kit.paths), true);
  assert.ok(kit.calls.some((call) => call.join(" ").includes("enable --now")));
  const record = readJson(kit.record());
  assert.equal(record.platform, "linux");
  assert.equal(record.time, "04:00");

  kit.calls.length = 0;
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  assert.equal(kit.calls.length, 0);

  syncUpdateSchedule(kit.files, kit.paths, false, "linux", kit.command);
  assert.equal(existsSync(unitFile(kit, "service")), false);
  assert.equal(existsSync(unitFile(kit, "timer")), false);
  assert.equal(existsSync(kit.record()), false);
  assert.ok(kit.calls.some((call) => call.join(" ").includes("disable --now")));
});

test("a changed environment replaces the registration with the saved old config home", (t) => {
  const kit = fixture(t);
  withEnvironment(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  kit.calls.length = 0;
  withEnvironment(t, "KIRO_AGENT_CONFIG_DIR", join(kit.home, "agents"));
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  assert.ok(kit.calls.some((call) => call.join(" ").includes("disable --now")));
  assert.ok(kit.calls.some((call) => call.join(" ").includes("enable --now")));
  const record = readJson(kit.record());
  assert.equal((record.environment as Record<string, string>).KIRO_AGENT_CONFIG_DIR, join(kit.home, "agents"));
});

test("a Kiro CLI profile and a record without an environment are carried through", (t) => {
  const kit = fixture(t);
  withEnvironment(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  const paths = { ...kit.paths, kiroCliProfile: join(kit.home, "kiro profile") };
  syncUpdateSchedule(kit.files, paths, true, "linux", kit.command);
  assert.equal((readJson(kit.record()).environment as Record<string, string>).KIRO_HOME, paths.kiroCliProfile);
  // A record from an older release has a platform but no environment block.
  const old = readJson(kit.record());
  delete old.environment;
  writeFileSync(kit.record(), JSON.stringify(old));
  kit.calls.length = 0;
  syncUpdateSchedule(kit.files, paths, true, "linux", kit.command);
  assert.ok(kit.calls.some((call) => call.join(" ").includes("disable --now")));
});

test("a record without a platform is replaced without unregistering anything", (t) => {
  const kit = fixture(t);
  mkdirSync(kit.state, { recursive: true });
  writeFileSync(kit.record(), JSON.stringify({ repo: kit.repo, enabled: false }));
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  assert.equal(kit.calls.some((call) => call.includes("disable")), false);
  assert.equal(updateScheduleEnabled(kit.paths), true);
});

test("disabling when nothing is scheduled for this installation does nothing", (t) => {
  const kit = fixture(t);
  syncUpdateSchedule(kit.files, kit.paths, false, "linux", kit.command);
  assert.equal(kit.calls.length, 0);
  mkdirSync(kit.state, { recursive: true });
  writeFileSync(kit.record(), JSON.stringify({ repo: "/somewhere/else", enabled: true, platform: "linux" }));
  syncUpdateSchedule(kit.files, kit.paths, false, "linux", kit.command);
  assert.equal(kit.calls.length, 0);
  assert.ok(existsSync(kit.record()));
});

test("another installation's schedule cannot be taken over", (t) => {
  const kit = fixture(t);
  mkdirSync(kit.state, { recursive: true });
  writeFileSync(kit.record(), JSON.stringify({ repo: "/somewhere/else", enabled: true, platform: "linux" }));
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command),
    /already configured for another Agentkit installation/);
  assert.equal(kit.calls.length, 0);
});

test("dry runs describe the change without registering", (t) => {
  const kit = fixture(t, true);
  const lines: string[] = [];
  t.mock.method(console, "log", (text: string) => { lines.push(text); });
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  syncUpdateSchedule(kit.files, { ...kit.paths }, false, "linux", kit.command);
  // A disabled dry run needs an existing record for this installation to reach the message.
  mkdirSync(kit.state, { recursive: true });
  writeFileSync(kit.record(), JSON.stringify({ repo: kit.repo, enabled: true, platform: "linux" }));
  syncUpdateSchedule(kit.files, kit.paths, false, "linux", kit.command);
  assert.deepEqual(lines, ["Schedule daily Agentkit updates at 04:00.", "Disable scheduled Agentkit updates."]);
  assert.equal(kit.calls.length, 0);
});

test("an existing scheduler file that Agentkit did not write is never replaced", (t) => {
  const kit = fixture(t);
  mkdirSync(join(kit.paths.config, "systemd", "user"), { recursive: true });
  writeFileSync(unitFile(kit, "timer"), "foreign");
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command), /Refusing to replace an existing scheduler file/);
  assert.equal(readFileSync(unitFile(kit, "timer"), "utf8"), "foreign");
  assert.equal(kit.calls.length, 0);
});

test("launchd registration failure removes the plist and reports the failure", (t) => {
  const kit = fixture(t);
  kit.fail((program, args) => program === "launchctl" && args[0] === "bootstrap");
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command), /bootstrap.* refused/);
  assert.equal(existsSync(kit.record()), false);
  assert.ok(kit.calls.some((call) => call[0] === "launchctl" && call[1] === "bootout"));
  assert.deepEqual(readdirSync(join(kit.paths.home, "Library", "LaunchAgents")), []);
});

test("systemd registration failure removes its units and reloads the manager", (t) => {
  const kit = fixture(t);
  kit.fail((program, args) => program === "systemctl" && args[1] === "enable");
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command), /enable.* refused/);
  assert.equal(existsSync(unitFile(kit, "service")), false);
  assert.equal(existsSync(unitFile(kit, "timer")), false);
  assert.equal(existsSync(kit.record()), false);
  assert.equal(kit.calls.filter((call) => call.join(" ") === "systemctl --user daemon-reload").length >= 2, true);
});

test("a failed cleanup after a failed registration is reported together with the first failure", (t) => {
  const kit = fixture(t);
  kit.fail((program, args) => program === "systemctl" && (args[1] !== "daemon-reload"));
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command),
    (error: unknown) => error instanceof AggregateError && /registration failed.*Cleanup also failed/s.test(error.message));
});

test("Task Scheduler uses a preload file for the environment and cleans up when creation fails", (t) => {
  const kit = fixture(t);
  syncUpdateSchedule(kit.files, kit.paths, true, "win32", kit.command);
  assert.match(readFileSync(kit.preload, "utf8"), /^Object\.assign\(process\.env, \{/);
  const create = kit.calls.find((call) => call[0] === "schtasks" && call[1] === "/Create");
  assert.ok(create);
  assert.equal(create.includes("/F"), false);
  assert.match(create.at(-1)!, /--require .*update-environment\.cjs/);
  syncUpdateSchedule(kit.files, kit.paths, false, "win32", kit.command);
  assert.equal(existsSync(kit.preload), false);
  assert.ok(kit.calls.some((call) => call[0] === "schtasks" && call[1] === "/Delete"));

  kit.fail((program, args) => program === "schtasks" && args[0] === "/Create");
  kit.calls.length = 0;
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "win32", kit.command), /Create.* refused/);
  assert.equal(existsSync(kit.preload), false);
  assert.equal(kit.calls.some((call) => call[1] === "/Delete"), false);
});

test("archive installs run a recovery launcher that is removed with the schedule", (t) => {
  const kit = fixture(t);
  archiveRepo(kit);
  syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
  assert.ok(existsSync(kit.launcher));
  assert.deepEqual((readJson(kit.record()).program as string[]).slice(1), [kit.launcher]);
  syncUpdateSchedule(kit.files, kit.paths, false, "linux", kit.command);
  assert.equal(existsSync(kit.launcher), false);

  // A failed registration also removes the launcher it wrote.
  kit.fail((program, args) => program === "systemctl" && args[1] === "enable");
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command), /enable.* refused/);
  assert.equal(existsSync(kit.launcher), false);
});

test("a symlinked archive recovery launcher is never rewritten", { skip: process.platform === "win32" }, (t) => {
  const kit = fixture(t);
  archiveRepo(kit);
  syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command);
  const target = join(kit.home, "elsewhere.cjs");
  writeFileSync(target, "foreign");
  rmSync(kit.launcher);
  symlinkSync(target, kit.launcher);
  assert.throws(() => syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command), /Refusing to rewrite symlinked archive recovery launcher/);
  assert.equal(readFileSync(target, "utf8"), "foreign");
});

test("an archive whose update state sits inside it is rejected", (t) => {
  const kit = fixture(t);
  archiveRepo(kit);
  const inside = { ...kit.paths, state: join(kit.repo, "state") };
  const files = new InstallerFiles(kit.home, kit.repo, inside.state, kit.paths.data);
  assert.throws(() => syncUpdateSchedule(files, inside, true, "linux", kit.command), /state must be outside the installation/);
  const beside = { ...kit.paths, state: join(kit.repo + ".agentkit-previous", "state") };
  assert.throws(() => syncUpdateSchedule(files, beside, true, "linux", kit.command), /state must be outside the installation/);
});

test("switching from an archive to a Git checkout drops the stale launcher and Windows preload", (t) => {
  const kit = fixture(t);
  archiveRepo(kit);
  syncUpdateSchedule(kit.files, kit.paths, true, "win32", kit.command);
  assert.ok(existsSync(kit.launcher));
  assert.ok(existsSync(kit.preload));
  mkdirSync(join(kit.repo, ".git"), { recursive: true });
  syncUpdateSchedule(kit.files, kit.paths, true, "win32", kit.command);
  assert.equal(existsSync(kit.launcher), false);
  assert.ok(existsSync(kit.preload));
  assert.equal((readJson(kit.record()).program as string[]).includes(kit.launcher), false);
});

test("a saved record with an unusable environment block still unregisters through the current paths", (t) => {
  const kit = fixture(t);
  withEnvironment(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  for (const environment of ["text", {}, { XDG_CONFIG_HOME: 5 }]) {
    syncUpdateSchedule(kit.files, kit.paths, true, "linux", kit.command);
    writeFileSync(kit.record(), JSON.stringify({ ...readJson(kit.record()), environment }));
    kit.calls.length = 0;
    syncUpdateSchedule(kit.files, kit.paths, false, "linux", kit.command);
    assert.ok(kit.calls.some((call) => call.join(" ").includes("disable --now")));
    assert.equal(existsSync(unitFile(kit, "timer")), false);
  }
});

test("an unchanged archive schedule leaves an intact launcher untouched and repairs a missing or stale one", (t) => {
  const kit = fixture(t);
  archiveRepo(kit);
  syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command);
  const expected = readFileSync(kit.launcher, "utf8");
  writeFileSync(kit.launcher, expected);
  syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command);
  assert.equal(readFileSync(kit.launcher, "utf8"), expected);
  rmSync(kit.launcher);
  syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command);
  assert.equal(readFileSync(kit.launcher, "utf8"), expected);
  writeFileSync(kit.launcher, "stale");
  syncUpdateSchedule(kit.files, kit.paths, true, "darwin", kit.command);
  assert.equal(readFileSync(kit.launcher, "utf8"), expected);
});

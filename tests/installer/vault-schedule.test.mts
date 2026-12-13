import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { InstallerFiles, readJson } from "../../src/installer/files.mts";
import type { InstallPaths } from "../../src/installer/paths.mts";
import {
  absentScheduledJob, assertVaultScheduleOwnership, availableRunners, guiSession, register, removeScheduleFiles, scheduleFiles,
  searchPath, syncVaultSchedule, throwRegistrationFailure, unregister, type Job,
} from "../../src/installer/schedule.mts";

const job: Job = {
  label: "test.label", unit: "test-unit", task: "test task", description: "d", timerDescription: "t", log: "t.log", replaceWindowsTask: true,
};

function fixture(t: TestContext, binaries: Record<string, unknown> = {}, dryRun = false) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), "agentkit vault schedule "));
  const bin = join(home, "bin");
  const prior = process.env.PATH;
  t.after(() => { process.env.PATH = prior; rmSync(home, { recursive: true, force: true }); });
  const repo = join(home, "release");
  const scripts = join(repo, "features", "obsidian", "scripts");
  mkdirSync(bin, { recursive: true });
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, "runner-binaries.json"), JSON.stringify(binaries));
  process.env.PATH = [bin, prior].join(delimiter);
  const tool = (name: string) => writeFileSync(join(bin, name), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const paths = { repo, home, config: join(home, "config"), state: join(home, "state"), data: join(home, "data"), tools: {} } as unknown as InstallPaths;
  mkdirSync(paths.state, { recursive: true });
  const files = new InstallerFiles(home, repo, paths.state, paths.data, dryRun);
  const calls: string[][] = [];
  let behaviour: (program: string, args: readonly string[]) => string = () => "";
  const command = (program: string, args: readonly string[]) => { calls.push([program, ...args]); return behaviour(program, args); };
  return { home, bin, paths, files, calls, command, tool, behave: (next: typeof behaviour) => { behaviour = next; } };
}

const command = { runner: "command", command: "agent --go", time: "03:15" };

test("registration failure runs every cleanup and reports all failures", () => {
  const ran: string[] = [];
  assert.throws(() => throwRegistrationFailure(new Error("boom"), "Subject", [() => ran.push("a")]), /boom/);
  assert.deepEqual(ran, ["a"]);
  assert.throws(() => throwRegistrationFailure(new Error("boom"), "Subject", [
    () => { throw new Error("one"); }, () => ran.push("b"),
  ]), (error: unknown) => error instanceof AggregateError && /Subject registration failed: boom\. Cleanup also failed: one/.test(error.message));
  assert.deepEqual(ran, ["a", "b"]);
});

test("available runners lists only string entries that resolve to an executable", { skip: process.platform === "win32" && "relies on the execute bit to tell runners apart" }, (t) => {
  const { paths, tool } = fixture(t, { present: "present-bin", missing: "missing-bin", odd: 5 });
  tool("present-bin");
  const runners = availableRunners(paths);
  assert.deepEqual(Object.keys(runners), ["present"]);
  assert.equal(runners.present, join(dirname(runners.present!), "present-bin"));
});

test("search path puts the runner's folder first and removes duplicates", () => {
  const first = join("somewhere", "agent");
  assert.equal(searchPath({ executable: first }).split(delimiter)[0], "somewhere");
  const plain = searchPath({});
  assert.equal(plain, [...new Set((process.env.PATH ?? "").split(delimiter))].join(delimiter));
  const tail = process.env.PATH ?? "";
  delete process.env.PATH;
  try { assert.equal(searchPath({}), ""); } finally { process.env.PATH = tail; }
});

test("the GUI session domain names the current user", () => {
  assert.match(guiSession(), /^gui\/\d+$/);
  const original = process.getuid;
  process.getuid = undefined as unknown as typeof process.getuid;
  try { assert.equal(guiSession(), "gui/0"); } finally { process.getuid = original; }
});

test("schedule files are named per operating system", (t) => {
  const { paths } = fixture(t);
  assert.deepEqual(scheduleFiles(paths, "darwin", job), [join(paths.home, "Library", "LaunchAgents", "test.label.plist")]);
  assert.deepEqual(scheduleFiles(paths, "win32", job), []);
  assert.deepEqual(scheduleFiles(paths, "linux", job).map((path) => path.split(/[\\/]/).at(-1)), ["test-unit.service", "test-unit.timer"]);
});

test("ownership check accepts no record, the same checkout, and rejects another one", (t) => {
  const { paths } = fixture(t);
  assertVaultScheduleOwnership(paths);
  const record = join(paths.state, "dream-schedule.json");
  writeFileSync(record, JSON.stringify({ platform: "linux", repo: paths.repo }));
  assertVaultScheduleOwnership(paths);
  writeFileSync(record, JSON.stringify({ platform: "linux", repo: join(paths.home, "other") }));
  assert.throws(() => assertVaultScheduleOwnership(paths), /another Agentkit installation/);
  // An older record without `repo` names its checkout through the program path.
  writeFileSync(record, JSON.stringify({ platform: "linux", program: ["node", join(paths.repo, "features", "obsidian", "scripts", "vault-dream.mjs")] }));
  assertVaultScheduleOwnership(paths);
  writeFileSync(record, JSON.stringify({ platform: "linux", program: ["node", join(paths.home, "x", "y", "z", "vault-dream.mjs")] }));
  assert.throws(() => assertVaultScheduleOwnership(paths), /another Agentkit installation/);
  writeFileSync(record, JSON.stringify({ platform: "linux", program: [] }));
  assert.throws(() => assertVaultScheduleOwnership(paths), /another Agentkit installation/);
});

test("registering on macOS writes an escaped launch agent and bootstraps it", (t) => {
  const { paths, files, calls, command: run } = fixture(t);
  register(files, paths, "darwin", "04:30", ["node", "a&b<c>"], { PATH: "/x&y" }, run, job);
  const plist = readFileSync(join(paths.home, "Library", "LaunchAgents", "test.label.plist"), "utf8");
  assert.match(plist, /<string>a&amp;b&lt;c&gt;<\/string>/);
  assert.match(plist, /<key>Hour<\/key><integer>4<\/integer><key>Minute<\/key><integer>30<\/integer>/);
  assert.match(plist, /<key>PATH<\/key><string>\/x&amp;y<\/string>/);
  assert.deepEqual(calls[0]?.slice(0, 2), ["launchctl", "bootstrap"]);
});

test("registering on Windows quotes each argument and only forces replacement when asked", (t) => {
  const { paths, files, calls, command: run } = fixture(t);
  register(files, paths, "win32", "04:30", ["C:\\Program Files\\n.exe", "", 'say "hi"', "plain", "end\\"], {}, run, job);
  const forced = calls[0]!;
  assert.ok(forced.includes("/F"));
  assert.equal(forced[forced.indexOf("/TR") + 1], '"C:\\Program Files\\n.exe" "" "say \\"hi\\"" plain end\\');
  register(files, paths, "win32", "04:30", ["a b\\"], {}, run, { ...job, replaceWindowsTask: false });
  const second = calls[1]!;
  assert.ok(!second.includes("/F"));
  assert.equal(second[second.indexOf("/TR") + 1], '"a b\\\\"');
});

test("registering on Linux writes escaped systemd units and enables the timer", (t) => {
  const { paths, files, calls, command: run } = fixture(t);
  register(files, paths, "linux", "04:30", ["/bin/n", "100%", "$HOME"], { A: "b%c" }, run, job);
  const units = join(paths.config, "systemd", "user");
  const service = readFileSync(join(units, "test-unit.service"), "utf8");
  assert.ok(service.includes('ExecStart="/bin/n" "100%%" "$$HOME"'));
  assert.ok(service.includes('Environment="A=b%%c"'));
  assert.match(readFileSync(join(units, "test-unit.timer"), "utf8"), /OnCalendar=\*-\*-\* 04:30:00/);
  assert.deepEqual(calls.map((call) => call.slice(0, 3).join(" ")), ["systemctl --user daemon-reload", "systemctl --user enable"]);
});

test("removing schedule files skips the ones that are not there", (t) => {
  const { paths, files, calls, command: run } = fixture(t);
  removeScheduleFiles(files, paths, "linux", job);
  register(files, paths, "linux", "01:00", ["n"], {}, run, job);
  const [service] = scheduleFiles(paths, "linux", job);
  removeScheduleFiles(files, paths, "linux", job);
  assert.ok(!existsSync(service!));
  assert.equal(calls.length, 2);
});

test("absence of a scheduled job is read from each scheduler's own listing", (t) => {
  const { behave, command: run } = fixture(t);
  const listing = (services: string) => behave(() => `domain = {\n\tservices = {\n${services}\n\t}\n}\n`);
  listing("  123 0 other.job");
  assert.equal(absentScheduledJob("darwin", run, job), true);
  listing("  123 0 test.label");
  assert.equal(absentScheduledJob("darwin", run, job), false);
  behave(() => "no services section");
  assert.equal(absentScheduledJob("darwin", run, job), false);

  behave(() => '"\\Other","N/A","Ready"\n"\\test task","N/A","Ready"\n');
  assert.equal(absentScheduledJob("win32", run, job), false);
  behave(() => '"\\Other","N/A","Ready"\r\n\r\n');
  assert.equal(absentScheduledJob("win32", run, job), true);
  behave(() => "garbled row");
  assert.equal(absentScheduledJob("win32", run, job), false);

  behave(() => "");
  assert.equal(absentScheduledJob("linux", run, job), true);
  behave((_program, args) => args.includes("list-unit-files") ? "test-unit.timer enabled" : "");
  assert.equal(absentScheduledJob("linux", run, job), false);
  behave((_program, args) => args.includes("list-units") ? "test-unit.timer loaded" : "");
  assert.equal(absentScheduledJob("linux", run, job), false);
  behave(() => { throw new Error("scheduler offline"); });
  assert.equal(absentScheduledJob("linux", run, job), false);
});

test("unregistering uses each scheduler's command and tolerates a job that is already gone", (t) => {
  const { paths, files, calls, command: run, behave } = fixture(t);
  unregister(files, paths, "darwin", run, job);
  assert.deepEqual(calls[0]?.slice(0, 2), ["launchctl", "bootout"]);
  unregister(files, paths, "win32", run, job);
  assert.ok(calls.some((call) => call[0] === "schtasks" && call[1] === "/Delete"));
  calls.length = 0;
  unregister(files, paths, "linux", run, job);
  assert.deepEqual(calls.map((call) => call.slice(0, 3).join(" ")), ["systemctl --user disable", "systemctl --user daemon-reload"]);
  // The scheduler says the job is gone: the failure is swallowed.
  behave((_program, args) => { if (args.includes("disable")) throw new Error("not loaded"); return ""; });
  unregister(files, paths, "linux", run, job);
  // The scheduler still lists it: the failure surfaces.
  behave((_program, args) => {
    if (args.includes("disable")) throw new Error("denied");
    return args.includes("list-unit-files") ? "test-unit.timer" : "";
  });
  assert.throws(() => unregister(files, paths, "linux", run, job), /denied/);
});

test("the dream schedule rejects a missing or malformed time", (t) => {
  const { paths, files, command: run } = fixture(t);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "command", command: "a" }, "linux", run), /HH:MM/);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "command", command: "a", time: "24:00" }, "linux", run), /HH:MM/);
});

test("the dream schedule requires a command for the command runner", (t) => {
  const { paths, files, command: run } = fixture(t);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "command", time: "01:00" }, "linux", run), /needs an executable/);
});

test("Windows needs an exe or com launcher for command and non-Codex runners", { skip: process.platform === "win32" && "spoofs Windows on a POSIX host to test the launcher rule" }, (t) => {
  const { paths, files, command: run, tool } = fixture(t, { claude: "claude-bin", codex: "codex-bin", other: "other-bin", good: "good.exe" });
  for (const name of ["claude-bin", "codex-bin", "other-bin", "good.exe"]) tool(name);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "command", command: "", time: "01:00" }, "win32", run), /needs an executable/);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "command", command: "tool.cmd", time: "01:00" }, "win32", run), /Windows/);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "other", time: "01:00" }, "win32", run), /Windows/);
  assert.throws(() => syncVaultSchedule(files, paths, { runner: "missing", time: "01:00" }, "win32", run), /unavailable: missing/);
  syncVaultSchedule(files, paths, { runner: "good", time: "01:00" }, "win32", run);
  syncVaultSchedule(files, paths, { runner: "claude", model: "m", time: "01:00" }, "win32", run);
  assert.equal((readJson(join(paths.state, "dream-runner.json")) as { model: string }).model, "m");
  syncVaultSchedule(files, paths, { runner: "codex", time: "01:00" }, "win32", run);
  assert.equal((readJson(join(paths.state, "dream-runner.json")) as { model: unknown }).model, null);
});

test("the dream schedule is written once, then re-registered when it changes, and removed when disabled", (t) => {
  const { paths, files, calls, command: run } = fixture(t);
  const record = join(paths.state, "dream-schedule.json");
  const runner = join(paths.state, "dream-runner.json");
  // Disabled with nothing saved changes nothing.
  assert.equal(syncVaultSchedule(files, paths, { runner: "none" }, "linux", run), undefined);
  assert.deepEqual(calls, []);
  const first = syncVaultSchedule(files, paths, command, "linux", run);
  assert.equal(first?.record?.time, "03:15");
  assert.ok(existsSync(record) && existsSync(runner));
  calls.length = 0;
  assert.equal(syncVaultSchedule(files, paths, command, "linux", run), undefined);
  assert.deepEqual(calls, []);
  syncVaultSchedule(files, paths, { ...command, time: "05:00" }, "linux", run);
  assert.ok((calls as string[][]).some((call) => call.includes("disable")));
  assert.equal(readJson(record).time, "05:00");
  const off = syncVaultSchedule(files, paths, { runner: "none" }, "linux", run);
  assert.deepEqual(off, { record: null, runner: null });
  assert.ok(!existsSync(record) && !existsSync(runner));
  // A leftover runner file without a record is cleaned up.
  writeFileSync(runner, "{}");
  assert.deepEqual(syncVaultSchedule(files, paths, { runner: "none" }, "linux", run), { record: null, runner: null });
  assert.ok(!existsSync(runner));
});

test("a dry run reports the wanted schedule and writes nothing", (t) => {
  const { paths, files, calls, command: run } = fixture(t, {}, true);
  const logged: unknown[] = [];
  const log = console.log;
  console.log = (...args: unknown[]) => { logged.push(...args); };
  try {
    assert.equal(syncVaultSchedule(files, paths, command, "linux", run), undefined);
    writeFileSync(join(paths.state, "dream-runner.json"), "{}");
    assert.equal(syncVaultSchedule(files, paths, { runner: "none" }, "linux", run), undefined);
  } finally { console.log = log; }
  assert.match(String(logged[0]), /Schedule the vault dream: \{/);
  assert.equal(logged[1], "Schedule the vault dream: none");
  assert.deepEqual(calls, []);
  assert.ok(!existsSync(join(paths.state, "dream-schedule.json")));
});

test("a record whose platform is not a string is replaced without unregistering anything", (t) => {
  const { paths, files, calls, command: run } = fixture(t);
  writeFileSync(join(paths.state, "dream-schedule.json"), JSON.stringify({ time: "01:00" }));
  syncVaultSchedule(files, paths, command, "linux", run);
  assert.ok(!calls.some((call) => call.includes("disable")));
});

test("a failed registration undoes the scheduler, the record and the runner file", (t) => {
  const { paths, files, calls, command: run, behave } = fixture(t);
  behave((_program, args) => { if (args.includes("enable")) throw new Error("enable denied"); return ""; });
  assert.throws(() => syncVaultSchedule(files, paths, command, "linux", run), /enable denied/);
  assert.ok(calls.some((call) => call.includes("disable")));
  assert.ok(!existsSync(join(paths.state, "dream-runner.json")));
  assert.ok(!existsSync(join(paths.state, "dream-schedule.json")));
  // When the record was written before the failure it is removed too.
  const publish = files.writeStateJson.bind(files);
  files.writeStateJson = (name, value) => {
    publish(name, value);
    if (name === "dream-schedule.json") throw new Error("late failure");
  };
  behave(() => "");
  assert.throws(() => syncVaultSchedule(files, paths, command, "linux", run), /late failure/);
  assert.ok(!existsSync(join(paths.state, "dream-schedule.json")));
  assert.ok(!existsSync(join(paths.state, "dream-runner.json")));
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import type { InstallPaths } from "../../src/installer/paths.mjs";
import type { DreamSelection } from "../../src/installer/schedule.mjs";
const compiled = new URL("../../.typescript-build/src/installer/", import.meta.url);
const { InstallerFiles, readJson } = await import(new URL("files.mjs", compiled).href) as
  typeof import("../../src/installer/files.mjs");
const { syncVaultSchedule } = await import(new URL("schedule.mjs", compiled).href) as
  typeof import("../../src/installer/schedule.mjs");
const { removeVaultHooks } = await import(new URL("vault-wiring.mjs", compiled).href) as
  typeof import("../../src/installer/vault-wiring.mjs");

function fixture(t: TestContext, dryRun = false) {
  const home = mkdtempSync(join(tmpdir(), "agentkit schedule & "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const claude = join(home, ".claude");
  const codex = join(home, ".codex");
  const config = join(home, "config");
  const data = join(home, "data");
  const state = join(home, "state");
  const repo = join(home, 'checkout $active %example');
  const tools = { claude, codex, crew: join(home, ".kiro", "crew"), cursor: join(home, ".cursor"), kilo: join(home, ".kilo"),
    "kiro-ide": join(home, ".kiro"), "kiro-cli": join(home, ".kiro"), opencode: join(config, "opencode") };
  const paths: InstallPaths = { repo, home, config, state, data, claude, codex, tools };
  const files = new InstallerFiles(home, repo, state, data, dryRun);
  const calls: string[][] = [];
  const command = (executable: string, args: readonly string[]) => { calls.push([executable, ...args]); return ""; };
  const sync = (platform: NodeJS.Platform, dream: DreamSelection) => syncVaultSchedule(files, paths, dream, platform, command);
  const write = (path: string, value: unknown) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  };
  return { paths, calls, files, sync, write };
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
  assert.equal(record.program[0], process.execPath);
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

test("systemd escapes executable and argument paths and enables the timer", (t) => {
  const { paths, calls, sync } = fixture(t);
  sync("linux", dream);
  const units = join(paths.config, "systemd", "user");
  const service = readFileSync(join(units, "agentkit-vault-dream.service"), "utf8");
  assert.ok(service.includes("checkout $$active %%example"));
  assert.match(service, /vault-dream\.mjs/);
  assert.match(readFileSync(join(units, "agentkit-vault-dream.timer"), "utf8"), /OnCalendar=\*-\*-\* 02:05:00/);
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

test("legacy hook cleanup preserves foreign commands, even in the same hook group", (t) => {
  const { files, paths, write } = fixture(t);
  const before = { command: "py /kit/vault_hook.py start" };
  const foreign = { command: "echo mine" };
  const claude = join(paths.claude, "settings.json");
  const codex = join(paths.codex, "hooks.json");
  const cursor = join(paths.tools.cursor, "hooks.json");
  const shim = join(paths.data, "hooks", "vault-start.sh");
  const crew = join(paths.tools.crew, "config.json");
  write(claude, { other: true, hooks: { SessionStart: [{ hooks: [before, foreign] }] } });
  write(codex, { hooks: { SessionStart: [{ hooks: [before] }] } });
  write(cursor, { version: 1, hooks: { sessionStart: [before], stop: [foreign] } });
  write(shim, {});
  write(crew, { agent: { kiro_hooks: { agentSpawn: [{ command: shim }] } } });
  removeVaultHooks(files, paths);
  assert.deepEqual(readJson(claude), { other: true, hooks: { SessionStart: [{ hooks: [foreign] }] } });
  assert.ok(!existsSync(codex));
  assert.deepEqual(readJson(cursor), { version: 1, hooks: { stop: [foreign] } });
  assert.deepEqual(readJson(crew), { agent: {} });
  assert.ok(!existsSync(shim));
});

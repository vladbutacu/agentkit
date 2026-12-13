import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hookPolicy, legacyLauncherReferenced, syncCodexHooks, syncHooks } from "../../src/installer/engineering-wiring.mts";
import { commandLine } from "../../src/installer/installer-commands.mts";
import type { JsonObject } from "../../src/installer/files.mts";
import { captureLog, fakePath, put, world } from "./host-unit-fixture.mts";

const windows = process.platform === "win32";
const repo = join("/", "agentkit", "repo");
const legacy = join("/", "agentkit", "data", "bin", "python");
const mine = { hooks: [{ type: "command", command: "echo mine" }] };

const commandsOf = (settings: JsonObject, event: string): string[] =>
  ((settings.hooks as Record<string, any[]>)[event] ?? []).flatMap((group) => group.hooks.map((hook: any) => hook.command as string));

test("the hook policy is read from each host's manifest", () => {
  const claude = hookPolicy("claude");
  assert.deepEqual(claude.get("SessionStart"), { engineering: "", telemetry: true });
  assert.deepEqual(claude.get("Stop"), { telemetry: true });
  assert.match(hookPolicy("codex").get("SessionStart")?.engineering ?? "", /Agentkit/);
});

test("a malformed hook manifest is rejected with the part that is wrong", () => {
  assert.throws(() => hookPolicy("claude", null), /Invalid claude native hook manifest/);
  assert.throws(() => hookPolicy("claude", { hooks: "x" }), /Invalid claude native hook manifest/);
  assert.throws(() => hookPolicy("codex", { hooks: { Stop: "x" } }), /Invalid codex native hook event: Stop/);
  assert.throws(() => hookPolicy("codex", { hooks: { Stop: [3] } }), /Invalid codex native hook group: Stop/);
  assert.throws(() => hookPolicy("codex", { hooks: { Stop: [{ hooks: "x" }] } }), /Invalid codex native hook group: Stop/);
  assert.throws(() => hookPolicy("codex", { hooks: { Stop: [{ hooks: [{ command: 3 }] }] } }), /Invalid codex native hook: Stop/);
  assert.throws(() => hookPolicy("codex", { hooks: { Stop: [{ hooks: [3] }] } }), /Invalid codex native hook: Stop/);
  const odd = hookPolicy("codex", { hooks: { A: [{ hooks: [
    { command: "/hooks/engineering/engineering-mode.mjs", statusMessage: 3 },
    { command: "something else" },
    { command: "/hooks/telemetry/record.mjs" },
  ] }] } });
  assert.deepEqual(odd.get("A"), { engineering: "", telemetry: true });
});

test("Claude hooks are added with their arguments, replaced in place and removed with the user's kept", { skip: process.platform === "win32" && "expects POSIX hook command quoting" }, (t) => {
  const settings: JsonObject = { hooks: { SessionStart: [mine], Elsewhere: [mine] }, theme: "dark" };
  syncHooks(settings, "claude", true, repo, legacy);
  const first = JSON.stringify(settings);
  const start = (settings.hooks as any).SessionStart;
  assert.deepEqual(start[0], mine);
  assert.equal(start.length, 3);
  assert.deepEqual(start[1].hooks[0].args, [join(repo, "hooks", "engineering", "engineering-mode.mjs"), "claude"]);
  assert.equal(start[1].hooks[0].command, process.execPath);
  assert.equal(start[2].hooks[0].timeout, 2);
  syncHooks(settings, "claude", true, repo, legacy);
  assert.equal(JSON.stringify(settings), first);
  syncHooks(settings, "claude", false, repo, legacy);
  assert.deepEqual(settings, { hooks: { SessionStart: [mine], Elsewhere: [mine] }, theme: "dark" });
  syncHooks(settings, "claude", false, repo, legacy);
  assert.deepEqual(settings.hooks, { SessionStart: [mine], Elsewhere: [mine] });
  const alone: JsonObject = {};
  syncHooks(alone, "claude", true, repo, legacy);
  syncHooks(alone, "claude", false, repo, legacy);
  assert.deepEqual(alone, {});
  void t;
});

test("on Windows Claude hooks are command lines", (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  Object.defineProperty(process, "platform", { value: "win32" });
  const settings: JsonObject = {};
  syncHooks(settings, "claude", true, repo, legacy);
  const [command] = commandsOf(settings, "SessionStart");
  assert.equal(command, commandLine([process.execPath, join(repo, "hooks", "engineering", "engineering-mode.mjs"), "claude"]));
  syncHooks(settings, "claude", false, repo, legacy);
  assert.deepEqual(settings, {});
});

test("Codex hooks are command lines with status messages and use the node on PATH when it is this node", { skip: windows }, (t) => {
  const w = world(t);
  const settings: JsonObject = {};
  const bin = fakePath(t, w.root, {});
  symlinkSync(process.execPath, join(bin, "node"));
  syncHooks(settings, "codex", true, repo, legacy);
  const script = join(repo, "hooks", "engineering", "engineering-mode.mjs");
  const groups = (settings.hooks as any).SessionStart;
  assert.equal(groups[0].hooks[0].command, commandLine([join(bin, "node"), script, "codex"]));
  assert.equal(groups[0].hooks[0].statusMessage, "Agentkit · Load engineering mode");
  syncHooks(settings, "codex", false, repo, legacy);
  assert.deepEqual(settings, {});

  fakePath(t, w.root, { node: "exit 0" });
  syncHooks(settings, "codex", true, repo, legacy);
  assert.equal((settings.hooks as any).SessionStart[0].hooks[0].command, commandLine([process.execPath, script, "codex"]));
  fakePath(t, w.root, {});
  syncHooks(settings, "codex", true, repo, legacy);
  assert.equal((settings.hooks as any).SessionStart[0].hooks[0].command, commandLine([process.execPath, script, "codex"]));
});

test("earlier launchers and every spelling of our own hooks are replaced and nothing else", () => {
  const script = join(repo, "hooks", "engineering", "engineering-mode.mjs");
  const recorder = join(repo, "hooks", "telemetry", "record.mjs");
  const legacyScript = join(repo, "scripts", "engineering_mode.py");
  const stale = [
    { type: "command", command: legacy, args: [legacyScript, "codex"] },
    { type: "command", command: commandLine([legacy, legacyScript, "codex"]) },
    { type: "command", command: "node", args: [script, "codex"] },
    { type: "command", command: "node", args: [recorder, "codex"] },
    { type: "command", command: commandLine(["/other/node", script, "codex"]) },
  ];
  const keep = [
    { type: "command", command: legacy, args: ["other.py", "codex"] },
    { type: "command", command: "echo mine" },
    { type: "prompt", command: "echo prompt" },
    { command: "no type" },
    { type: "command", command: 7 },
    "text",
  ];
  const settings: JsonObject = { hooks: { Stop: [{ hooks: [...stale, ...keep] }, "loose", { matcher: "x" }] } };
  syncHooks(settings, "codex", false, repo, legacy);
  assert.deepEqual(settings.hooks, { Stop: [{ hooks: keep }, "loose", { matcher: "x" }] });
});

test("a hooks setting of the wrong shape stops the sync before anything is written", () => {
  assert.throws(() => syncHooks({ hooks: "x" }, "claude", true, repo, legacy), /Invalid claude hooks configuration/);
  assert.throws(() => syncHooks({ hooks: { Stop: "x" } }, "claude", true, repo, legacy), /Invalid claude Stop hooks configuration/);
  assert.throws(() => syncHooks({ hooks: { Stop: {} } }, "codex", false, repo, legacy), /Invalid codex Stop hooks configuration/);
});

test("the Codex hooks file is written once, keeps the user's other settings and disappears when it was only ours", (t) => {
  const w = world(t);
  captureLog(t);
  const file = join(w.tools.codex, "hooks.json");
  syncCodexHooks(w.writer, w.paths, false, legacy);
  assert.equal(existsSync(file), false);
  syncCodexHooks(w.writer, w.paths, true, legacy);
  const first = readFileSync(file, "utf8");
  syncCodexHooks(w.writer, w.paths, true, legacy);
  assert.equal(readFileSync(file, "utf8"), first);
  syncCodexHooks(w.writer, w.paths, false, legacy);
  assert.equal(existsSync(file), false);

  put(file, JSON.stringify({ model: "x", hooks: { Stop: [mine] } }));
  syncCodexHooks(w.writer, w.paths, false, legacy);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { model: "x", hooks: { Stop: [mine] } });
  syncCodexHooks(w.writer, w.paths, true, legacy);
  assert.ok(JSON.parse(readFileSync(file, "utf8")).hooks.SessionStart);
  syncCodexHooks(w.writer, w.paths, false, legacy);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { model: "x", hooks: { Stop: [mine] } });
});

test("the old launcher counts as referenced while either host config still names it", (t) => {
  const w = world(t);
  const launcher = join(w.data, "bin", "python");
  assert.equal(legacyLauncherReferenced(w.writer, w.paths, launcher), false);
  put(join(w.tools.claude, "settings.json"), JSON.stringify({ x: 1 }));
  assert.equal(legacyLauncherReferenced(w.writer, w.paths, launcher), false);
  put(join(w.tools.codex, "hooks.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: launcher }] }] } }));
  assert.equal(legacyLauncherReferenced(w.writer, w.paths, launcher), true);
  put(join(w.tools.codex, "hooks.json"), "{}");
  put(join(w.tools.claude, "settings.json"), JSON.stringify({ command: launcher }));
  assert.equal(legacyLauncherReferenced(w.writer, w.paths, launcher), true);
});

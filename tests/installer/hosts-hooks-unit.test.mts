import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { syncClaudeSettings } from "../../src/installer/hosts/claude/settings.mts";
import { syncCursorDashboard, syncCursorHooks } from "../../src/installer/hosts/cursor/hooks.mts";
import { syncFreehandHooks } from "../../src/installer/hosts/freehand/hooks.mts";
import { syncKiloEngineeringHooks } from "../../src/installer/hosts/kilo/hooks.mts";
import { syncKiroHooks } from "../../src/installer/hosts/kiro/hooks.mts";
import { syncVibeHooks } from "../../src/installer/hosts/vibe/hooks.mts";
import { captureLog, put, world } from "./host-unit-fixture.mts";

const readJsonFile = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;

test("Claude settings gain and lose the managed hooks without touching the user's own entries", (t) => {
  const w = world(t);
  captureLog(t);
  mkdirSync(join(w.repo, ".git"));
  const file = join(w.tools.claude, "settings.json");
  const mine = {
    skillOverrides: { example: "off", other: "off" },
    hooks: { SessionStart: [{ matcher: "mine", hooks: [{ type: "command", command: "echo mine" }] }] },
    theme: "dark",
  };
  put(file, JSON.stringify(mine));
  syncClaudeSettings(w.writer, w.paths, { example: "x" }, true, true, false);
  const installed = readFileSync(file, "utf8");
  const settings = readJsonFile(file);
  assert.deepEqual(settings.skillOverrides, { other: "off" });
  assert.ok(settings.hooks.SessionStart.length >= 2);
  assert.equal(settings.theme, "dark");
  syncClaudeSettings(w.writer, w.paths, { example: "x" }, true, true, false);
  assert.equal(readFileSync(file, "utf8"), installed);
  syncClaudeSettings(w.writer, w.paths, { example: "x" }, false, true, false);
  assert.deepEqual(readJsonFile(file), { ...mine, skillOverrides: { other: "off" } });
});

test("Claude settings keep skill overrides on a refresh and skip engineering hooks when skills are not linked", (t) => {
  const w = world(t);
  captureLog(t);
  const file = join(w.tools.claude, "settings.json");
  put(file, JSON.stringify({ skillOverrides: { example: "off" } }));
  syncClaudeSettings(w.writer, w.paths, { example: "x" }, true, false, true);
  const settings = readJsonFile(file);
  assert.deepEqual(settings.skillOverrides, { example: "off" });
  assert.equal(settings.hooks, undefined);
});

test("Cursor hooks are added once, keep the user's hooks and are removed on uninstall", (t) => {
  const w = world(t);
  captureLog(t);
  const file = join(w.tools.cursor, "hooks.json");
  syncCursorHooks(w.writer, w.paths, false);
  assert.equal(existsSync(file), false);
  put(file, JSON.stringify({ version: 2, hooks: { stop: [{ command: "echo mine" }], extra: [] } }));
  syncCursorHooks(w.writer, w.paths, true);
  const installed = readFileSync(file, "utf8");
  const hooks = readJsonFile(file).hooks;
  assert.equal(readJsonFile(file).version, 2);
  assert.equal(hooks.sessionStart.length, 2);
  assert.equal(hooks.stop.length, 2);
  assert.equal(hooks.stop[0].command, "echo mine");
  syncCursorHooks(w.writer, w.paths, true);
  assert.equal(readFileSync(file, "utf8"), installed);
  syncCursorHooks(w.writer, w.paths, false);
  assert.deepEqual(readJsonFile(file).hooks, { stop: [{ command: "echo mine" }], extra: [] });
  syncCursorHooks(w.writer, w.paths, false);
});

test("Cursor hooks written fresh default the version and vanish entirely when disabled", (t) => {
  const w = world(t);
  captureLog(t);
  const file = join(w.tools.cursor, "hooks.json");
  put(file, "{}");
  syncCursorHooks(w.writer, w.paths, true);
  assert.equal(readJsonFile(file).version, 1);
  syncCursorHooks(w.writer, w.paths, false);
  assert.deepEqual(readJsonFile(file).hooks, {});
});

test("Cursor hooks refuse a configuration they cannot read", (t) => {
  const w = world(t);
  const file = join(w.tools.cursor, "hooks.json");
  put(file, JSON.stringify({ hooks: "nope" }));
  assert.throws(() => syncCursorHooks(w.writer, w.paths, true), /Invalid Cursor hooks configuration/);
  put(file, JSON.stringify({ hooks: { stop: "nope" } }));
  assert.throws(() => syncCursorHooks(w.writer, w.paths, true), /Invalid Cursor stop hooks configuration/);
});

test("the Cursor dashboard extension is linked, kept when the user owns it and removed on uninstall", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const target = join(w.tools.cursor, "extensions", "vladbutacu.agentkit-dashboard-1.0.0");
  syncCursorDashboard(w.writer, w.paths, true);
  assert.equal(existsSync(target), false);
  put(join(w.repo, "hooks", "cursor", "extension", "package.json"), "{}");
  syncCursorDashboard(w.writer, w.paths, true);
  assert.equal(lstatSync(target).isSymbolicLink(), true);
  syncCursorDashboard(w.writer, w.paths, false);
  assert.equal(existsSync(target), false);
  put(join(target, "package.json"), "mine");
  syncCursorDashboard(w.writer, w.paths, true);
  assert.ok(log.some((line) => line.startsWith("PENDING: Keeping the existing Cursor extension")));
  assert.equal(readFileSync(join(target, "package.json"), "utf8"), "mine");
  syncCursorDashboard(w.writer, w.paths, false);
  assert.equal(readFileSync(join(target, "package.json"), "utf8"), "mine");
});

test("Freehand hooks cover one hook or a list, keep the user's hooks and delete a config that was only ours", (t) => {
  const w = world(t);
  captureLog(t);
  const file = join(w.tools.freehand, "config.json");
  syncFreehandHooks(w.writer, w.paths, false);
  assert.equal(existsSync(file), false);
  syncFreehandHooks(w.writer, w.paths, true);
  const first = readFileSync(file, "utf8");
  assert.deepEqual(Object.keys(readJsonFile(file).hooks), ["on_session_start", "post_bash", "post_turn"]);
  syncFreehandHooks(w.writer, w.paths, true);
  assert.equal(readFileSync(file, "utf8"), first);
  syncFreehandHooks(w.writer, w.paths, false);
  assert.equal(existsSync(file), false);

  put(file, JSON.stringify({ model: "x", hooks: { post_bash: "echo mine", on_session_start: { command: "mine" } } }));
  syncFreehandHooks(w.writer, w.paths, true);
  assert.equal(readJsonFile(file).hooks.post_bash.length, 2);
  assert.equal(readJsonFile(file).hooks.post_bash[0], "echo mine");
  syncFreehandHooks(w.writer, w.paths, false);
  assert.deepEqual(readJsonFile(file), { model: "x", hooks: { post_bash: ["echo mine"], on_session_start: [{ command: "mine" }] } });
  syncFreehandHooks(w.writer, w.paths, false);
});

test("Freehand hooks leave a config without hooks of ours alone and reject a malformed hooks entry", (t) => {
  const w = world(t);
  const file = join(w.tools.freehand, "config.json");
  put(file, JSON.stringify({ model: "x" }));
  syncFreehandHooks(w.writer, w.paths, false);
  assert.deepEqual(readJsonFile(file), { model: "x" });
  put(file, JSON.stringify({ hooks: [] }));
  assert.throws(() => syncFreehandHooks(w.writer, w.paths, true), /Invalid Freehand hooks configuration/);
  put(file, JSON.stringify({ hooks: { post_turn: 4 } }));
  assert.throws(() => syncFreehandHooks(w.writer, w.paths, true), /Invalid Freehand post_turn hooks configuration/);
});

test("Kilo engineering mode registers one generated entry and never replaces a file the user wrote", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const entry = join(w.config, "kilo", "plugin", "agentkit-engineering-mode.ts");
  syncKiloEngineeringHooks(w.writer, w.paths, false);
  assert.equal(existsSync(entry), false);
  syncKiloEngineeringHooks(w.writer, w.paths, true);
  const first = readFileSync(entry, "utf8");
  assert.match(first, /^\/\/ Generated by the Agentkit installer\.\nexport \{ default \} from "file:/);
  syncKiloEngineeringHooks(w.writer, w.paths, true);
  assert.equal(readFileSync(entry, "utf8"), first);
  syncKiloEngineeringHooks(w.writer, w.paths, false);
  assert.equal(existsSync(entry), false);

  put(entry, "export default {};\n");
  syncKiloEngineeringHooks(w.writer, w.paths, true);
  assert.ok(log.some((line) => line.includes("Kilo engineering mode could not register")));
  syncKiloEngineeringHooks(w.writer, w.paths, false);
  assert.equal(readFileSync(entry, "utf8"), "export default {};\n");
});

test("Kiro writes both hook files, rewrites them in place and removes only files it owns", (t) => {
  const w = world(t);
  captureLog(t);
  const dir = join(w.tools["kiro-cli"], "hooks");
  syncKiroHooks(w.writer, w.paths, false);
  assert.equal(existsSync(dir), false);
  syncKiroHooks(w.writer, w.paths, true);
  const mode = join(dir, "agentkit-engineering-mode.json");
  const analytics = join(dir, "agentkit-analytics.json");
  const first = readFileSync(analytics, "utf8");
  assert.equal(readJsonFile(mode).hooks.length, 3);
  assert.equal(readJsonFile(analytics).hooks.length, 6);
  syncKiroHooks(w.writer, w.paths, true);
  assert.equal(readFileSync(analytics, "utf8"), first);
  syncKiroHooks(w.writer, w.paths, false);
  assert.equal(existsSync(mode) || existsSync(analytics), false);
});

test("Kiro refuses to replace a hook file it does not own and leaves it on uninstall", (t) => {
  const w = world(t);
  captureLog(t);
  const mode = join(w.tools["kiro-cli"], "hooks", "agentkit-engineering-mode.json");
  for (const mine of [{ version: "v1", hooks: [{ description: "mine" }] }, { version: "v1", hooks: [] }, { hooks: "x" }]) {
    put(mode, JSON.stringify(mine));
    assert.throws(() => syncKiroHooks(w.writer, w.paths, true), /Refusing to replace an unmanaged Kiro hook file/);
    syncKiroHooks(w.writer, w.paths, false);
    assert.deepEqual(readJsonFile(mode), mine);
  }
  put(mode, "{ not json");
  assert.throws(() => syncKiroHooks(w.writer, w.paths, true), /JSON|json/);
  syncKiroHooks(w.writer, w.paths, false);
  assert.equal(readFileSync(mode, "utf8"), "{ not json");
});

test("Kiro treats a symlinked hook file as foreign", { skip: process.platform === "win32" && "symlinks need privileges on Windows" }, (t) => {
  const w = world(t);
  const mode = join(w.tools["kiro-cli"], "hooks", "agentkit-engineering-mode.json");
  put(join(w.root, "elsewhere.json"), "{}");
  mkdirSync(join(w.tools["kiro-cli"], "hooks"), { recursive: true });
  symlinkSync(join(w.root, "elsewhere.json"), mode);
  assert.throws(() => syncKiroHooks(w.writer, w.paths, true), /symlink/);
});

test("Vibe hooks are managed between markers and the user's TOML survives every round trip", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const file = join(w.tools.vibe, "hooks.toml");
  syncVibeHooks(w.writer, w.paths, false);
  assert.equal(existsSync(file), false);
  const mine = '[[hooks]]\nname = "mine"\ntype = "pre_tool"\ncommand = "echo mine"\n';
  for (const before of ["", mine, `${mine}\n`, "# note"]) {
    if (before) put(file, before); else if (existsSync(file)) syncVibeHooks(w.writer, w.paths, false);
    syncVibeHooks(w.writer, w.paths, true);
    const installed = readFileSync(file, "utf8");
    assert.match(installed, /# agentkit:begin/);
    syncVibeHooks(w.writer, w.paths, true);
    assert.equal(readFileSync(file, "utf8"), installed);
    syncVibeHooks(w.writer, w.paths, false);
    if (before) assert.equal(readFileSync(file, "utf8").trim(), before.trim());
    else assert.equal(existsSync(file), false);
  }
  // Text after the managed block is kept in place.
  put(file, `# agentkit:begin Agentkit Analytics (managed by Agentkit). Install replaces everything up to the end marker.\n# old\n# agentkit:end\n${mine}`);
  syncVibeHooks(w.writer, w.paths, true);
  assert.match(readFileSync(file, "utf8"), /name = "mine"/);
  syncVibeHooks(w.writer, w.paths, false);
  assert.equal(readFileSync(file, "utf8"), mine);
  // A user hook that already uses our prefix blocks registration.
  put(file, '[[hooks]]\nname = "agentkit-analytics-x"\ntype = "pre_tool"\ncommand = "x"\n');
  syncVibeHooks(w.writer, w.paths, true);
  assert.ok(log.some((line) => line.startsWith("PENDING: Vibe Analytics could not register")));
  syncVibeHooks(w.writer, w.paths, false);
  assert.match(readFileSync(file, "utf8"), /agentkit-analytics-x/);
  // Non-table hooks outside our block are ignored and invalid TOML outside it is left alone on uninstall.
  const managed = "# agentkit:begin Agentkit Analytics (managed by Agentkit). Install replaces everything up to the end marker.\n# agentkit:end\n";
  put(file, `${managed}hooks = [1, { name = 2 }]\n`);
  syncVibeHooks(w.writer, w.paths, false);
  assert.equal(readFileSync(file, "utf8"), "hooks = [1, { name = 2 }]\n");
  put(file, `${managed}[[hooks\n`);
  syncVibeHooks(w.writer, w.paths, false);
  assert.equal(readFileSync(file, "utf8"), `${managed}[[hooks\n`);
  // Invalid TOML fails install and is ignored on uninstall.
  put(file, "[[hooks\n");
  assert.throws(() => syncVibeHooks(w.writer, w.paths, true), /Invalid Vibe hooks file/);
  syncVibeHooks(w.writer, w.paths, false);
  assert.equal(readFileSync(file, "utf8"), "[[hooks\n");
});

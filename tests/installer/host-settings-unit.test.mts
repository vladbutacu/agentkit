import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { InstallerFiles } from "../../src/installer/files.mts";
import {
  childList, ensureChildObject, formerRules, instructionFiles, legacyPythonLauncher, localNotes, removeProseFile, rulesPath,
  syncProseFile, syncUpdateHook,
} from "../../src/installer/host-settings.mts";
import {
  block, foreignInstructions, removeInstructions, renderInstructions, stripInstructions, syncInstructions,
} from "../../src/installer/instructions.mts";
import { captureLog, put, world } from "./host-unit-fixture.mts";

const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");
const windows = process.platform === "win32";
const rules = "# Rules\n\n## Prose\n\nRead the prose reference.\n";

test("each host that reads a rules file gets the right entry", (t) => {
  const w = world(t);
  put(rulesPath(w.paths), rules);
  const all = instructionFiles(w.paths, new Set(["codex", "claude", "vibe", "freehand", "pi", "cursor"]));
  assert.deepEqual([...all.keys()].sort(), [
    join(w.tools.claude, "CLAUDE.md"), join(w.tools.codex, "AGENTS.md"), join(w.tools.freehand, "AGENTS.md"),
    join(w.tools.pi, "AGENTS.md"), join(w.tools.vibe, "AGENTS.md"),
  ].sort());
  assert.equal(all.get(join(w.tools.codex, "AGENTS.md")), rules);
  assert.equal(all.get(join(w.tools.claude, "CLAUDE.md")), `@${rulesPath(w.paths).replaceAll("\\", "/").replaceAll(" ", "\\ ")}`);
  assert.equal(instructionFiles(w.paths, new Set()).size, 0);
  const spaced = { ...w.paths, repo: join(w.root, "my repo") };
  assert.match(instructionFiles(spaced, new Set(["claude"])).get(join(w.tools.claude, "CLAUDE.md")) ?? "", /^@.*my\\ repo/);
  assert.equal(formerRules(w.paths), join(w.repo, "AGENTS.md"));
});

test("local notes move once into the config folder and never overwrite existing notes", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const old = join(w.repo, "AGENTS.local.md");
  const target = join(w.config, "agentkit", "AGENTS.local.md");
  localNotes(w.writer, w.paths);
  put(old, "my notes");
  localNotes(new InstallerFiles(w.home, w.repo, w.state, w.data, true), w.paths);
  assert.equal(existsSync(old), true);
  localNotes(w.writer, w.paths);
  assert.equal(readFileSync(target, "utf8"), "my notes");
  assert.equal(existsSync(old), false);
  put(old, "newer notes");
  localNotes(w.writer, w.paths);
  assert.ok(log.some((line) => line.startsWith("PENDING: merge")));
  assert.equal(readFileSync(target, "utf8"), "my notes");
  assert.equal(readFileSync(old, "utf8"), "newer notes");
});

test("config helpers create missing objects and reject the wrong shape", () => {
  const parent: Record<string, unknown> = { list: [1], thing: { a: 1 }, text: "x" };
  assert.deepEqual(ensureChildObject(parent, "thing"), { a: 1 });
  assert.deepEqual(ensureChildObject(parent, "fresh"), {});
  assert.deepEqual(parent.fresh, {});
  assert.throws(() => ensureChildObject(parent, "text"), /Expected an object for text/);
  assert.deepEqual(childList(undefined, "x"), []);
  assert.deepEqual(childList([1], "x"), [1]);
  assert.throws(() => childList("no", "list"), /Expected a list for list/);
});

test("the update hook is added, replaced in place, preserved around the user's hooks and removed", (t) => {
  const w = world(t);
  const mine = { matcher: "mine", hooks: [{ type: "command", command: "echo mine" }] };
  const settings: Record<string, any> = {};
  syncUpdateHook(settings, w.paths, false);
  assert.deepEqual(settings, {});
  syncUpdateHook(settings, w.paths, true);
  assert.equal(settings.hooks.SessionStart.length, 1);
  assert.equal(settings.hooks.SessionStart[0].matcher, "startup");
  syncUpdateHook(settings, w.paths, true);
  assert.equal(settings.hooks.SessionStart.length, 1);
  settings.hooks.SessionStart.unshift(mine);
  settings.hooks.Other = [mine];
  syncUpdateHook(settings, w.paths, false);
  assert.deepEqual(settings.hooks, { SessionStart: [mine], Other: [mine] });
  const legacy = { hooks: { SessionStart: [{ hooks: [{ type: "command", command: "py", args: [join(w.repo, "scripts", "install.py"), "--check-update"] }, "odd", { command: 4 }] }] } };
  syncUpdateHook(legacy, w.paths, false);
  assert.deepEqual(legacy.hooks.SessionStart, [{ hooks: ["odd", { command: 4 }] }]);
  const only = { hooks: { SessionStart: [{ hooks: [{ command: "x", args: [join(w.repo, "hooks", "runtime", "release.mjs")] }] }] } };
  syncUpdateHook(only, w.paths, false);
  assert.deepEqual(only, {});
  assert.throws(() => syncUpdateHook({ hooks: { SessionStart: "x" } }, w.paths, true), /Expected a list for SessionStart/);
});

test("the prose rule is written once, kept when the user owns the file and removed again", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const file = join(w.home, "steering", "prose.md");
  put(rulesPath(w.paths), rules);
  assert.equal(syncProseFile(w.writer, w.paths, file), true);
  const first = readFileSync(file, "utf8");
  assert.match(first, /Read the prose reference\./);
  assert.equal(syncProseFile(w.writer, w.paths, file), true);
  assert.equal(readFileSync(file, "utf8"), first);
  assert.equal(removeProseFile(w.writer, file, rulesPath(w.paths)), true);
  assert.equal(existsSync(file), false);
  assert.equal(removeProseFile(w.writer, file), true);

  put(file, "My steering.\n");
  assert.equal(syncProseFile(w.writer, w.paths, file), false);
  assert.ok(log.some((line) => line.startsWith("PENDING: Keeping unmanaged instructions")));
  assert.equal(removeProseFile(w.writer, file), false);
  assert.equal(removeProseFile(w.writer, file, rulesPath(w.paths)), false);

  put(file, `Mine above.\n\n${block(rulesPath(w.paths), "x")}`);
  assert.equal(removeProseFile(w.writer, file, rulesPath(w.paths)), false);
  assert.equal(readFileSync(file, "utf8"), "Mine above.\n");
  put(file, block(join(w.root, "other"), "x"));
  assert.equal(removeProseFile(w.writer, file, rulesPath(w.paths)), false);
  put(rulesPath(w.paths), "# no prose\n");
  assert.equal(syncProseFile(w.writer, w.paths, join(w.home, "none.md")), false);
});

test("a directory or a link where the prose file belongs is never touched", { skip: windows }, (t) => {
  const w = world(t);
  captureLog(t);
  put(rulesPath(w.paths), rules);
  const directory = join(w.home, "dir.md");
  mkdirSync(directory, { recursive: true });
  assert.equal(syncProseFile(w.writer, w.paths, directory), false);
  assert.equal(removeProseFile(w.writer, directory), false);
  const link = join(w.home, "link.md");
  put(join(w.root, "real.md"), "real");
  symlinkSync(join(w.root, "real.md"), link);
  assert.equal(syncProseFile(w.writer, w.paths, link), false);
  assert.equal(removeProseFile(w.writer, link), false);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
});

test("the legacy launcher is the python shim under the data folder", (t) => {
  const w = world(t);
  assert.equal(legacyPythonLauncher(w.paths), join(w.data, "bin", windows ? "python.cmd" : "python"));
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  Object.defineProperty(process, "platform", { value: "win32" });
  assert.equal(legacyPythonLauncher(w.paths), join(w.data, "bin", "python.cmd"));
});

test("local notes copy across devices when a rename is refused and fail on any other error", (t) => {
  const w = world(t);
  captureLog(t);
  const old = join(w.repo, "AGENTS.local.md");
  const target = join(w.config, "agentkit", "AGENTS.local.md");
  put(old, "my notes");
  const original = fs.renameSync;
  t.after(() => { fs.renameSync = original; syncBuiltinESMExports(); });
  fs.renameSync = () => { throw Object.assign(new Error("cross-device"), { code: "EXDEV" }); };
  syncBuiltinESMExports();
  localNotes(w.writer, w.paths);
  assert.equal(readFileSync(target, "utf8"), "my notes");
  assert.equal(existsSync(old), false);
  put(old, "again");
  fs.unlinkSync(target);
  fs.renameSync = () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); };
  syncBuiltinESMExports();
  assert.throws(() => localNotes(w.writer, w.paths), /denied/);
});

test("instruction blocks render for each mode and keep the user's text around them", () => {
  const body = "Body.\n\n";
  const wrapped = block("/src/rules.md", body);
  assert.match(wrapped, /^<!-- agentkit:begin from \/src\/rules\.md\. /);
  assert.equal(block("C:\\rules.md", "x").split("\n")[0]?.includes("C:/rules.md"), true);
  assert.equal(renderInstructions(undefined, "/s", "x", "keep"), block("/s", "x"));
  assert.equal(renderInstructions("mine\n", "/s", "x", "replace"), block("/s", "x"));
  assert.equal(renderInstructions("mine\n", "/s", "x", "keep"), undefined);
  assert.equal(renderInstructions("mine\n", "/s", "x", "append"), `mine\n\n${block("/s", "x")}`);
  assert.equal(renderInstructions("  \n", "/s", "x", "append"), block("/s", "x"));
  const existing = `top\n${block("/s", "old")}\nbottom\n`;
  assert.equal(renderInstructions(existing, "/s", "new", "keep"), `top\n${block("/s", "new")}\nbottom\n`);
  assert.equal(renderInstructions(`top\n${block("/s", "old")}`, "/s", "new", "keep"), `top\n${block("/s", "new")}`);
  assert.equal(renderInstructions("<!-- agentkit:begin never closed", "/s", "x", "append"), `<!-- agentkit:begin never closed\n\n${block("/s", "x")}`);
});

test("stripping removes the block, joins what is left and reports a file with no block", () => {
  assert.equal(stripInstructions("mine"), undefined);
  assert.equal(stripInstructions(block("/s", "x")), "");
  assert.equal(stripInstructions(`top\n${block("/s", "x")}\nbottom\n`), "top\n\nbottom\n");
  assert.equal(stripInstructions(`top\n${block("/s", "x")}`), "top\n");
});

test("foreign instructions are real files without our block", { skip: windows }, (t) => {
  const w = world(t);
  const file = join(w.home, "AGENTS.md");
  assert.equal(foreignInstructions(file), false);
  put(file, "mine");
  assert.equal(foreignInstructions(file, w.writer, w.home), true);
  put(file, block("/s", "x"));
  assert.equal(foreignInstructions(file), false);
  const directory = join(w.home, "folder");
  mkdirSync(directory);
  assert.equal(foreignInstructions(directory), false);
  const link = join(w.home, "link.md");
  symlinkSync(file, link);
  assert.equal(foreignInstructions(link), false);
  assert.throws(() => foreignInstructions(file, w.writer, join(w.root, "elsewhere")), /outside its configured root/);
});

test("syncing instructions writes, updates, keeps and refuses as the mode and the file require", { skip: windows }, (t) => {
  const w = world(t);
  const log = captureLog(t);
  const file = join(w.home, ".codex", "AGENTS.md");
  const source = join(w.repo, "instructions", "global.md");
  put(source, "Shared.\n");
  syncInstructions(w.writer, file, source, "Shared.\n", "keep", source, w.tools.codex);
  assert.equal(readFileSync(file, "utf8"), block(source, "Shared.\n"));
  syncInstructions(w.writer, file, source, "Changed.\n", "keep", source, w.tools.codex);
  assert.equal(readFileSync(file, "utf8"), block(source, "Changed.\n"));

  put(file, "mine\n");
  syncInstructions(w.writer, file, source, "x", "keep");
  assert.ok(log.some((line) => line.startsWith("Keep your ")));
  assert.equal(readFileSync(file, "utf8"), "mine\n");
  syncInstructions(w.writer, file, source, "x", "append");
  assert.equal(readFileSync(file, "utf8"), `mine\n\n${block(source, "x")}`);

  const external = join(w.root, "theirs.md");
  put(external, "theirs");
  const link = join(w.home, "link.md");
  symlinkSync(external, link);
  syncInstructions(w.writer, link, source, "x", "append");
  assert.ok(log.some((line) => line.includes("is a symlink you manage")));
  assert.equal(readFileSync(external, "utf8"), "theirs");
});

test("an old symlink to the rules becomes an owned block, in a dry run too", { skip: windows }, (t) => {
  const w = world(t);
  const log = captureLog(t);
  const source = join(w.repo, "instructions", "global.md");
  put(source, "Shared.\n");
  const file = join(w.home, ".codex", "AGENTS.md");
  mkdirSync(join(w.home, ".codex"), { recursive: true });
  symlinkSync(source, file);
  const dry = new InstallerFiles(w.home, w.repo, w.state, w.data, true);
  syncInstructions(dry, file, source, "Shared.\n", "keep", source);
  assert.ok(log.includes(`Update ${file}`));
  assert.equal(lstatSync(file).isSymbolicLink(), true);
  syncInstructions(w.writer, file, source, "Shared.\n", "keep", source);
  assert.equal(lstatSync(file).isSymbolicLink(), false);
  assert.equal(readFileSync(file, "utf8"), block(source, "Shared.\n"));
});

test("removing instructions drops our block, our old link and only those", { skip: windows }, (t) => {
  const w = world(t);
  captureLog(t);
  const source = join(w.repo, "instructions", "global.md");
  put(source, "Shared.\n");
  const file = join(w.home, "AGENTS.md");
  removeInstructions(w.writer, file, source);
  put(file, `mine\n${block(source, "x")}`);
  removeInstructions(w.writer, file, source);
  assert.equal(readFileSync(file, "utf8"), "mine\n");
  put(file, block(source, "x"));
  removeInstructions(w.writer, file, source);
  assert.equal(existsSync(file), false);
  put(file, "mine only\n");
  removeInstructions(w.writer, file, source);
  assert.equal(readFileSync(file, "utf8"), "mine only\n");

  const link = join(w.home, "old-link.md");
  symlinkSync(source, link);
  removeInstructions(w.writer, link, source);
  assert.equal(existsSync(link), false);
  const foreign = join(w.home, "foreign-link.md");
  put(join(w.root, "theirs.md"), "x");
  symlinkSync(join(w.root, "theirs.md"), foreign);
  removeInstructions(w.writer, foreign, source);
  assert.equal(lstatSync(foreign).isSymbolicLink(), true);
});

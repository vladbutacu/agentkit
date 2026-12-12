import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  chooseDream, chooseInstructionModes, detectTools, DREAM_TIME, keptInstructionFiles, loadManifest, persistDream,
  persistInstructionModes, persistPluginSelection, requestedPlugins, savedDream, selectPlugins, storedSelection,
  validateDream, validateManifest, type Manifest,
} from "../../src/installer/choices.mts";
import { InstallerFiles, InvalidJsonContentError } from "../../src/installer/files.mts";
import { block } from "../../src/installer/instructions.mts";
import { captureLog, put, world } from "./host-unit-fixture.mts";

const windows = process.platform === "win32";
const repository = "https://example.test/owner/plugin.git";
const manifest: Manifest = { alpha: { repository, description: "first" }, beta: { repository } };
const json = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;

function prompter(answers: string[]) {
  const asked: string[] = [];
  return { asked, prompt: async (question: string) => { asked.push(question); return answers.shift() ?? ""; } };
}

test("a valid manifest keeps every supported field and skips the schema key", () => {
  const entry = {
    repository, ref: "v1.2.3", marketplace: "market", skills: "skills/x", opencode: "plugins/oc", cli: true, description: "d", unused: undefined,
  };
  delete (entry as Record<string, unknown>).unused;
  assert.deepEqual(validateManifest({ $schema: "x", "my-plugin": entry, other: { repository, ref: null } }), {
    "my-plugin": entry, other: { repository },
  });
});

test("a manifest is rejected with the exact field that is wrong", () => {
  const bad = (value: unknown, message: RegExp) => assert.throws(() => validateManifest(value), message);
  bad(null, /must be a JSON object/);
  bad([], /must be a JSON object/);
  bad({ $schema: 3 }, /\$schema must be a string/);
  bad({ "Bad Name": {} }, /Invalid plugin name in manifest: Bad Name/);
  bad({ ok: "x" }, /Manifest entry must be an object: ok/);
  bad({ ok: { repository, zeta: 1, alpha: 2 } }, /Unknown manifest fields for ok: alpha, zeta/);
  bad({ ok: {} }, /Invalid repository URL for ok: undefined/);
  bad({ ok: { repository: "http://example.test/x.git" } }, /Invalid repository URL/);
  bad({ ok: { repository: "https://example.test/x" } }, /Invalid repository URL/);
  bad({ ok: { repository, ref: 4 } }, /Invalid ref for ok: 4/);
  bad({ ok: { repository, ref: "-x" } }, /Invalid ref for ok/);
  bad({ ok: { repository, ref: "a b" } }, /Invalid ref for ok/);
  bad({ ok: { repository, marketplace: 3 } }, /Invalid marketplace for ok/);
  bad({ ok: { repository, marketplace: "Up" } }, /Invalid marketplace for ok/);
  for (const path of [3, "", "/abs", "a\\b", "a:b", "a\nb", "a/../b", "a\0b"]) {
    bad({ ok: { repository, skills: path } }, /Invalid skills path for ok/);
    bad({ ok: { repository, opencode: path } }, /Invalid opencode path for ok/);
  }
  bad({ ok: { repository, cli: "yes" } }, /Invalid cli for ok/);
  bad({ ok: { repository, description: 3 } }, /Invalid description for ok/);
});

test("the shipped manifest is joined by the built-in Obsidian feature", (t) => {
  const w = world(t);
  put(join(w.repo, "hooks", "runtime", "plugins", "manifest.json"), JSON.stringify({ alpha: { repository } }));
  const loaded = loadManifest(w.paths);
  assert.deepEqual(Object.keys(loaded), ["alpha", "obsidian"]);
  assert.match(loaded.obsidian?.description ?? "", /Obsidian/);
});

test("a saved plugin selection is read leniently unless the caller needs it exact", (t) => {
  const w = world(t);
  const file = join(w.state, "plugins.json");
  assert.equal(storedSelection(w.state), undefined);
  put(file, JSON.stringify({ selected: ["a"], offered: ["a", "b"] }));
  assert.deepEqual(storedSelection(w.state), { selected: new Set(["a"]), offered: new Set(["a", "b"]) });
  put(file, JSON.stringify({ selected: ["a"] }));
  assert.deepEqual(storedSelection(w.state, true), { selected: new Set(["a"]), offered: new Set(["a"]) });
  put(file, "{ broken");
  assert.equal(storedSelection(w.state), undefined);
  assert.throws(() => storedSelection(w.state, true), InvalidJsonContentError);
  put(file, JSON.stringify({ selected: "a", offered: 3 }));
  assert.deepEqual(storedSelection(w.state), { selected: new Set(), offered: new Set() });
  assert.throws(() => storedSelection(w.state, true), /Invalid saved plugin selection/);
  put(file, JSON.stringify({ selected: ["a"], offered: "x" }));
  assert.throws(() => storedSelection(w.state, true), /Invalid saved plugin selection/);
});

test("a saved selection that is not a regular file is refused only when exact", { skip: windows }, (t) => {
  const w = world(t);
  mkdirSync(w.state, { recursive: true });
  put(join(w.root, "real.json"), "{}");
  symlinkSync(join(w.root, "real.json"), join(w.state, "plugins.json"));
  assert.throws(() => storedSelection(w.state, true), /Invalid saved plugin selection/);
  assert.deepEqual(storedSelection(w.state), { selected: new Set(), offered: new Set() });
});

test("requested plugins accept names, all and none and list what is available otherwise", () => {
  assert.deepEqual(requestedPlugins(manifest, "all"), new Set(["alpha", "beta"]));
  assert.deepEqual(requestedPlugins(manifest, "none"), new Set());
  assert.deepEqual(requestedPlugins(manifest, " alpha , ,beta"), new Set(["alpha", "beta"]));
  assert.throws(() => requestedPlugins(manifest, "alpha,zeta,eta"), /Unknown plugins: eta, zeta\. Available: alpha \(first\), beta \(no description\)/);
  assert.throws(() => requestedPlugins(manifest, "all,alpha"), /Unknown plugins: all/);
});

test("plugin selection honours the request, the saved choice and the questions still to ask", async (t) => {
  const w = world(t);
  const validated: string[][] = [];
  const validate = (plugins: ReadonlySet<string>) => { validated.push([...plugins].sort()); };
  assert.deepEqual(await selectPlugins(manifest, "beta", w.writer, undefined, undefined, validate), {
    selected: new Set(["beta"]), preference: { selected: ["beta"], offered: ["alpha", "beta"] },
  });
  assert.deepEqual(await selectPlugins(manifest, undefined, w.writer, undefined, "core", validate), {
    selected: new Set(), preference: { selected: [], offered: [] },
  });

  put(join(w.state, "plugins.json"), JSON.stringify({ selected: ["alpha", "gone"], offered: ["alpha", "beta", "gone"] }));
  assert.deepEqual(await selectPlugins(manifest, undefined, w.writer, undefined, undefined, validate), { selected: new Set(["alpha"]) });
  assert.deepEqual(await selectPlugins(manifest, undefined, w.writer, undefined, "core"), { selected: new Set(["alpha"]) });
  assert.deepEqual(validated, [["beta"], [], ["alpha"]]);

  put(join(w.state, "plugins.json"), JSON.stringify({ selected: ["alpha"], offered: ["alpha"] }));
  assert.deepEqual(await selectPlugins(manifest, undefined, w.writer, undefined, "saved"), { selected: new Set(["alpha"]) });
});

test("new plugins are asked about, with a default yes, or the caller is told what to choose", async (t) => {
  const w = world(t);
  const log = captureLog(t);
  const { asked, prompt } = prompter(["", "n"]);
  assert.deepEqual(await selectPlugins(manifest, undefined, w.writer, prompt), {
    selected: new Set(["alpha"]), preference: { selected: ["alpha"], offered: ["alpha", "beta"] },
  });
  assert.match(asked[0] ?? "", /alpha \(first\) \[Y\/n\]/);
  assert.match(asked[1] ?? "", /beta \(\) \[Y\/n\]/);
  assert.ok(log.includes("Select the plugins and features to install:"));
  const yes = prompter(["No", "YES"]);
  const answered = await selectPlugins(manifest, undefined, w.writer, yes.prompt);
  assert.deepEqual(answered.selected, new Set(["beta"]));

  await assert.rejects(selectPlugins(manifest, undefined, w.writer), /Choose the plugins and features to install\. Available: alpha \(first\), beta \(no description\)/);
  put(join(w.state, "plugins.json"), JSON.stringify({ selected: ["alpha"], offered: ["alpha"] }));
  await assert.rejects(selectPlugins(manifest, undefined, w.writer),
    /New plugins to choose: beta \(no description\)\. Ask the user, then rerun with --plugins alpha,beta to add them, or --plugins alpha to skip them/);
  put(join(w.state, "plugins.json"), JSON.stringify({ selected: [], offered: ["alpha"] }));
  await assert.rejects(selectPlugins(manifest, undefined, w.writer), /or --plugins none to skip them/);
});

test("the plugin selection is saved with everything ever offered", (t) => {
  const w = world(t);
  persistPluginSelection(w.writer, manifest, new Set(["beta"]));
  assert.deepEqual(json(join(w.state, "plugins.json")), { selected: ["beta"], offered: ["alpha", "beta"] });
  persistPluginSelection(w.writer, { gamma: { repository } }, new Set(["alpha", "beta"]), ["gamma"]);
  assert.deepEqual(json(join(w.state, "plugins.json")), { selected: ["alpha", "beta"], offered: ["alpha", "beta", "gamma"] });
});

test("kept instruction files are the saved list, or none", (t) => {
  const w = world(t);
  assert.deepEqual(keptInstructionFiles(w.state), new Set());
  put(join(w.state, "instructions.json"), JSON.stringify({ keep: ["/a", "/b"] }));
  assert.deepEqual(keptInstructionFiles(w.state), new Set(["/a", "/b"]));
  put(join(w.state, "instructions.json"), JSON.stringify({ keep: [1] }));
  assert.deepEqual(keptInstructionFiles(w.state), new Set());
});

test("instruction modes are asked only for files the user already wrote", async (t) => {
  const w = world(t);
  const log = captureLog(t);
  const mine = join(w.home, "mine.md");
  const kept = join(w.home, "kept.md");
  const ours = join(w.home, "ours.md");
  const missing = join(w.home, "missing.md");
  put(mine, "my text");
  put(kept, "kept text");
  put(ours, block("/s", "x"));
  const paths = [mine, kept, ours, missing];
  assert.deepEqual(await chooseInstructionModes(paths, "append", w.writer), new Map([[mine, "append"], [kept, "append"]]));
  put(join(w.state, "instructions.json"), JSON.stringify({ keep: [kept] }));
  await assert.rejects(chooseInstructionModes(paths, undefined, w.writer), /already holds your own instructions\. Ask the user, then rerun with --instructions keep/);
  for (const [answer, mode] of [["", "keep"], ["Append", "append"], [" replace ", "replace"]] as const) {
    const { asked, prompt } = prompter([answer]);
    assert.deepEqual(await chooseInstructionModes(paths, undefined, w.writer, prompt, () => undefined),
      new Map([[mine, mode], [kept, "keep"]]));
    assert.equal(asked.length, 1);
  }
  assert.ok(log.some((line) => line.startsWith(`WARNING: ${mine} already holds your own instructions.`)));
  await assert.rejects(chooseInstructionModes(paths, undefined, w.writer, prompter(["merge"]).prompt), /Unknown choice for .*: merge/);
  assert.deepEqual(await chooseInstructionModes([mine], "keep", w.writer, undefined, () => w.home), new Map([[mine, "keep"]]));
  await assert.rejects(chooseInstructionModes([mine], "keep", w.writer, undefined, () => join(w.root, "elsewhere")), /outside its configured root/);
});

test("instruction choices are remembered, with keep sticking and anything else clearing it", (t) => {
  const w = world(t);
  const file = join(w.state, "instructions.json");
  persistInstructionModes(w.writer, new Map());
  assert.equal(existsSync(file), false);
  persistInstructionModes(new InstallerFiles(w.home, w.repo, w.state, w.data, true), new Map([["/a", "keep"]]));
  assert.equal(existsSync(file), false);
  persistInstructionModes(w.writer, new Map([["/b", "keep"], ["/a", "keep"]]));
  assert.deepEqual(json(file), { keep: ["/a", "/b"] });
  persistInstructionModes(w.writer, new Map([["/a", "append"], ["/c", "replace"]]));
  assert.deepEqual(json(file), { keep: ["/b"] });
});

test("a dream is validated against what is installed and what was asked", () => {
  const found = { codex: "/bin/codex", claude: "/bin/claude" };
  assert.deepEqual(validateDream({ runner: "none" }, found), { runner: "none" });
  for (const extra of [{ model: "m" }, { time: "04:00" }, { command: "x" }]) {
    assert.throws(() => validateDream({ runner: "none", ...extra }, found), /--dream none cannot be combined/);
  }
  assert.deepEqual(validateDream({ runner: "codex" }, found), { runner: "codex", model: null, time: DREAM_TIME });
  assert.deepEqual(validateDream({ runner: "codex", model: "default", time: "23:59" }, found), { runner: "codex", model: null, time: "23:59" });
  assert.deepEqual(validateDream({ runner: "claude", model: "opus", time: "00:00" }, found), { runner: "claude", model: "opus", time: "00:00" });
  assert.deepEqual(validateDream({ runner: "command", command: "agent {prompt}" }, found), { runner: "command", command: "agent {prompt}", time: DREAM_TIME });
  assert.throws(() => validateDream({ runner: "codex", time: "24:00" }, found), /Dream time must be HH:MM in 24-hour time: 24:00/);
  assert.throws(() => validateDream({ runner: "codex", time: "3:00" }, found), /Dream time must be HH:MM/);
  assert.throws(() => validateDream({ runner: "command", model: "m", command: "x" }, found), /cannot be combined with --dream-model/);
  assert.throws(() => validateDream({ runner: "command" }, found), /needs the command itself/);
  assert.throws(() => validateDream({ runner: "codex", command: "x" }, found), /--dream-command requires --dream command/);
  assert.throws(() => validateDream({ runner: "gemini" }, found), /No gemini agent CLI found on this machine\. Ask the user .* Found here: claude, codex\. Rerun with --dream claude/);
  assert.throws(() => validateDream({}, {}), /No None agent CLI found .* none of the supported agent CLIs\. Rerun with --dream <cli>/);
  assert.throws(() => validateDream({ runner: null }, {}), /No None agent CLI found/);
});

test("a saved dream is validated again, and a damaged one is reported", (t) => {
  const w = world(t);
  const found = { codex: "/bin/codex" };
  assert.equal(savedDream(w.state, found), undefined);
  put(join(w.state, "dream.json"), JSON.stringify({ runner: "codex", model: "m", time: "05:30" }));
  assert.deepEqual(savedDream(w.state, found), { runner: "codex", model: "m", time: "05:30" });
  put(join(w.state, "dream.json"), JSON.stringify({ runner: "command", command: "x", model: null }));
  assert.deepEqual(savedDream(w.state, found), { runner: "command", command: "x", time: DREAM_TIME });
  put(join(w.state, "dream.json"), JSON.stringify({ runner: "none" }));
  assert.deepEqual(savedDream(w.state, found), { runner: "none" });
  put(join(w.state, "dream.json"), JSON.stringify({ runner: 3 }));
  assert.throws(() => savedDream(w.state, found), /Invalid saved dream selection/);
  put(join(w.state, "dream.json"), JSON.stringify({ runner: "codex", time: 5 }));
  assert.throws(() => savedDream(w.state, found), /Invalid saved dream selection/);
  put(join(w.state, "dream.json"), JSON.stringify({ model: "m" }));
  assert.throws(() => savedDream(w.state, found), /Invalid saved dream selection/);
});

test("the dream is taken from the request, then the saved choice, then the questions", async (t) => {
  const w = world(t);
  const found = { codex: "/bin/codex" };
  assert.deepEqual(await chooseDream({ runner: "codex", time: "01:00" }, found, w.writer), { runner: "codex", model: null, time: "01:00" });
  await assert.rejects(chooseDream(undefined, found, w.writer), /Ask the user how the nightly vault dream runs/);
  put(join(w.state, "dream.json"), JSON.stringify({ runner: "codex", time: "02:00" }));
  assert.deepEqual(await chooseDream(undefined, found, w.writer), { runner: "codex", model: null, time: "02:00" });
  assert.deepEqual(await chooseDream({ runner: "none" }, found, w.writer), { runner: "none" });

  const none = new InstallerFiles(w.home, w.repo, join(w.root, "fresh-state"), w.data);
  const asks = prompter(["", ]);
  assert.deepEqual(await chooseDream(undefined, found, none, asks.prompt), { runner: "none" });
  assert.match(asks.asked[0] ?? "", /\[codex\/command\/none\] \(none\)/);
  const agent = prompter(["CODEX", " gpt-x ", ""]);
  assert.deepEqual(await chooseDream(undefined, found, none, agent.prompt), { runner: "codex", model: "gpt-x", time: DREAM_TIME });
  const blank = prompter(["codex", "", "06:15"]);
  assert.deepEqual(await chooseDream(undefined, found, none, blank.prompt), { runner: "codex", model: null, time: "06:15" });
  const command = prompter(["command", " my-agent {prompt} ", "07:00"]);
  assert.deepEqual(await chooseDream(undefined, found, none, command.prompt), { runner: "command", command: "my-agent {prompt}", time: "07:00" });
});

test("the dream choice is saved and tools are detected from the profile folders", (t) => {
  const w = world(t);
  persistDream(w.writer, { runner: "codex", model: null, time: "03:00" });
  assert.deepEqual(json(join(w.state, "dream.json")), { runner: "codex", model: null, time: "03:00" });
  const before = process.env.PATH;
  t.after(() => { process.env.PATH = before; });
  process.env.PATH = join(w.root, "empty");
  mkdirSync(w.tools.codex, { recursive: true });
  assert.ok(detectTools(w.paths).has("codex"));
});

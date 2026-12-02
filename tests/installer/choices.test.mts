import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type * as choicesModule from "../../src/installer/choices.mts";
import type * as filesModule from "../../src/installer/files.mts";
import type * as instructionsModule from "../../src/installer/instructions.mts";
import type * as pathsModule from "../../src/installer/paths.mts";
import type * as wizardModule from "../../src/installer/wizard.mts";
import * as kiroInstallationSource from "../../src/installer/hosts/kiro/installation.mts";

const { chooseDream, chooseInstructionModes, detectTools, loadManifest, persistDream, persistInstructionModes,
  persistPluginSelection, selectPlugins, validateDream, validateManifest } =
  await import(new URL("../../.typescript-build/src/installer/choices.mjs", import.meta.url).href) as typeof choicesModule;
const { InstallerFiles, InvalidJsonContentError, readJson } =
  await import(new URL("../../.typescript-build/src/installer/files.mjs", import.meta.url).href) as typeof filesModule;
const { block } = await import(new URL("../../.typescript-build/src/installer/instructions.mjs", import.meta.url).href) as typeof instructionsModule;
const { installPaths } = await import(new URL("../../.typescript-build/src/installer/paths.mjs", import.meta.url).href) as typeof pathsModule;
const { nextStep } = await import(new URL("../../.typescript-build/src/installer/wizard.mjs", import.meta.url).href) as typeof wizardModule;

const runners = { codex: "/bin/codex", claude: "/bin/claude" };
const manifest = { legacy: { description: "previous plugin" }, obsidian: { description: "vault" } };

test("Kiro installer source resolves its TypeScript sibling imports", () => {
  assert.equal(typeof kiroInstallationSource.installKiro, "function");
});

function fixture(t: { after(callback: () => void): void }) {
  const home = mkdtempSync(join(tmpdir(), "agentkit choices "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const state = join(home, "state");
  const files = new InstallerFiles(home, home, state, join(home, "data"));
  const paths = { ...installPaths(home), home, state };
  const save = (file: string, value: unknown) => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, file), JSON.stringify(value));
  };
  return { home, paths, files, save };
}

test("validates manifest names, repositories, refs and field types", () => {
  const repository = "https://example.com/source.git";
  const schema = JSON.parse(readFileSync(new URL("../../hooks/runtime/plugins/manifest.schema.json", import.meta.url), "utf8")) as {
    description: string;
    $defs: { plugin: { properties: { repository: { pattern: string } } } };
  };
  assert.match(schema.description, /~\/\.local\/share\/agentkit\/plugins\/\<name\>/);
  assert.match(schema.description, /\$XDG_DATA_HOME\/agentkit\/plugins\/\<name\>/);
  const repositoryPattern = new RegExp(schema.$defs.plugin.properties.repository.pattern);
  for (const candidate of [repository, "https://host with space/source.git"]) {
    const runtimeAccepts = (() => {
      try { validateManifest({ example: { repository: candidate } }); return true; }
      catch { return false; }
    })();
    assert.equal(repositoryPattern.test(candidate), runtimeAccepts, candidate);
  }
  assert.deepEqual(validateManifest({ $schema: "manifest.schema.json", example: { repository, ref: "v2.1.0" } }),
    { example: { repository, ref: "v2.1.0" } });
  assert.throws(() => validateManifest({ $schema: 42, example: { repository } }), /\$schema must be a string/);
  assert.deepEqual(validateManifest({ example: { repository, ref: null } }), { example: { repository } });
  assert.throws(() => validateManifest({ Bad: { repository } }), /Invalid plugin name/);
  assert.throws(() => validateManifest({ provider: { repository: "git@example.com/source.git" } }), /Invalid repository/);
  for (const ref of ["has spaces", "-option", "", 2]) {
    assert.throws(() => validateManifest({ example: { repository, ref } }), /Invalid ref/);
  }
  assert.throws(() => validateManifest({ example: { repository, unknown: true } }), /Unknown manifest fields/);
  assert.throws(() => validateManifest({ example: { repository, cli: "yes" } }), /Invalid cli/);
  for (const field of ["skills", "opencode"] as const) {
    for (const path of ["../outside", "nested/../outside", "nested\\outside", "nested:outside", ""]) {
      assert.throws(() => validateManifest({ example: { repository, [field]: path } }), new RegExp(`Invalid ${field} path`));
    }
  }
});

test("asks only about new plugins and keeps stored choices without a terminal", async (t) => {
  const { paths, files, save } = fixture(t);
  await assert.rejects(selectPlugins(manifest, undefined, files), /Choose the plugins/);
  await assert.rejects(selectPlugins(manifest, "other", files), /Unknown plugins/);
  assert.equal(existsSync(join(paths.state, "plugins.json")), false);
  save("plugins.json", { selected: ["legacy"] });
  const savedBeforePrompt = readFileSync(join(paths.state, "plugins.json"), "utf8");
  const question = await nextStep(paths, manifest, { tools: "claude", delivery: "links", autoUpdate: false }, [], runners);
  assert.equal(question.step, "plugins");
  assert.deepEqual(question.step === "plugins" && question.options.map(({ value }) => value), ["obsidian"]);
  await assert.rejects(selectPlugins(manifest, undefined, files), /--plugins legacy,obsidian/);
  const asked: string[] = [];
  const prompted = await selectPlugins(manifest, undefined, files, async (prompt) => {
    asked.push(prompt);
    return "n";
  });
  assert.deepEqual(prompted.selected, new Set(["legacy"]));
  assert.deepEqual(prompted.preference, { selected: ["legacy"], offered: ["legacy", "obsidian"] });
  assert.equal(asked.length, 1);
  assert.match(asked[0] ?? "", /obsidian/);
  assert.equal(readFileSync(join(paths.state, "plugins.json"), "utf8"), savedBeforePrompt);
  persistPluginSelection(files, manifest, prompted.selected);
  assert.deepEqual((await selectPlugins(manifest, undefined, files)).selected, new Set(["legacy"]));
  assert.deepEqual(JSON.parse(readFileSync(join(paths.state, "plugins.json"), "utf8")),
    { selected: ["legacy"], offered: ["legacy", "obsidian"] });
});

test("an explicit plugin selection replaces malformed state outside home", async (t) => {
  const { files, paths } = fixture(t);
  const state = mkdtempSync(join(tmpdir(), "agentkit external state "));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const path = join(state, "plugins.json");
  writeFileSync(path, "invalid JSON");
  const external = new InstallerFiles(files.home, files.repo, state, files.data);
  assert.throws(() => loadManifest({ ...paths, repo: files.home }), /manifest\.json/);
  await assert.rejects(selectPlugins(manifest, undefined, external), /Choose the plugins/);
  assert.deepEqual((await selectPlugins(manifest, "obsidian", external)).selected, new Set(["obsidian"]));
  assert.deepEqual((await selectPlugins(manifest, "none", external)).selected, new Set());
  persistPluginSelection(external, manifest, new Set());
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { selected: [], offered: ["legacy", "obsidian"] });
});

test("malformed installer JSON reports the file path and parser cause", (t) => {
  const { paths } = fixture(t);
  mkdirSync(paths.state, { recursive: true });
  const path = join(paths.state, "plugins.json");
  writeFileSync(path, "{");
  assert.throws(() => readJson(path), (error) => error instanceof InvalidJsonContentError &&
    error.message.includes(path) && error.cause instanceof SyntaxError);
  writeFileSync(path, "[]");
  assert.throws(() => readJson(path), (error) => error instanceof InvalidJsonContentError &&
    error.message.includes(path) && error.cause instanceof TypeError);
  assert.deepEqual(readJson(join(paths.state, "missing.json")), {});
  rmSync(path);
  mkdirSync(path);
  assert.throws(() => readJson(path), (error) => !(error instanceof InvalidJsonContentError) &&
    typeof error === "object" && error !== null && "code" in error && error.code === "EISDIR");
});

test("saving a choice refuses to overwrite symlinked installer state", { skip: process.platform === "win32" }, async (t) => {
  const { files, home } = fixture(t);
  const target = join(home, "unrelated.json");
  writeFileSync(target, "{}");
  mkdirSync(files.state);
  symlinkSync(target, join(files.state, "plugins.json"));
  const selection = await selectPlugins(manifest, "none", files);
  assert.throws(() => persistPluginSelection(files, manifest, selection.selected), /symlinked installer state/);
  assert.equal(readFileSync(target, "utf8"), "{}");
});

test("wizard asks for dream tool, model, time and foreign instructions, with no executable paths", async (t) => {
  const { paths, save } = fixture(t);
  const base = { tools: "claude", delivery: "links" as const, autoUpdate: false };
  const answers = { ...base, plugins: "obsidian" };
  const question = await nextStep(paths, manifest, answers, [], runners);
  assert.equal(question.step, "dream_tool");
  assert.deepEqual(question.step === "dream_tool" && question.options.map((option) => option.value), ["claude", "codex", "none"]);
  assert.doesNotMatch(JSON.stringify(question), /\/bin\//);
  assert.equal((await nextStep(paths, manifest, { ...answers, dream: { runner: "codex" } }, [], runners)).step, "dream_model");
  assert.equal((await nextStep(paths, manifest, { ...answers, dream: { runner: "codex", model: "default" } }, [], runners)).step, "dream_time");
  const dream = { runner: "codex", model: "default", time: "03:00" };
  const foreign = [join(paths.home, "CLAUDE.md")];
  assert.equal((await nextStep(paths, manifest, { ...answers, dream }, foreign, runners)).step, "instructions");
  const flags = ["--plugins", "obsidian", "--tools", "claude", "--delivery", "links", "--no-auto-update",
    "--dream", "codex", "--dream-model", "default", "--dream-time", "03:00"];
  assert.deepEqual(await nextStep(paths, manifest, { ...answers, dream, instructions: "keep" }, foreign, runners),
    { step: "done", run_with: [...flags, "--instructions", "keep"] });
  save("dream.json", { runner: "none" });
  save("instructions.json", { keep: foreign });
  assert.deepEqual(await nextStep(paths, manifest, answers, foreign, runners),
    { step: "done", run_with: ["--plugins", "obsidian", "--tools", "claude", "--delivery", "links", "--no-auto-update"] });
  assert.deepEqual(await nextStep(paths, manifest, { ...answers, dream, instructions: "append" }, foreign, runners),
    { step: "done", run_with: [...flags, "--instructions", "append"] });
  assert.deepEqual(await nextStep(paths, manifest, { ...base, plugins: "none", instructions: "replace" }, [], runners),
    { step: "done", run_with: ["--plugins", "none", "--tools", "claude", "--delivery", "links", "--no-auto-update", "--instructions", "replace"] });
});

test("wizard validates saved dream state and lets an explicit dream replace it", async (t) => {
  const { paths, save } = fixture(t);
  const answers = { tools: "claude", delivery: "links" as const, autoUpdate: false, plugins: "obsidian",
    instructions: "keep" as const };
  save("dream.json", { time: "03:00" });
  await assert.rejects(nextStep(paths, manifest, answers, [], runners), /Invalid saved dream selection/);
  const result = await nextStep(paths, manifest, { ...answers, dream: { runner: "codex", model: "default", time: "03:00" } }, [], runners);
  assert.equal(result.step, "done");
});

test("instruction choices remember keep, ask only about foreign files and support dry runs", async (t) => {
  const { home, files, paths } = fixture(t);
  const mine = join(home, "AGENTS.md");
  const ours = join(home, "CLAUDE.md");
  writeFileSync(mine, "My rules");
  writeFileSync(ours, block(ours, "Agentkit rules"));
  const inputs = [mine, ours, join(home, "missing.md")];
  await assert.rejects(chooseInstructionModes(inputs, undefined, files), /--instructions append/);
  const dry = new InstallerFiles(home, home, paths.state, paths.data, true);
  assert.deepEqual(await chooseInstructionModes(inputs, "keep", dry), new Map([[mine, "keep"]]));
  assert.equal(existsSync(join(paths.state, "instructions.json")), false);
  const kept = await chooseInstructionModes(inputs, undefined, files, async () => "");
  assert.deepEqual(kept, new Map([[mine, "keep"]]));
  persistInstructionModes(files, kept);
  assert.deepEqual(await chooseInstructionModes(inputs, undefined, files), new Map([[mine, "keep"]]));
  persistInstructionModes(files, await chooseInstructionModes(inputs, "append", files));
  await assert.rejects(chooseInstructionModes(inputs, undefined, files), /--instructions append/);
});

test("dream choices validate time and runner, preserve requested command, and remember the result", async (t) => {
  const { files } = fixture(t);
  assert.throws(() => validateDream({ runner: "codex", time: "3am" }, runners), /Dream time must be/);
  assert.throws(() => validateDream({ runner: "opencode" }, runners), /No opencode agent CLI/);
  assert.throws(() => validateDream({ runner: "command" }, runners), /needs the command itself/);
  assert.throws(() => validateDream({ runner: "none", time: "03:00" }, runners), /cannot be combined/);
  assert.throws(() => validateDream({ runner: "codex", command: "agent" }, runners), /requires --dream command/);
  assert.throws(() => validateDream({ runner: "command", model: "gpt-6-luna", command: "agent" }, runners), /cannot be combined/);
  assert.deepEqual(validateDream({ runner: "codex", model: "default" }, runners),
    { runner: "codex", model: null, time: "03:00" });
  await assert.rejects(chooseDream(undefined, runners, files), /Ask the user how the nightly vault dream runs/);
  const answers = ["command", "my-agent --headless", "04:30"];
  const command = { runner: "command", command: "my-agent --headless", time: "04:30" };
  const selectedDream = await chooseDream(undefined, runners, files, async () => answers.shift() ?? "");
  assert.deepEqual(selectedDream, command);
  persistDream(files, selectedDream);
  assert.deepEqual(await chooseDream(undefined, {}, files), command);
});

test("tool detection distinguishes existing Codex folders, Kiro variants, and inactive Kilo extensions", (t) => {
  const { home, paths } = fixture(t);
  const originalPath = process.env.PATH;
  t.after(() => { if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath; });
  process.env.PATH = "";
  const tools = Object.fromEntries(Object.keys(paths.tools).map((tool) => [tool, join(home, tool)])) as typeof paths.tools;
  mkdirSync(tools.codex);
  mkdirSync(tools["kiro-cli"]);
  mkdirSync(tools.vibe);
  mkdirSync(join(home, ".vscode", "extensions", "kilocode.kilo-code-1"), { recursive: true });
  assert.deepEqual(detectTools({ ...paths, tools, config: join(home, "config") }, []), new Set(["codex", "kilo", "vibe"]));
});

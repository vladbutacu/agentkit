import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { Manifest } from "../../src/installer/choices.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { nextStep, type WizardAnswers } from "../../src/installer/wizard.mts";
import { fakeCodex } from "./fake-codex.mts";

const manifest: Manifest = { obsidian: { description: "vault" }, extra: { description: "more" } };
const runners = { codex: "/bin/codex", claude: "/bin/claude" };

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agentkit wizard ")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const paths = { ...installPaths(join(home, "repo")), home, state: join(home, "state") };
  mkdirSync(paths.state, { recursive: true });
  const save = (name: string, value: unknown) => writeFileSync(join(paths.state, name), typeof value === "string" ? value : JSON.stringify(value));
  return { home, paths, save };
}

const base: WizardAnswers = { tools: "claude", delivery: "links", plugins: "none", autoUpdate: false, instructions: "keep" };
const flags = ["--plugins", "none", "--tools", "claude", "--delivery", "links", "--no-auto-update", "--instructions", "keep"];

test("setup asks for the tools first and marks the detected ones", async (t) => {
  const { paths } = fixture(t);
  const step = await nextStep(paths, manifest, {}, [], runners, new Set(["codex"]));
  assert.equal(step.step, "tools");
  assert.ok(step.step === "tools" && step.multiple && step.free_text);
  assert.ok(step.step === "tools" && step.options.some((option) => option.label === "codex (detected)"));
  assert.ok(step.step === "tools" && step.options.some((option) => option.label === "claude"));
  const all = await nextStep(paths, manifest, { tools: null }, [], runners);
  assert.ok(all.step === "tools" && all.options.every((option) => option.label.endsWith("(detected)")));
  const delivery = await nextStep(paths, manifest, { tools: "claude" }, [], runners);
  assert.equal(delivery.step, "delivery");
  assert.deepEqual(delivery.step === "delivery" && delivery.options.map((option) => option.value), ["links", "native"]);
});

test("setup offers only plugins that were never offered, unless a refresh keeps the saved choice", async (t) => {
  const { paths, save } = fixture(t);
  const answers: WizardAnswers = { ...base, plugins: undefined };
  const bare = await nextStep(paths, { plain: {} as Manifest[string] }, answers, [], runners);
  assert.deepEqual(bare.step === "plugins" && bare.options, [{ value: "plain", label: "" }]);
  const ask = await nextStep(paths, manifest, answers, [], runners);
  assert.equal(ask.step, "plugins");
  assert.deepEqual(ask.step === "plugins" && ask.options.map((option) => option.value), ["extra", "obsidian"]);
  assert.deepEqual(ask.step === "plugins" && ask.options.map((option) => option.label), ["more", "vault"]);
  save("plugins.json", { selected: ["extra"], offered: ["extra"] });
  const partial = await nextStep(paths, manifest, answers, [], runners);
  assert.deepEqual(partial.step === "plugins" && partial.options.map((option) => option.value), ["obsidian"]);
  // A refresh with a saved choice does not ask again.
  const refreshed = await nextStep(paths, manifest, { ...answers, refreshNative: true }, [], runners);
  assert.deepEqual(refreshed, { step: "done", run_with: ["--tools", "claude", "--delivery", "links", "--refresh-native", "--no-auto-update", "--instructions", "keep"] });
  rmSync(join(paths.state, "plugins.json"));
  assert.equal((await nextStep(paths, manifest, { ...answers, refreshNative: true }, [], runners)).step, "plugins");
  save("plugins.json", { selected: ["extra"], offered: ["extra", "obsidian"] });
  assert.equal((await nextStep(paths, manifest, answers, [], runners)).step, "done");
  await assert.rejects(nextStep(paths, manifest, { ...base, plugins: "missing" }, [], runners), /Unknown plugins: missing/);
});

test("setup decides on automatic updates from the answer, the saved choice or the delivery history", async (t) => {
  const { paths, save } = fixture(t);
  const answers: WizardAnswers = { ...base, autoUpdate: undefined };
  const ask = await nextStep(paths, manifest, answers, [], runners);
  assert.equal(ask.step, "auto_update");
  assert.deepEqual(ask.step === "auto_update" && ask.options.map((option) => option.value), ["automatic", "manual"]);
  assert.deepEqual((await nextStep(paths, manifest, { ...base, autoUpdate: true }, [], runners)),
    { step: "done", run_with: ["--plugins", "none", "--tools", "claude", "--delivery", "links", "--auto-update", "--instructions", "keep"] });
  // A saved choice for this checkout wins; one for another checkout does not count.
  save("update-schedule.json", { repo: "/somewhere/else", enabled: true });
  assert.equal((await nextStep(paths, manifest, answers, [], runners)).step, "auto_update");
  for (const [saved, flag] of [[true, "--auto-update"], [false, "--no-auto-update"]] as const) {
    save("update-schedule.json", { repo: paths.repo, enabled: saved });
    const step = await nextStep(paths, manifest, answers, [], runners);
    assert.ok(step.step === "done" && step.run_with.includes(flag));
  }
});

test("setup keeps a finished installation on manual updates without asking", async (t) => {
  const { paths, save } = fixture(t);
  save("delivery.json", { complete: true, resolved: { claude: "links" } });
  const step = await nextStep(paths, manifest, { ...base, autoUpdate: undefined }, [], runners);
  assert.deepEqual(step, { step: "done", run_with: flags });
});

test("setup walks through the dream questions one at a time", async (t) => {
  const { paths, save } = fixture(t);
  const vault: WizardAnswers = { ...base, plugins: "obsidian" };
  const prefix = ["--plugins", "obsidian", "--tools", "claude", "--delivery", "links", "--no-auto-update"];
  const tool = await nextStep(paths, manifest, vault, [], runners);
  assert.equal(tool.step, "dream_tool");
  assert.deepEqual(tool.step === "dream_tool" && tool.options.map((option) => option.value), ["claude", "codex", "none"]);
  assert.deepEqual(await nextStep(paths, manifest, { ...vault, dream: { runner: "none" } }, [], runners),
    { step: "done", run_with: [...prefix, "--dream", "none", "--instructions", "keep"] });
  assert.equal((await nextStep(paths, manifest, { ...vault, dream: {} }, [], runners)).step, "dream_tool");
  assert.equal((await nextStep(paths, manifest, { ...vault, dream: { runner: "claude" } }, [], runners)).step, "dream_model");
  const time = await nextStep(paths, manifest, { ...vault, dream: { runner: "claude", model: "default" } }, [], runners);
  assert.equal(time.step, "dream_time");
  assert.ok(time.step === "dream_time" && time.free_text);
  assert.deepEqual(await nextStep(paths, manifest, { ...vault, dream: { runner: "claude", model: "m", time: "03:30" } }, [], runners),
    { step: "done", run_with: [...prefix, "--dream", "claude", "--dream-model", "m", "--dream-time", "03:30", "--instructions", "keep"] });
  // A dream command needs its text and a time, but no model.
  await assert.rejects(nextStep(paths, manifest, { ...vault, dream: { runner: "command" } }, [], runners), /--dream-command/);
  assert.equal((await nextStep(paths, manifest, { ...vault, dream: { runner: "command", command: "run-it" } }, [], runners)).step, "dream_time");
  assert.deepEqual(await nextStep(paths, manifest, { ...vault, dream: { runner: "command", command: "run-it", time: "01:00" } }, [], runners),
    { step: "done", run_with: [...prefix, "--dream", "command", "--dream-command", "run-it", "--dream-time", "01:00", "--instructions", "keep"] });
  await assert.rejects(nextStep(paths, manifest, { ...vault, dream: { runner: "claude", model: "m", time: "25:00" } }, [], runners), /HH:MM/);
  await assert.rejects(nextStep(paths, manifest, { ...vault, dream: { runner: "gemini", model: "m", time: "01:00" } }, [], runners), /No gemini agent CLI/);
  // A saved dream choice is reused; a broken one is reported.
  save("dream.json", { runner: "claude", model: null, time: "02:00" });
  assert.deepEqual(await nextStep(paths, manifest, vault, [], runners), { step: "done", run_with: [...prefix, "--instructions", "keep"] });
  save("dream.json", { runner: "claude", time: 5 });
  await assert.rejects(nextStep(paths, manifest, vault, [], runners), /Invalid saved dream selection/);
});

test("dream options need a tool that has Vault turned on", async (t) => {
  const { paths, save } = fixture(t);
  fakeCodex(t);
  await assert.rejects(nextStep(paths, manifest, { ...base, dream: { runner: "claude", model: "m", time: "01:00" } }, [], runners),
    /Dream options require Vault/);
  assert.equal((await nextStep(paths, manifest, { ...base, dream: { runner: "none" } }, [], runners)).step, "done");
  save("vault-profiles.json", { version: 1, tools: { claude: false, codex: true } });
  const profiles = { ...base, plugins: undefined, tools: "claude,codex" };
  save("plugins.json", { selected: [], offered: ["obsidian", "extra"] });
  await assert.rejects(nextStep(paths, manifest, { ...profiles, dream: { runner: "claude", model: "m", time: "01:00" } }, [], runners),
    /Vault explicitly disabled/);
  assert.equal((await nextStep(paths, manifest, { ...profiles, dream: { runner: "codex", model: "m", time: "01:00" } }, [], runners)).step, "subagent_model");
});

test("setup asks about foreign instruction files once and then follows the answer", async (t) => {
  const { paths, save } = fixture(t);
  const foreign = [join(paths.home, "CLAUDE.md")];
  const answers: WizardAnswers = { ...base, instructions: undefined };
  const ask = await nextStep(paths, manifest, answers, foreign, runners);
  assert.deepEqual(ask.step === "instructions" && ask.options.map((option) => option.value), ["keep", "append", "replace"]);
  assert.equal((await nextStep(paths, manifest, answers, [], runners)).step, "done");
  save("instructions.json", { keep: foreign });
  assert.equal((await nextStep(paths, manifest, answers, foreign, runners)).step, "done");
  assert.equal((await nextStep(paths, manifest, { ...answers, instructions: null }, foreign, runners)).step, "done");
});

test("setup asks which model and effort Codex subagents use, then repeats the answers as flags", async (t) => {
  const { paths, save } = fixture(t);
  fakeCodex(t, [{ id: "model-a", efforts: ["low", "high"] }, { id: "model-b", efforts: ["medium"] }]);
  const answers: WizardAnswers = { ...base, tools: "codex" };
  const model = await nextStep(paths, manifest, answers, [], runners);
  assert.equal(model.step, "subagent_model");
  assert.deepEqual(model.step === "subagent_model" && model.options.map((option) => option.value), ["inherit", "model-a", "model-b"]);
  const effort = await nextStep(paths, manifest, { ...answers, codexSubagents: { model: "model-a" } }, [], runners);
  assert.equal(effort.step, "subagent_effort");
  assert.deepEqual(effort.step === "subagent_effort" && effort.options.map((option) => option.value), ["inherit", "low", "high"]);
  const done = ["--plugins", "none", "--tools", "codex", "--delivery", "links", "--no-auto-update", "--instructions", "keep"];
  assert.deepEqual(await nextStep(paths, manifest, { ...answers, codexSubagents: { model: "model-a", reasoningEffort: "high" } }, [], runners),
    { step: "done", run_with: [...done, "--codex-subagent-model", "model-a", "--codex-subagent-effort", "high"] });
  assert.deepEqual(await nextStep(paths, manifest, { ...answers, codexSubagents: { model: "inherit", reasoningEffort: "inherit" } }, [], runners),
    { step: "done", run_with: [...done, "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit"] });
  // Values that are not text are ignored, so the question is asked again.
  const ignored = await nextStep(paths, manifest, { ...answers, codexSubagents: { model: 5 as unknown as string, reasoningEffort: null as unknown as string } }, [], runners);
  assert.equal(ignored.step, "subagent_model");
  // Saved preferences answer both questions.
  save("subagent-preferences.json", { model: "model-b", reasoningEffort: "medium" });
  const saved = await nextStep(paths, manifest, answers, [], runners);
  assert.deepEqual(saved, { step: "done", run_with: [...done, "--codex-subagent-model", "model-b", "--codex-subagent-effort", "medium"] });
});

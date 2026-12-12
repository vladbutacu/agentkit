import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  isCodexReasoningEffort, resolveCodexSubagentChoice, saveCodexSubagentPreferences, selectedCodexSubagentPreferences,
  standardCodexEfforts, validateCodexEffort, validateCodexModelId, validateCodexSubagentPreferences,
  validateRequestedCodexSubagentPreferences, type CodexModel,
} from "../../src/installer/subagent-preferences.mts";
import { put, world } from "./host-unit-fixture.mts";

const models: CodexModel[] = [
  { id: "m1", label: "M1", efforts: ["low", "high"] },
  { id: "m2", label: "M2", efforts: ["medium"] },
];

function saved(t: Parameters<typeof world>[0], value?: unknown) {
  const w = world(t);
  if (value !== undefined) put(join(w.state, "subagent-preferences.json"), JSON.stringify(value));
  return w;
}

test("nothing saved and nothing asked resolves to the host defaults", (t) => {
  const w = saved(t);
  assert.deepEqual(resolveCodexSubagentChoice(w.state, undefined, models, false), { step: "done", preferences: { model: null, reasoningEffort: null } });
  assert.deepEqual(selectedCodexSubagentPreferences(w.writer, undefined), { model: null, reasoningEffort: null });
  assert.deepEqual(selectedCodexSubagentPreferences(w.writer, { model: "m1", reasoningEffort: "high" }, models),
    { model: "m1", reasoningEffort: "high" });
});

test("the wizard asks for the model, then for an effort the model supports", (t) => {
  const w = saved(t);
  assert.deepEqual(resolveCodexSubagentChoice(w.state, undefined, models, true), { step: "model" });
  assert.deepEqual(resolveCodexSubagentChoice(w.state, { model: "m1" }, models, true), { step: "effort", efforts: ["low", "high"] });
  assert.deepEqual(resolveCodexSubagentChoice(w.state, { model: "inherit" }, models, true), { step: "effort", efforts: [...standardCodexEfforts] });
  assert.deepEqual(resolveCodexSubagentChoice(w.state, { model: "m1", reasoningEffort: "high" }, models, true),
    { step: "done", preferences: { model: "m1", reasoningEffort: "high" } });
  assert.deepEqual(resolveCodexSubagentChoice(w.state, { model: "m2", reasoningEffort: "inherit" }, models, true),
    { step: "done", preferences: { model: "m2", reasoningEffort: null } });
});

test("saved answers are reused without asking, including an explicit inherit", (t) => {
  const kept = saved(t, { model: "m1", reasoningEffort: "high" });
  assert.deepEqual(resolveCodexSubagentChoice(kept.state, undefined, models, true), { step: "done", preferences: { model: "m1", reasoningEffort: "high" } });
  const inherited = saved(t, { model: null, reasoningEffort: null });
  assert.deepEqual(resolveCodexSubagentChoice(inherited.state, undefined, models, true), { step: "done", preferences: { model: null, reasoningEffort: null } });
  const partial = saved(t, { model: "m1" });
  assert.deepEqual(resolveCodexSubagentChoice(partial.state, undefined, models, true), { step: "effort", efforts: ["low", "high"] });
});

test("a saved effort the newly chosen model cannot run is asked again", (t) => {
  const high = saved(t, { model: "m1", reasoningEffort: "high" });
  assert.deepEqual(resolveCodexSubagentChoice(high.state, { model: "m2" }, models, true), { step: "effort", efforts: ["medium"] });
  const odd = saved(t, { model: "m1", reasoningEffort: "bogus" });
  assert.deepEqual(resolveCodexSubagentChoice(odd.state, { model: "m2" }, models, true), { step: "effort", efforts: ["medium"] });
  const inherited = saved(t, { model: null, reasoningEffort: "high" });
  assert.deepEqual(resolveCodexSubagentChoice(inherited.state, { model: "m2" }, models, true), { step: "effort", efforts: ["medium"] });
  const supported = saved(t, { model: "m1", reasoningEffort: "low" });
  assert.deepEqual(resolveCodexSubagentChoice(supported.state, { model: "m1" }, models, true), { step: "done", preferences: { model: "m1", reasoningEffort: "low" } });
  assert.throws(() => resolveCodexSubagentChoice(odd.state, { model: "m2" }, models, false), /Unsupported reasoning effort: bogus/);
});

test("invalid saved or requested values are rejected with a plain reason", (t) => {
  assert.throws(() => resolveCodexSubagentChoice(saved(t, { model: 3 }).state, undefined, models, false), /Invalid saved Codex model id/);
  assert.throws(() => resolveCodexSubagentChoice(saved(t, { reasoningEffort: 3 }).state, undefined, models, false), /Invalid saved Codex reasoning effort/);
  const w = saved(t);
  assert.throws(() => resolveCodexSubagentChoice(w.state, { model: "nope" }, models, false), /Unsupported Codex model: nope/);
  assert.throws(() => resolveCodexSubagentChoice(w.state, { model: "m2", reasoningEffort: "high" }, models, false), /Unsupported reasoning effort: high/);
  assert.throws(() => resolveCodexSubagentChoice(w.state, { model: "bad id" }, [], false), /Invalid Codex model id/);
  assert.deepEqual(resolveCodexSubagentChoice(w.state, { model: "anything" }, [], false), { step: "done", preferences: { model: "anything", reasoningEffort: null } });
});

test("requested preferences are validated before anything is written", () => {
  validateRequestedCodexSubagentPreferences({});
  validateRequestedCodexSubagentPreferences({ model: "inherit", reasoningEffort: "inherit" }, models);
  validateRequestedCodexSubagentPreferences({ model: "m1", reasoningEffort: "low" }, models);
  assert.throws(() => validateRequestedCodexSubagentPreferences({ reasoningEffort: "turbo" }), /Unsupported reasoning effort: turbo/);
  assert.throws(() => validateRequestedCodexSubagentPreferences({ model: "zzz" }, models), /Unsupported Codex model: zzz/);
  assert.throws(() => validateRequestedCodexSubagentPreferences({ model: "m2", reasoningEffort: "low" }, models), /Unsupported reasoning effort: low/);
});

test("preferences are saved as state with nulls for inherit", (t) => {
  const w = saved(t);
  const file = join(w.state, "subagent-preferences.json");
  saveCodexSubagentPreferences(w.writer, { model: null, reasoningEffort: null });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { model: null, reasoningEffort: null });
  saveCodexSubagentPreferences(w.writer, { model: "m1", reasoningEffort: "low" });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { model: "m1", reasoningEffort: "low" });
  assert.deepEqual(selectedCodexSubagentPreferences(w.writer, undefined, models), { model: "m1", reasoningEffort: "low" });
});

test("model and effort validators accept known values only", () => {
  assert.equal(validateCodexModelId("gpt-5.1_x"), "gpt-5.1_x");
  assert.throws(() => validateCodexModelId("-bad"), /Invalid Codex model id/);
  assert.throws(() => validateCodexModelId("a".repeat(101)), /Invalid Codex model id/);
  assert.equal(isCodexReasoningEffort("xhigh"), true);
  assert.equal(isCodexReasoningEffort("huge"), false);
  assert.equal(isCodexReasoningEffort(3), false);
  assert.equal(validateCodexEffort("low"), "low");
  assert.equal(validateCodexEffort("low", models[0]), "low");
  assert.throws(() => validateCodexEffort("low", models[1]), /Unsupported reasoning effort: low/);
  assert.deepEqual(validateCodexSubagentPreferences({}, models), { model: null, reasoningEffort: null });
  assert.deepEqual(validateCodexSubagentPreferences({ model: "m1", reasoningEffort: "high" }, models), { model: "m1", reasoningEffort: "high" });
});

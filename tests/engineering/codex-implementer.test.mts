import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { ProfileUnavailable, dispatchEvidence, loadProfile } from "../../src/engineering/codex-implementer.mts";

function profiles(t: TestContext, files: Record<string, string> = {}): string {
  const directory = mkdtempSync(join(tmpdir(), "agentkit codex profiles "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, `${name}.config.toml`), text);
  return directory;
}

const good = 'model = "gpt-test"\nmodel_reasoning_effort = "high"\n';

test("the shipped implementer profile names a model and a supported effort", () => {
  const profile = loadProfile();
  assert.equal(profile.requestedName, "agentkit-implementer");
  assert.equal(profile.name, "agentkit-implementer");
  assert.equal(profile.role, "implementer");
  assert.ok(profile.model.length > 0);
  assert.match(profile.source, /agentkit-implementer\.config\.toml$/);
});

test("a profile is read from the folder that is given, by name", (t) => {
  const directory = profiles(t, { "agentkit-implementer": good, other: 'model = "m2"\nmodel_reasoning_effort = "low"\n' });
  assert.deepEqual(loadProfile(directory), {
    requestedName: "agentkit-implementer", role: "implementer", name: "agentkit-implementer", model: "gpt-test",
    reasoningEffort: "high", source: join(directory, "agentkit-implementer.config.toml"),
  });
  assert.equal(loadProfile(directory, { name: "other" }).model, "m2");
});

test("a missing profile falls back only when a fallback is named", (t) => {
  const directory = profiles(t, { backup: good });
  const resolved = loadProfile(directory, { fallback: "backup" });
  assert.deepEqual([resolved.requestedName, resolved.name], ["agentkit-implementer", "backup"]);
  assert.throws(() => loadProfile(directory), (error) => error instanceof ProfileUnavailable && /is unavailable at/.test(error.message));
  assert.throws(() => loadProfile(directory, { fallback: "absent" }), ProfileUnavailable);
});

test("a damaged profile is an error even when a fallback exists", (t) => {
  const directory = profiles(t, { backup: good, broken: "model = " });
  assert.throws(() => loadProfile(directory, { name: "broken", fallback: "backup" }), /Cannot read Codex profile "broken"/);
  mkdirSync(join(directory, "folder.config.toml"));
  assert.throws(() => loadProfile(directory, { name: "folder" }), ProfileUnavailable);
});

test("profile names and settings are checked", (t) => {
  const directory = profiles(t, {
    extra: `${good}sandbox = "x"\nzzz = 1\n`,
    nomodel: 'model_reasoning_effort = "low"\n',
    blank: 'model = "  "\nmodel_reasoning_effort = "low"\n',
    noeffort: 'model = "m"\n',
    badeffort: 'model = "m"\nmodel_reasoning_effort = "extreme"\n',
    numeric: "model = 4\nmodel_reasoning_effort = 4\n",
  });
  for (const name of ["Upper", "1abc", "has space", "../escape", ""]) {
    assert.throws(() => loadProfile(directory, { name }), /Invalid Codex profile name/, name);
  }
  assert.throws(() => loadProfile(directory, { name: "extra" }), /Unsupported Codex profile settings: sandbox, zzz/);
  for (const name of ["nomodel", "blank", "numeric"]) assert.throws(() => loadProfile(directory, { name }), /requires a non-empty model/, name);
  for (const name of ["noeffort", "badeffort"]) assert.throws(() => loadProfile(directory, { name }), /requires a supported model_reasoning_effort/, name);
});

test("dispatch evidence records what was asked for and what was seen", (t) => {
  const profile = loadProfile(profiles(t, { backup: good }), { fallback: "backup" });
  assert.deepEqual(dispatchEvidence(profile), {
    requested_role: "implementer", profile_requested: "agentkit-implementer", profile_resolved: "backup",
    model_requested: "gpt-test", effort_requested: "high", model_observed: "unknown", effort_observed: "unknown",
  });
  const seen = dispatchEvidence(profile, { observedModel: "gpt-other", observedEffort: "low" });
  assert.deepEqual([seen.model_observed, seen.effort_observed], ["gpt-other", "low"]);
  assert.equal(dispatchEvidence(profile, { observedModel: "", observedEffort: "" }).model_observed, "unknown");
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { installerFixture, put, putJson } from "./installer-fixture.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));

function addAgents(repo: string): void {
  for (const name of ["blind-reviewer", "scout"]) {
    put(join(repo, "agents", `${name}.md`), readFileSync(join(root, "agents", `${name}.md`), "utf8"));
  }
}

function install(kit: ReturnType<typeof installerFixture>, ...preferences: string[]) {
  return kit.invoke("--tools", "codex", "--plugins", "none", "--delivery", "native", "--instructions", "keep",
    ...preferences);
}

test("migrating shared skills for another host retains saved Codex role preferences", (t) => {
  const kit = installerFixture(t);
  addAgents(kit.repo);
  const initial = install(kit, "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high");
  assert.equal(initial.status, 0, initial.stdout + initial.stderr);
  const shared = join(kit.home, ".agents", "skills");
  mkdirSync(shared, { recursive: true });
  const target = join(kit.repo, "skills", "example");
  symlinkSync(target, join(shared, "example"), process.platform === "win32" ? "junction" : "dir");
  const role = join(kit.codex, "agents", "scout.toml");
  const state = join(kit.state, "subagent-preferences.json");
  const previousRole = readFileSync(role, "utf8");
  const previousState = readFileSync(state, "utf8");
  const migrated = kit.invoke("--tools", "cursor", "--plugins", "none", "--delivery", "links", "--instructions", "keep");
  assert.equal(migrated.status, 0, migrated.stdout + migrated.stderr);
  assert.equal(existsSync(join(shared, "example")), false);
  assert.equal(readFileSync(role, "utf8"), previousRole);
  assert.equal(readFileSync(state, "utf8"), previousState);
});

test("Codex preferences persist through refresh and inheritance while preserving user roles", (t) => {
  const kit = installerFixture(t);
  addAgents(kit.repo);
  const customRole = join(kit.codex, "agents", "custom.toml");
  put(customRole, 'name = "custom"\ndescription = "User role"\nmodel = "custom-model"\n');

  const first = install(kit, "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high");
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const reviewer = readFileSync(join(kit.codex, "agents", "blind-reviewer.toml"), "utf8");
  const scout = readFileSync(join(kit.codex, "agents", "scout.toml"), "utf8");
  assert.match(reviewer, /^model = "gpt-6-luna"$/m);
  assert.match(reviewer, /^model_reasoning_effort = "high"$/m);
  assert.match(scout, /^model = "gpt-6-luna"$/m);
  assert.match(scout, /^model_reasoning_effort = "high"$/m);
  assert.equal(readFileSync(customRole, "utf8"), 'name = "custom"\ndescription = "User role"\nmodel = "custom-model"\n');

  const refreshed = install(kit);
  assert.equal(refreshed.status, 0, refreshed.stdout + refreshed.stderr);
  assert.match(readFileSync(join(kit.codex, "agents", "scout.toml"), "utf8"), /^model_reasoning_effort = "high"$/m);
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "subagent-preferences.json"), "utf8")), {
    model: "gpt-6-luna", reasoningEffort: "high",
  });
  const savedPreferences = readFileSync(join(kit.state, "subagent-preferences.json"), "utf8");
  const setup = kit.invoke("--status", "--tools", "codex", "--delivery", "native", "--plugins", "none",
    "--no-auto-update", "--instructions", "keep");
  assert.equal(setup.status, 0, setup.stderr);
  assert.deepEqual(JSON.parse(setup.stdout), {
    step: "done",
    run_with: ["--plugins", "none", "--tools", "codex", "--delivery", "native", "--no-auto-update",
      "--instructions", "keep", "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high"],
  });
  assert.equal(readFileSync(join(kit.state, "subagent-preferences.json"), "utf8"), savedPreferences);

  const modelInheritance = install(kit, "--codex-subagent-model", "inherit");
  assert.equal(modelInheritance.status, 0, modelInheritance.stdout + modelInheritance.stderr);
  const inheritedModel = readFileSync(join(kit.codex, "agents", "scout.toml"), "utf8");
  assert.doesNotMatch(inheritedModel, /^model\s*=/m);
  assert.match(inheritedModel, /^model_reasoning_effort = "high"$/m);
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "subagent-preferences.json"), "utf8")), {
    model: null, reasoningEffort: "high",
  });

  const inherit = install(kit, "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit");
  assert.equal(inherit.status, 0, inherit.stdout + inherit.stderr);
  for (const role of ["blind-reviewer", "scout"]) {
    const text = readFileSync(join(kit.codex, "agents", `${role}.toml`), "utf8");
    assert.doesNotMatch(text, /^model(?:_reasoning_effort)?\s*=/m);
  }
  assert.equal(existsSync(customRole), true);
  assert.equal(readFileSync(customRole, "utf8"), 'name = "custom"\ndescription = "User role"\nmodel = "custom-model"\n');
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "subagent-preferences.json"), "utf8")), {
    model: null, reasoningEffort: null,
  });
});

test("invalid Codex preferences fail before native configuration or state is written", (t) => {
  const kit = installerFixture(t);
  addAgents(kit.repo);
  const invalid = install(kit, "--codex-subagent-model", "../outside", "--codex-subagent-effort", "high");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid Codex model id/);
  assert.equal(existsSync(kit.codex), false);
  assert.equal(existsSync(kit.state), false);

  const invalidEffort = install(kit, "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "extreme");
  assert.equal(invalidEffort.status, 1);
  assert.match(invalidEffort.stderr, /Unsupported reasoning effort/);
  assert.equal(existsSync(kit.codex), false);
  assert.equal(existsSync(kit.state), false);

  const withSchedule = installerFixture(t);
  addAgents(withSchedule.repo);
  const schedule = join(withSchedule.state, "update-schedule.json");
  const savedSchedule = { enabled: true, platform: "linux", repo: withSchedule.repo };
  putJson(schedule, savedSchedule);
  const invalidWithSchedule = withSchedule.invoke("--tools", "codex", "--plugins", "none", "--delivery", "native",
    "--instructions", "keep", "--no-auto-update", "--codex-subagent-model", "../outside");
  assert.equal(invalidWithSchedule.status, 1);
  assert.match(invalidWithSchedule.stderr, /Invalid Codex model id/);
  assert.deepEqual(JSON.parse(readFileSync(schedule, "utf8")), savedSchedule);
  assert.equal(existsSync(withSchedule.codex), false);
});

test("Codex preferences do not become state for an install that selects another host", (t) => {
  const kit = installerFixture(t);
  addAgents(kit.repo);
  const result = kit.invoke("--tools", "cursor", "--plugins", "none", "--delivery", "native", "--instructions", "keep",
    "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(existsSync(join(kit.state, "subagent-preferences.json")), false);
  assert.equal(existsSync(join(kit.codex, "agents", "scout.toml")), false);
  const cursorAgent = readFileSync(join(kit.home, ".cursor", "agents", "scout.md"), "utf8");
  assert.doesNotMatch(cursorAgent, /model_reasoning_effort|gpt-6-luna/);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { InstallerFiles } from "../../src/installer/files.mts";
import { syncKiroHooks } from "../../src/installer/kiro-hooks.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { installerFixture, putJson } from "../installer/installer-fixture.mts";

test("Kiro registers standalone user hooks and removes only its own file", (t) => {
  const kit = installerFixture(t);
  const paths = { ...installPaths(kit.repo), home: kit.home };
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const folder = join(kit.home, ".kiro", "hooks");
  const config = join(folder, "agentkit-engineering-mode.json");
  const external = join(folder, "my-hook.json");
  putJson(external, { version: "v1", hooks: [{ name: "my-hook" }] });
  syncKiroHooks(writer, paths, true);
  const file = JSON.parse(readFileSync(config, "utf8"));
  assert.equal(file.version, "v1");
  assert.deepEqual(file.hooks.map((hook: { trigger: string }) => hook.trigger),
    ["SessionStart", "UserPromptSubmit", "PostCompact"]);
  assert.ok(file.hooks.every((hook: { action: { type: string; command: string } }) =>
    hook.action.type === "command" && hook.action.command.includes("kiro-mode.mjs")));
  syncKiroHooks(writer, paths, true);
  syncKiroHooks(writer, paths, false);
  assert.equal(existsSync(config), false);
  assert.equal(existsSync(external), true);
});

test("Kiro hook config preserves an unrelated file at the reserved path", (t) => {
  const kit = installerFixture(t);
  const paths = { ...installPaths(kit.repo), home: kit.home };
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const config = join(kit.home, ".kiro", "hooks", "agentkit-engineering-mode.json");
  const foreign = { version: "v1", hooks: [{ name: "my-hook" }] };
  putJson(config, foreign);
  assert.throws(() => syncKiroHooks(writer, paths, true), /Refusing to replace/);
  syncKiroHooks(writer, paths, false);
  assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), foreign);
});

test("Kiro startup emits plain context and mode commands use USER_PROMPT", (t) => {
  const kit = installerFixture(t);
  const entry = fileURLToPath(new URL("../../hooks/engineering/kiro-mode.mjs", import.meta.url));
  function run(event: Record<string, unknown>, prompt?: string) {
    const result = spawnSync(process.execPath, [entry], {
      input: JSON.stringify(event),
      env: { ...kit.env, USER_PROMPT: prompt },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  const event = { session_id: "kiro-test-session" };
  assert.match(run({ ...event, hook_event_name: "SessionStart" }), /^Agentkit engineering mode: full\./);
  assert.match(run({ ...event, hook_event_name: "UserPromptSubmit" }, "/engineering-mode ultra"),
    /^Agentkit engineering mode: ultra\./);
  assert.match(run({ ...event, hook_event_name: "agentSpawn" }), /^Agentkit engineering mode: ultra\./);
  assert.match(run({ ...event, hook_event_name: "PostCompact" }), /^Agentkit engineering mode: ultra\./);
  assert.match(run({ ...event, hook_event_name: "UserPromptSubmit", prompt: "" }, "/engineering-mode lite"),
    /^Agentkit engineering mode: lite\./);
  assert.equal(run({ ...event, hook_event_name: "UserPromptSubmit" }, "hello"), "");
  assert.match(run({ ...event, hook_event_name: "userPromptSubmit", prompt: "/engineering-mode off" }),
    /^Agentkit engineering mode: off\./);
  assert.equal(run({ ...event, hook_event_name: "SubagentStop" }), "");
});

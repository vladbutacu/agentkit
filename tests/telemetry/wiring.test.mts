import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { syncHooks } from "../../src/installer/engineering-wiring.mts";
import { syncCursorHooks } from "../../src/installer/hosts/cursor/hooks.mts";
import { readJson } from "../../src/installer/files.mts";
import { installerFixture, putJson } from "../installer/installer-fixture.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import { installPaths } from "../../src/installer/paths.mts";

const expected = {
  claude: ["SessionStart", "SessionEnd", "UserPromptSubmit", "UserPromptExpansion", "Stop", "StopFailure",
    "PostToolUse", "PostToolUseFailure", "SubagentStart", "SubagentStop"],
  codex: ["SessionStart", "SessionEnd", "UserPromptSubmit", "Stop", "Interrupt",
    "PreToolUse", "PostToolUse", "PostModelRequest", "SubagentStart", "SubagentStop"],
  cursor: ["sessionStart", "sessionEnd", "beforeSubmitPrompt", "stop", "postToolUse",
    "postToolUseFailure", "subagentStart", "subagentStop"],
} as const;

type Command = { command: string; args?: string[] };
type Groups = { hooks: Record<string, { hooks: Command[] }[]> };
type Cursor = { hooks: Record<string, Command[]> };

function recordingEvents(settings: Groups | Cursor, host: keyof typeof expected) {
  return Object.entries(settings.hooks).flatMap(([event, groups]) => {
    const commands = host === "cursor" ? groups as Command[] : (groups as { hooks: Command[] }[]).flatMap((group) => group.hooks);
    return commands.flatMap((command) =>
      [command.command, ...(command.args ?? [])].join(" ").includes("record.mjs") ? [event] : []);
  }).sort();
}

function policyTuples(settings: Groups | Cursor, host: keyof typeof expected): string[] {
  return Object.entries(settings.hooks).flatMap(([event, groups]) => {
    const commands = host === "cursor" ? groups as Command[] : (groups as { hooks: Command[] }[]).flatMap((group) => group.hooks);
    const normalized = event === "SessionStart" || event === "sessionStart" ? "start"
      : event === "UserPromptSubmit" || event === "beforeSubmitPrompt" ? "prompt" : event.toLowerCase();
    return commands.flatMap((hook) => {
      const command = [hook.command, ...(hook.args ?? [])].join(" ");
      const role = command.includes("engineering-mode.mjs") ? "engineering"
        : command.includes("record.mjs") ? "telemetry" : undefined;
      return role ? [`${normalized}:${role}:${(hook as Command & { timeout?: number }).timeout ?? 0}`] : [];
    });
  }).sort();
}

for (const host of ["claude", "codex"] as const) {
  test(`${host} native and linked installs wire matching telemetry events and preserve foreign hooks`, () => {
    const repo = join(process.cwd(), "Agentkit repo");
    const original: Groups = { hooks: { PostToolUse: [{ hooks: [{ command: "echo foreign" }] }] } };
    const linked = structuredClone(original);
    const native = JSON.parse(readFileSync(new URL(`../../hooks/${host}-mode.json`, import.meta.url), "utf8")) as Groups;

    for (let i = 0; i < 2; i++) {
      syncHooks(linked, host, true, repo, "python");
      assert.deepEqual(recordingEvents(linked, host), [...expected[host]].sort());
    }
    assert.deepEqual(recordingEvents(native, host), [...expected[host]].sort());
    assert.deepEqual(policyTuples(linked, host), policyTuples(native, host));
    syncHooks(linked, host, false, repo, "python");
    assert.deepEqual(linked, original);
  });
}

test("Cursor links, native telemetry configuration, and cleanup agree", (t) => {
  const fixture = installerFixture(t);
  const paths = installPaths(fixture.repo);
  paths.tools.cursor = join(fixture.home, ".cursor");
  const file = join(paths.tools.cursor, "hooks.json");
  const original = { version: 1, hooks: { postToolUse: [{ command: "echo foreign" }] } };
  putJson(file, original);
  const native = JSON.parse(readFileSync(new URL("../../hooks/hooks.json", import.meta.url), "utf8")) as Cursor;
  const writer = new InstallerFiles(fixture.home, fixture.repo, fixture.state, fixture.data);

  syncCursorHooks(writer, paths, true);
  syncCursorHooks(writer, { ...paths, repo: join(fixture.root, "Moved package") }, true);
  const linked = readJson(file) as Cursor;
  assert.deepEqual(recordingEvents(linked, "cursor"), [...expected.cursor].sort());
  assert.deepEqual(recordingEvents(native, "cursor"), [...expected.cursor].sort());
  assert.deepEqual(policyTuples(linked, "cursor"), policyTuples(native, "cursor"));
  assert.match(linked.hooks.postToolUse?.[1]?.command ?? "", /Moved package/);
  syncCursorHooks(writer, paths, false);
  assert.deepEqual(readJson(file), original);
});

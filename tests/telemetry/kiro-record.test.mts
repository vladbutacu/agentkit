import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

const entry = fileURLToPath(new URL("../../hooks/telemetry/record.mts", import.meta.url));
const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
const reference = fileURLToPath(new URL("../../skills/engineering/references/debugging.md", import.meta.url));

// Payload shapes captured from Kiro CLI 3.8.0 command hooks; Kiro sends no turn, tool-call or duration fields.
const base = { session_id: "sess_c3bc861b-8283-4758-b85b-6c97033d7414", cwd: "/work" };

function state(t: { after(fn: () => void): void }) {
  const path = mkdtempSync(join(tmpdir(), "agentkit-kiro-telemetry-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("Kiro hook payloads become sessions, turns, tools, skill reads and subagents without prompt or output text", (t) => {
  const stateDirectory = state(t);
  let at = Date.now();
  const send = (payload: Record<string, unknown>) => recordHook("kiro", { ...base, ...payload }, { at: at += 10, stateDirectory });
  send({ hook_event_name: "SessionStart" });
  send({ hook_event_name: "UserPromptSubmit", prompt: "a secret prompt" });
  send({ hook_event_name: "PreToolUse", tool_name: "read_file", tool_input: { path: skill } });
  send({ hook_event_name: "PostToolUse", tool_name: "read_file", tool_input: { path: skill }, tool_response: "a secret file" });
  send({ hook_event_name: "PostToolUse", tool_name: "read_file", tool_input: { path: reference }, tool_response: "x" });
  send({ hook_event_name: "PostToolUse", tool_name: "execute_bash", tool_input: { command: "false" }, tool_response: "Output:\n\n\nExit Code: 1" });
  send({ hook_event_name: "PostToolUse", tool_name: "execute_bash", tool_input: { command: "true" }, tool_response: "Output:\n\n\nExit Code: 0" });
  send({ hook_event_name: "PostToolUse", tool_name: "grep_search", tool_input: { query: "x" }, tool_response: "none" });
  send({ hook_event_name: "SubagentStop", agent_id: "run-1", agent_name: "scout", last_assistant_message: "secret reply" });
  send({ hook_event_name: "Stop" });
  send({ hook_event_name: "SessionEnd", reason: "client_disconnect" });
  send({ hook_event_name: "PermissionRequest", tool_name: "read_file" });
  recordHook("kiro", { cwd: "/work", hook_event_name: "SessionStart" }, { stateDirectory });

  const events = readEvents({}, stateDirectory);
  assert.ok(events.every((event) => event.host === "kiro"));
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  const seen = events.map(({ kind, phase, name, outcome, origin }) => [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));
  for (const expected of [
    "session:start:::", "session:end:::", "turn:start:::", "turn:end:::",
    "tool:end:read:success:", "tool:end:shell:failure:", "tool:end:shell:success:", "tool:end:search:success:",
    "skill-access::engineering::", "skill:start:engineering::agent", "reference-read::engineering/debugging:",
    "subagent:end:scout:",
  ]) assert.ok(seen.some((line) => line.startsWith(expected)), `${expected} in ${seen.join(", ")}`);
  // The turn that Stop closes is the one the prompt opened, so the dashboard can time it.
  const [start, end] = ["start", "end"].map((phase) => events.find((event) => event.kind === "turn" && event.phase === phase));
  assert.ok(start?.key && start.key === end?.key);
  assert.equal(events.filter((event) => event.kind === "turn").length, 2);
  const stored = JSON.stringify(events);
  for (const secret of ["secret", "sess_c3bc861b", "client_disconnect"]) assert.equal(stored.includes(secret), false, secret);
});

test("Kiro tool names from the CLI and the IDE map to the same categories", (t) => {
  const stateDirectory = state(t);
  const names = ["fs_read", "fsWrite", "str_replace", "strReplace", "executeBash", "fs_write", "listDirectory", "file_search", "web_fetch", "remote_web_search", "mcp_postgres_query"];
  for (const tool_name of names) recordHook("kiro", { ...base, hook_event_name: "PostToolUse", tool_name }, { stateDirectory });
  const categories = readEvents({}, stateDirectory).map((event) => event.name);
  assert.deepEqual(categories, ["read", "write", "write", "write", "shell", "write", "search", "search", "network", "network", "other"]);
});

test("the recorder entry point accepts the kiro host and never fails the hook", (t) => {
  const stateRoot = state(t);
  const env = { ...process.env, XDG_STATE_HOME: stateRoot };
  const good = spawnSync(process.execPath, [entry, "kiro"], { env, encoding: "utf8", input: JSON.stringify({ ...base, hook_event_name: "SessionStart" }) });
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout, "");
  assert.equal(readEvents({}, join(stateRoot, "agentkit", "telemetry")).filter((event) => event.host === "kiro" && event.kind === "session").length, 1);
  const bad = spawnSync(process.execPath, [entry, "kiro"], { env, encoding: "utf8", input: "not json" });
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout + bad.stderr, "");
});

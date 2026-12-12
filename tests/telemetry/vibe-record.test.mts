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

// Payload shapes from Mistral's hook documentation: https://docs.mistral.ai/vibe/code/cli/hooks
const base = { session_id: "9f0c1d2e-secret-session", parent_session_id: null, transcript_path: "/secret/transcript", cwd: "/work" };

function state(t: { after(fn: () => void): void }) {
  const path = mkdtempSync(join(tmpdir(), "agentkit-vibe-telemetry-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("Vibe hook payloads become sessions, turns, tools, skill reads and subagents without prompt or output text", (t) => {
  const stateDirectory = state(t);
  let at = Date.now();
  const send = (payload: Record<string, unknown>) => recordHook("vibe", { ...base, ...payload }, { at: at += 10, stateDirectory });
  send({ hook_event_name: "session_start", source: "startup", agent_name: "default", model: "m" });
  send({ hook_event_name: "pre_agent", agent_name: "default", turn_id: "turn-1", prompt: "a secret prompt" });
  send({ hook_event_name: "post_tool", tool_name: "file_system.read_file", tool_call_id: "c1", tool_input: { file_path: skill }, tool_status: "success", tool_output_text: "secret file", duration_ms: 0 });
  send({ hook_event_name: "post_tool", tool_name: "file_system.read_file", tool_call_id: "c2", tool_input: { file_path: reference }, tool_status: "success" });
  send({ hook_event_name: "post_tool", tool_name: "file_system.bash", tool_call_id: "c3", tool_input: { command: "false" }, tool_status: "failure", tool_error: "secret error" });
  send({ hook_event_name: "post_tool", tool_name: "file_system.bash", tool_call_id: "c4", tool_input: { command: "exit 3" }, tool_status: "success" });
  send({ hook_event_name: "post_tool", tool_name: "mcp_linear.create_issue", tool_call_id: "c5", tool_input: {}, tool_status: "success" });
  send({ hook_event_name: "post_tool", tool_name: "file_system.grep", tool_call_id: "c6", tool_input: {}, tool_status: "success" });
  send({ hook_event_name: "post_agent", agent_name: "default", turn_id: "turn-1", response_text: "secret reply" });
  send({ hook_event_name: "notification", notification_type: "turn_completed", message: "secret" });
  send({ hook_event_name: "session_end", reason: "exit" });
  send({ hook_event_name: "post_llm", turn_id: "turn-1", response_text: "secret" });
  recordHook("vibe", { cwd: "/work", hook_event_name: "session_start" }, { stateDirectory });

  const events = readEvents({}, stateDirectory);
  assert.ok(events.every((event) => event.host === "vibe"));
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  const seen = events.map(({ kind, phase, name, outcome, origin }) => [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));
  for (const expected of [
    "session:start:::", "session:end:::", "turn:start:::", "turn:end:::",
    "tool:end:read:success:", "tool:end:shell:failure:", "tool:end:shell:success:", "tool:end:mcp:success:", "tool:end:search:success:",
    "skill-access::engineering::", "skill:start:engineering::agent", "reference-read::engineering/debugging:",
  ]) assert.ok(seen.some((line) => line.startsWith(expected)), `${expected} in ${seen.join(", ")}`);
  const [start, end] = ["start", "end"].map((phase) => events.find((event) => event.kind === "turn" && event.phase === phase));
  assert.ok(start?.key && start.key === end?.key);
  assert.equal(events.filter((event) => event.kind === "turn").length, 2);
  const stored = JSON.stringify(events);
  for (const secret of ["secret", "9f0c1d2e", "turn-1"]) assert.equal(stored.includes(secret), false, secret);
});

test("Vibe's skill tool counts one skill use and a repeated delivery adds nothing", (t) => {
  const stateDirectory = state(t);
  const at = Date.now();
  const send = (payload: Record<string, unknown>) => recordHook("vibe", { ...base, ...payload }, { at, stateDirectory });
  send({ hook_event_name: "pre_agent", turn_id: "t1", agent_name: "default" });
  for (let repeat = 0; repeat < 2; repeat++) {
    send({ hook_event_name: "post_tool", tool_name: "skill.read", tool_call_id: "s1", tool_input: { name: "agentkit:engineering" }, tool_status: "success" });
  }
  send({ hook_event_name: "post_tool", tool_name: "skill.read", tool_call_id: "s2", tool_input: { name: "not-ours" }, tool_status: "success" });
  const events = readEvents({}, stateDirectory);
  assert.equal(events.filter((event) => event.kind === "skill" && event.name === "engineering").length, 1);
  assert.equal(events.filter((event) => event.kind === "skill").length, 1);
  assert.equal(events.filter((event) => event.kind === "tool").length, 2);
});

test("a Vibe subagent's events join the parent session and are not counted as its turns", (t) => {
  const stateDirectory = state(t);
  let at = Date.now();
  const send = (payload: Record<string, unknown>) => recordHook("vibe", { ...base, ...payload }, { at: at += 10, stateDirectory });
  send({ hook_event_name: "pre_agent", turn_id: "t1", agent_name: "default" });
  send({ session_id: "child", parent_session_id: base.session_id, hook_event_name: "pre_agent", turn_id: "t2", agent_name: "scout" });
  send({ session_id: "child", parent_session_id: base.session_id, hook_event_name: "post_tool", tool_name: "file_system.read_file", tool_call_id: "c1", tool_input: { file_path: reference }, tool_status: "success" });
  send({ session_id: "child", parent_session_id: base.session_id, hook_event_name: "post_agent", turn_id: "t2", agent_name: "scout" });
  send({ hook_event_name: "post_agent", turn_id: "t1", agent_name: "default" });
  const events = readEvents({}, stateDirectory);
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  assert.equal(events.filter((event) => event.kind === "turn").length, 2);
  assert.deepEqual(events.filter((event) => event.kind === "subagent").map((event) => `${event.phase}:${event.name}`), ["start:scout", "end:scout"]);
  assert.ok(events.some((event) => event.kind === "subagent-reference" && event.name === "engineering/other"))  // Vibe's tool hooks do not name the agent;
});

test("the recorder entry point accepts the vibe host and never fails the hook", (t) => {
  const stateRoot = state(t);
  const env = { ...process.env, XDG_STATE_HOME: stateRoot };
  const good = spawnSync(process.execPath, [entry, "vibe", "--agentkit-managed"], { env, encoding: "utf8", input: JSON.stringify({ ...base, hook_event_name: "session_start" }) });
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout, "");
  assert.equal(readEvents({}, join(stateRoot, "agentkit", "telemetry")).filter((event) => event.host === "vibe" && event.kind === "session").length, 1);
  const bad = spawnSync(process.execPath, [entry, "vibe"], { env, encoding: "utf8", input: "not json" });
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout + bad.stderr, "");
});

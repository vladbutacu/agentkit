import assert from "node:assert/strict";
import test from "node:test";
import { fromFreehand, fromVibe } from "../../hooks/telemetry/host-events.mts";

test("Vibe payloads that are not hook events are dropped", () => {
  for (const value of [null, 5, "x", [], {}, { hook_event_name: 5 }, { hook_event_name: "notification" }]) assert.equal(fromVibe(value), undefined);
});

test("Vibe tool names reach Analytics under their short names", () => {
  const tool = (tool_name: unknown) => fromVibe({ hook_event_name: "post_tool", session_id: "s", tool_name, tool_call_id: "c", tool_input: {} })?.tool_name;
  assert.equal(tool("skill.read"), "skill");
  assert.equal(tool("file_system.bash"), "bash");
  assert.equal(tool("plain"), "plain");
  assert.equal(tool("mcp_linear.create_issue"), "mcp__linear__create_issue");
  assert.equal(tool(7), 7);
  assert.equal(fromVibe({ hook_event_name: "post_tool", session_id: "s", tool_name: "x", tool_status: "failure" })?.hook_event_name, "PostToolUseFailure");
});

test("a Vibe subagent's events join its parent's session and never start or end it", () => {
  const sub = { session_id: "child", parent_session_id: "parent", agent_name: "scout", turn_id: "t" };
  assert.equal(fromVibe({ ...sub, hook_event_name: "session_start" }), undefined);
  assert.equal(fromVibe({ ...sub, hook_event_name: "session_end" }), undefined);
  assert.deepEqual(fromVibe({ ...sub, hook_event_name: "pre_agent" }), {
    hook_event_name: "SubagentStart", session_id: "parent", cwd: undefined, agent_id: "child", agent_type: "scout", turn_id: "t",
  });
  assert.equal(fromVibe({ ...sub, hook_event_name: "post_agent" })?.hook_event_name, "SubagentStop");
  assert.equal(fromVibe({ ...sub, hook_event_name: "post_tool", tool_name: "a.b" })?.hook_event_name, "PostToolUse");
  assert.equal(fromVibe({ ...sub, parent_session_id: "", hook_event_name: "session_start" })?.session_id, "child");
  assert.equal(fromVibe({ ...sub, parent_session_id: 5, hook_event_name: "session_start" })?.session_id, "child");
});

test("Freehand payloads that are not hook events are dropped", () => {
  for (const value of [null, 5, [], {}, { event: 5 }, { event: "pre_bash" }, { event: "nothing" }]) assert.equal(fromFreehand(value), undefined);
});

test("Freehand durations become milliseconds only when they are real numbers", () => {
  const bash = (extra: Record<string, unknown>) => fromFreehand({ event: "post_bash", session: "s", command: "ls", ...extra });
  assert.equal(bash({ duration_s: 1.2345 })?.duration_ms, 1235);
  for (const duration_s of [-1, Number.NaN, Infinity, "2", undefined]) assert.equal(bash({ duration_s })?.duration_ms, undefined);
  assert.equal(fromFreehand({ event: "post_turn", elapsed_s: 2 })?.duration_ms, 2000);
  assert.equal(fromFreehand({ event: "post_turn", duration_s: 2 })?.duration_ms, undefined);
});

test("Freehand shell calls fail on a non-zero exit and turns fail on an error status", () => {
  assert.equal(bashEvent(0), "PostToolUse");
  assert.equal(bashEvent(2), "PostToolUseFailure");
  assert.equal(bashEvent("x"), "PostToolUse");
  assert.equal(fromFreehand({ event: "post_turn", status: "error" })?.status, "error");
  assert.equal(fromFreehand({ event: "post_turn", status: "replied" })?.status, undefined);
  assert.deepEqual(fromFreehand({ event: "on_session_start", session: "s", cwd: "/w" }), { hook_event_name: "SessionStart", session_id: "s", cwd: "/w" });
});

function bashEvent(exit_code: unknown) {
  return fromFreehand({ event: "post_bash", session: "s", command: "x", exit_code })?.hook_event_name;
}

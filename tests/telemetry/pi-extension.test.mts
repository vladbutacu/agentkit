import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import agentkit from "../../hooks/pi/extension.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

type Handler = (event: Record<string, unknown>, ctx: unknown) => unknown;

function piHost() {
  const handlers = new Map<string, Handler>();
  agentkit({ on: (name, handler) => handlers.set(name, handler as Handler) });
  return (name: string, event: Record<string, unknown>, ctx: unknown) => handlers.get(name)?.(event, ctx);
}

test("the Pi extension records sessions, turns, tools, skill reads and subagents for Analytics", (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit-pi-telemetry-"));
  const prior = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = state;
  t.after(() => {
    if (prior === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = prior;
    rmSync(state, { recursive: true, force: true });
  });
  const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
  const ctx = { sessionManager: { getSessionId: () => "pi-session-1", getCwd: () => "/work" } };
  const emit = piHost();
  emit("session_start", { reason: "startup" }, ctx);
  emit("input", { text: "/skill:design plan this", source: "interactive" }, ctx);
  emit("before_agent_start", { messageType: "user", prompt: "<skill name=\"design\">expanded</skill> plan this" }, ctx);
  emit("tool_execution_start", { toolCallId: "call-1", toolName: "read", args: { path: skill } }, ctx);
  emit("tool_execution_end", { toolCallId: "call-1", toolName: "read", isError: false, durationMs: 4 }, ctx);
  emit("tool_execution_start", { toolCallId: "call-2", toolName: "subagent", args: { agent: "scout", task: "look" } }, ctx);
  emit("tool_execution_end", { toolCallId: "call-2", toolName: "subagent", isError: true, durationMs: 9 }, ctx);
  const path = fileURLToPath(new URL("../../skills/engineering/references/debugging.md", import.meta.url));
  emit("tool_execution_start", { toolCallId: "truncated", toolName: "read", args: { path } }, ctx);
  emit("tool_execution_end", { toolCallId: "truncated", toolName: "read", isError: false,
    result: { details: { truncation: { truncated: true } } } }, ctx);
  emit("agent_settled", {}, ctx);
  emit("before_agent_start", { messageType: "custom" }, ctx);
  emit("session_shutdown", { reason: "quit" }, ctx);
  emit("session_start", { reason: "startup" }, {});

  const events = readEvents({}, join(state, "agentkit", "telemetry"));
  assert.equal(events.find(e => e.kind === "reference-read")?.readEvidence, "unverified");
  assert.ok(events.every((event) => event.host === "pi"));
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  const seen = events.map(({ kind, phase, name, outcome, origin }) => [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));
  for (const expected of [
    "session:start:::", "session:end:::", "turn:start:::", "turn:end:::",
    "skill:start:design::manual", "tool:end:read:success:", "skill-access::engineering::",
    "skill:start:engineering::agent", "tool:end:subagent:failure:", "subagent:start:scout::", "subagent:end:scout:failure:",
  ]) assert.ok(seen.includes(expected), `${expected} in ${seen.join(", ")}`);
  assert.equal(events.filter((event) => event.kind === "turn" && event.phase === "start").length, 1);
  assert.equal(JSON.stringify(events).includes("pi-session-1"), false);
  piHost()("before_agent_start", { messageType: "user", prompt: "continued" }, ctx);
  const resumed = readEvents({}, join(state, "agentkit", "telemetry")).filter(e => e.kind === "turn" && e.phase === "start");
  assert.equal(new Set(resumed.map(e => e.turnKey)).size, 2);
  assert.ok(resumed.every(e => e.attribution === "inferred"));
});

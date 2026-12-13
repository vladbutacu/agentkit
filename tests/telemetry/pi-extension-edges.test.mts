import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import agentkit from "../../hooks/pi/extension.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

function sandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit pi edges "));
  const saved = { state: process.env.XDG_STATE_HOME, home: process.env.HOME, profile: process.env.USERPROFILE };
  process.env.XDG_STATE_HOME = join(root, "state");
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    for (const [name, value] of [["XDG_STATE_HOME", saved.state], ["HOME", saved.home], ["USERPROFILE", saved.profile]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function extension() {
  const handlers = new Map<string, Handler>();
  agentkit({ on: (name, handler) => { handlers.set(name, handler as Handler); } });
  return (name: string, event: Record<string, unknown>, ctx: Record<string, unknown> = session()) => handlers.get(name)!(event, ctx);
}
const session = (id: string | null = "pi-1", cwd?: string) => ({ sessionManager: { getSessionId: () => id ?? undefined, ...(cwd ? { getCwd: () => cwd } : {}) } });
const seen = () => readEvents().map(({ kind, phase, name, outcome }) => [kind, phase ?? "", name ?? "", outcome ?? ""].join(":"));

test("Pi events without a session are ignored and a working directory comes from either source", (t) => {
  sandbox(t);
  const fire = extension();
  fire("session_start", {}, {});
  fire("session_start", {}, { sessionManager: {} });
  fire("session_start", {}, session(null));
  assert.deepEqual(readEvents(), []);
  fire("session_start", {}, session("pi-1", "/from/manager"));
  fire("session_shutdown", {}, { ...session("pi-1"), cwd: "/from/context" });
  assert.deepEqual(seen().filter((line) => !line.startsWith("plugin-version")), ["session:start::", "session:end::"]);
});

test("typed text, expanded prompts and non-user messages decide what counts as a turn", (t) => {
  sandbox(t);
  const fire = extension();
  fire("input", { text: "/skill:design go" });
  fire("before_agent_start", { messageType: "user", prompt: "expanded SECRET" });
  fire("input", { text: 5 });
  fire("before_agent_start", { messageType: "user", prompt: "/skill:audit" });
  fire("before_agent_start", { messageType: "user", prompt: 5 });
  fire("before_agent_start", { messageType: "system", prompt: "ignored" });
  fire("agent_settled", {});
  const lines = seen();
  assert.equal(lines.filter((line) => line.startsWith("turn:start")).length, 3);
  assert.equal(lines.filter((line) => line === "skill:start:design:").length, 1);
  assert.equal(lines.filter((line) => line === "skill:start:audit:").length, 1);
  assert.equal(lines.includes("turn:end::"), true);
  assert.equal(JSON.stringify(readEvents()).includes("SECRET"), false);
});

test("tool calls pair their start and end, remember the arguments, and report subagents", (t) => {
  sandbox(t);
  const fire = extension();
  fire("tool_execution_start", { toolName: "bash", toolCallId: "t1", args: { command: "ls" } });
  fire("tool_execution_end", { toolName: "bash", toolCallId: "t1", durationMs: 12 });
  fire("tool_execution_start", { toolName: "bash", toolCallId: "t2", args: "not an object" });
  fire("tool_execution_end", { toolName: "bash", toolCallId: "t2", isError: true, args: { command: "false" } });
  fire("tool_execution_start", { toolName: "subagent", toolCallId: "t3", args: { agent: "scout" } });
  fire("tool_execution_end", { toolName: "subagent", toolCallId: "t3" });
  fire("tool_execution_start", { toolName: "subagent", toolCallId: "t4", args: { agent: 5 } });
  fire("tool_execution_start", { toolName: "subagent", toolCallId: "t5" });
  fire("tool_execution_end", { toolName: "subagent", toolCallId: "t5", isError: true, args: { agent: "implementer" } });
  for (let index = 0; index < 1005; index++) fire("tool_execution_start", { toolName: "read", toolCallId: `r${index}` });
  const lines = seen();
  for (const expected of ["tool:end:shell:success", "tool:end:shell:failure", "subagent:start:scout:", "subagent:end:scout:success", "subagent:end:implementer:failure"]) {
    assert.ok(lines.includes(expected), `${expected} in ${lines.slice(0, 20).join(", ")}`);
  }
});

test("a store that cannot be written never reaches Pi", (t) => {
  const root = sandbox(t);
  writeFileSync(join(root, "blocked"), "a file where the state folder belongs");
  process.env.XDG_STATE_HOME = join(root, "blocked");
  const fire = extension();
  assert.doesNotThrow(() => fire("session_start", {}, session("pi-2", "/work")));
});

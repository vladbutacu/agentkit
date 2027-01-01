import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import server from "../../hooks/opencode/server.ts";
import { readEvents } from "../../hooks/telemetry/store.mts";

type Event = Record<string, unknown>;

function sandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit-opencode-telemetry-"));
  const prior = { state: process.env.XDG_STATE_HOME, config: process.env.XDG_CONFIG_HOME };
  process.env.XDG_STATE_HOME = join(root, "state");
  process.env.XDG_CONFIG_HOME = join(root, "config");
  t.after(() => {
    for (const [name, value] of [["XDG_STATE_HOME", prior.state], ["XDG_CONFIG_HOME", prior.config]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  return { root, store: join(root, "state", "agentkit", "telemetry") };
}

/** A plugin context whose event stream replays `events` once and then ends. */
async function run(events: Event[], extra: Record<string, unknown> = {}) {
  const context = {
    storage: { get: () => undefined, set: () => undefined },
    session: { get: () => ({}), hook: () => undefined },
    command: { transform: () => undefined },
    event: { subscribe: async function* () { for (const event of events) yield event; } },
    ...extra,
  };
  const cleanup = await server.setup(context as never);
  if (typeof cleanup === "function") await cleanup();
}

const at = (type: string, created: number, data: Event, extra: Event = {}) => ({ id: `${type}-${created}`, type, created, data, ...extra });
const summary = (events: ReturnType<typeof readEvents>) =>
  events.map(({ kind, phase, name, outcome, origin }) => [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));

test("the OpenCode plugin records sessions, turns, tools, skills and subagents for Analytics", async (t) => {
  const { root, store } = sandbox(t);
  const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
  mkdirSync(join(root, "config", "opencode", "skills"), { recursive: true });
  for (const name of ["design", "frontend"]) {
    symlinkSync(fileURLToPath(new URL(`../../skills/${name}`, import.meta.url)), join(root, "config", "opencode", "skills", name), "dir");
  }
  const s = "ses_1";
  const location = { directory: "/work" };
  await run([
    at("session.created", 1000, { sessionID: s, location }),
    at("session.execution.started", 1001, { sessionID: s }),
    at("session.skill.activated", 1002, { sessionID: s, id: "design", name: "design", text: "SECRET BODY" }),
    at("session.skill.activated", 1003, { sessionID: s, id: "mine", name: "my-own-skill", text: "x" }),
    at("session.tool.input.started", 1004, { sessionID: s, id: "call-1", name: "read" }),
    at("session.tool.called", 1005, { sessionID: s, id: "call-1", input: { filePath: skill }, executed: true }),
    at("session.tool.success", 1009, { sessionID: s, id: "call-1", content: [{ type: "text", text: "SECRET OUTPUT" }], executed: true }),
    at("session.tool.input.started", 1006, { sessionID: s, id: "call-4", name: "skill" }),
    at("session.tool.called", 1007, { sessionID: s, id: "call-4", input: { id: "frontend" }, executed: false }),
    at("session.tool.success", 1008, { sessionID: s, id: "call-4", content: [{ type: "text", text: "SECRET SKILL BODY" }], executed: false }),
    at("session.tool.input.started", 1010, { sessionID: s, id: "call-2", name: "bash" }),
    at("session.tool.called", 1011, { sessionID: s, id: "call-2", input: { command: "false" }, executed: true }),
    at("session.tool.failed", 1015, { sessionID: s, id: "call-2", error: { type: "x", message: "SECRET" } }),
    at("session.created", 1020, { sessionID: "child", parentID: s, location }),
    at("session.execution.started", 1021, { sessionID: "child" }),
    at("session.tool.input.started", 1022, { sessionID: "child", id: "call-3", name: "read" }),
    at("session.tool.called", 1023, { sessionID: "child", id: "call-3", input: { filePath: skill }, executed: true }),
    at("session.tool.success", 1024, { sessionID: "child", id: "call-3", content: [{ type: "text", text: "y" }], executed: true }),
    at("session.execution.failed", 1030, { sessionID: "child", error: { type: "x", message: "SECRET" } }),
    at("session.execution.succeeded", 1040, { sessionID: s }),
  ]);

  const events = readEvents({}, store);
  assert.ok(events.every((event) => event.host === "opencode"));
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  const seen = summary(events);
  for (const expected of [
    "session:start:::", "session:end:::", "turn:start:::", "turn:end:::",
    "skill:start:design::agent", "skill:start:frontend::agent", "tool:end:skill:success:", "tool:end:read:success:", "skill-access::engineering::", "tool:end:shell:failure:",
    "subagent:start:other::", "subagent:end:other:failure:",
  ]) assert.ok(seen.includes(expected), `${expected} in ${seen.join(", ")}`);
  assert.equal(events.filter((event) => event.kind === "turn" && event.phase === "start").length, 1);
  assert.equal(seen.filter((line) => line.startsWith("skill:start:")).length, 4); // The child has its own engineering activation.
  assert.equal(seen.some((line) => line.includes("my-own-skill")), false);
  const text = JSON.stringify(events);
  for (const leaked of ["SECRET", "ses_1", "call-1"]) assert.equal(text.includes(leaked), false);
});

test("the OpenCode plugin keeps working when the event stream or recorder fails", async (t) => {
  sandbox(t);
  await run([], { event: { subscribe: () => { throw new Error("no stream"); } } });
  await run([], { event: { subscribe: async function* () { throw new Error("stream dropped"); } } });
  await run([null as never, { type: "session.tool.success", data: null } as never, { type: "session.created", data: { sessionID: 3 } } as never]);
  await run([], { event: undefined });
});

test("a session first observed after creation has unknown ancestry", async (t) => {
  const { store } = sandbox(t);
  await run([
    at("session.execution.started", 1001, { sessionID: "existing" }),
    at("session.skill.activated", 1002, { sessionID: "existing", name: "agentkit:design" }),
  ]);
  const skill = readEvents({}, store).find(e => e.kind === "skill");
  assert.equal(skill?.role, "unknown");
  assert.equal(skill?.actorKey, undefined);
});

test("OpenCode fallback timestamps cannot earn native turn credit", async t => {
  const { store } = sandbox(t);
  await run([at("session.execution.started", 1001, { sessionID: "existing" }, { id: undefined })]);
  assert.equal(readEvents({}, store).find(e => e.kind === "turn")?.attribution, "inferred");
});

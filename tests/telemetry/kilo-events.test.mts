import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import plugin from "../../hooks/kilo/server.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

function sandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit-kilo-telemetry-"));
  const prior = { state: process.env.XDG_STATE_HOME, home: process.env.HOME, profile: process.env.USERPROFILE };
  process.env.XDG_STATE_HOME = join(root, "state");
  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
  process.env.HOME = join(root, "home");
  process.env.USERPROFILE = join(root, "home");
  t.after(() => {
    for (const [name, value] of [["XDG_STATE_HOME", prior.state], ["HOME", prior.home], ["USERPROFILE", prior.profile]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  return { root, store: join(root, "state", "agentkit", "telemetry") };
}

test("the Kilo plugin records sessions, turns, tools, skills and subagents for Analytics", async (t) => {
  const { root, store } = sandbox(t);
  const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
  mkdirSync(join(root, "home", ".kilo", "skills"), { recursive: true });
  symlinkSync(fileURLToPath(new URL("../../skills/design", import.meta.url)), join(root, "home", ".kilo", "skills", "design"), process.platform === "win32" ? "junction" : "dir");
  const hooks = await plugin.server({ client: { session: { get: async () => ({ data: {} }) } }, directory: "/work" } as never) as Record<string, (...args: never[]) => Promise<void>>;
  const call = (name: string, ...args: unknown[]) => hooks[name]?.(...args as never[]);

  await call("event", { event: { type: "session.created", properties: { info: { id: "ses_1", directory: "/work" } } } });
  await call("chat.message", { sessionID: "ses_1", messageID: "m1" }, { parts: [{ type: "text", text: "SECRET PROMPT" }] });
  await call("tool.execute.before", { tool: "read", sessionID: "ses_1", callID: "c1" }, { args: { filePath: skill } });
  await call("tool.execute.after", { tool: "read", sessionID: "ses_1", callID: "c1" }, { title: "t", output: "SECRET OUTPUT", metadata: {} });
  await call("tool.execute.before", { tool: "skill", sessionID: "ses_1", callID: "c2" }, { args: { name: "design" } });
  await call("tool.execute.after", { tool: "skill", sessionID: "ses_1", callID: "c2" }, { title: "t", output: "SECRET BODY", metadata: {} });
  await call("tool.execute.before", { tool: "skill", sessionID: "ses_1", callID: "c3" }, { args: { name: "my-own-skill" } });
  await call("tool.execute.after", { tool: "skill", sessionID: "ses_1", callID: "c3" }, { title: "t", output: "x", metadata: {} });
  await call("event", { event: { type: "message.part.updated", properties: { part: { type: "tool", tool: "bash", callID: "c4", sessionID: "ses_1", state: { status: "error", input: { command: "false" }, error: "SECRET" } } } } });
  await call("event", { event: { type: "session.created", properties: { info: { id: "child", parentID: "ses_1", directory: "/work" } } } });
  await call("event", { event: { type: "session.idle", properties: { sessionID: "child" } } });
  await call("event", { event: { type: "session.idle", properties: { sessionID: "ses_1" } } });
  await call("event", { event: { type: "session.deleted", properties: { info: { id: "ses_1" } } } });

  const events = readEvents({}, store);
  assert.ok(events.every((event) => event.host === "kilo"));
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  const seen = events.map(({ kind, phase, name, outcome, origin }) => [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));
  for (const expected of [
    "session:start:::", "session:end:::", "turn:start:::", "turn:end:::", "tool:end:read:success:", "skill-access::engineering::",
    "skill:start:design::agent", "tool:end:shell:failure:", "subagent:start:other::", "subagent:end:other:success:",
  ]) assert.ok(seen.includes(expected), `${expected} in ${seen.join(", ")}`);
  assert.equal(seen.filter((line) => line.startsWith("skill:start:")).length, 2);
  const text = JSON.stringify(events);
  for (const leaked of ["SECRET", "ses_1", "my-own-skill"]) assert.equal(text.includes(leaked), false);
});

test("the Kilo plugin keeps working when recording fails", async (t) => {
  sandbox(t);
  const hooks = await plugin.server({ client: { session: { get: async () => ({ data: {} }) } } } as never) as Record<string, (...args: never[]) => Promise<void>>;
  await hooks.event?.(undefined as never);
  await hooks.event?.({ event: { type: "session.idle", properties: null } } as never);
  await hooks["tool.execute.before"]?.(undefined as never, undefined as never);
  await hooks["tool.execute.after"]?.({ tool: 3 } as never, null as never);
});

test("a failed Kilo subagent session records its end as an error", async (t) => {
  const { store } = sandbox(t);
  const hooks = await plugin.server({ client: { session: { get: async () => ({ data: {} }) } }, directory: "/work" } as never) as Record<string, (...args: never[]) => Promise<void>>;
  await hooks.event?.({ event: { type: "session.created", properties: { info: { id: "root", directory: "/work" } } } } as never);
  await hooks.event?.({ event: { type: "session.created", properties: { info: { id: "child", parentID: "root", directory: "/work" } } } } as never);
  await hooks.event?.({ event: { type: "session.error", properties: { sessionID: "child" } } } as never);
  const ended = readEvents({}, store).filter((event) => event.kind === "subagent" && event.phase === "end");
  assert.deepEqual(ended.map((event) => event.outcome), ["failure"]);
});

test("Kilo message identity survives adapter restarts and absent message IDs stay inferred", async t => {
  const { store } = sandbox(t);
  for (const messageID of ["first", "second", undefined]) {
    const hooks = await plugin.server({ client: { session: { get: async () => ({ data: {} }) } } } as never) as Record<string, (...args: never[]) => Promise<void>>;
    await hooks["chat.message"]?.({ sessionID: "existing", messageID } as never, { parts: [] } as never);
  }
  const turns = readEvents({}, store).filter(e => e.kind === "turn");
  assert.equal(new Set(turns.map(e => e.turnKey)).size, 3);
  assert.deepEqual(turns.map(e => e.attribution), ["native", "native", "inferred"]);
});

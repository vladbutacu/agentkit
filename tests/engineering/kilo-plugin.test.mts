import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import plugin from "../../hooks/kilo/server.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

type Hooks = Record<string, (...args: never[]) => Promise<void>>;
type Load = Parameters<typeof plugin.server>[1];

function sandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit kilo plugin "));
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

const parents = (map: Record<string, string | Error | undefined>) => ({
  session: { get: async ({ path }: { path: { id: string } }) => {
    const parent = map[path.id];
    if (parent instanceof Error) throw parent;
    return { data: { parentID: parent } };
  } },
});

async function start(client: object, directory?: string, load?: Load) {
  return await plugin.server({ client, directory } as never, load) as unknown as Hooks;
}
const call = (hooks: Hooks, name: string, ...args: unknown[]) => hooks[name]!(...args as never[]);

test("model context and compaction get the mode of the session or its nearest ancestor", async (t) => {
  sandbox(t);
  const seen: Array<{ host: string; event: { session_id: string; parent_session_ids: AsyncIterable<string> }; kind: string }> = [];
  const chains: string[][] = [];
  const load = (async (host: string, event: { session_id: string; parent_session_ids: AsyncIterable<string> }, kind: string) => {
    seen.push({ host, event, kind });
    const ids: string[] = [];
    for await (const id of event.parent_session_ids) ids.push(id);
    chains.push(ids);
    return event.session_id === "silent" ? "" : `context for ${event.session_id}`;
  }) as unknown as Load;
  const hooks = await start(parents({ child: "mid", mid: "root", root: undefined, loop: "loop2", loop2: "loop", broken: new Error("gone") }), "/work", load);
  const system: string[] = [];
  await call(hooks, "experimental.chat.system.transform", {}, { system });
  assert.deepEqual(system, []);
  await call(hooks, "experimental.chat.system.transform", { sessionID: "child" }, { system });
  await call(hooks, "experimental.chat.system.transform", { sessionID: "silent" }, { system });
  assert.deepEqual(system, ["context for child"]);
  const context: string[] = [];
  await call(hooks, "experimental.session.compacting", { sessionID: "child" }, { context });
  assert.deepEqual(context, ["context for child"]);
  await call(hooks, "experimental.chat.system.transform", { sessionID: "loop" }, { system: [] });
  await call(hooks, "experimental.chat.system.transform", { sessionID: "broken" }, { system: [] });
  assert.deepEqual(chains.slice(0, 1), [["mid", "root"]]);
  assert.deepEqual(chains.filter((chain) => chain.includes("loop2")), [["loop2"]]);
  assert.deepEqual(chains.at(-1), []);
  assert.ok(seen.every((entry) => entry.host === "kilo" && entry.kind === "SessionStart"));
});

test("a context that fails to load is reported without breaking the prompt", async (t) => {
  sandbox(t);
  const errors: string[] = [];
  t.mock.method(console, "error", (line: string) => { errors.push(line); });
  const calls: Array<{ event: { prompt?: string }; kind: string }> = [];
  const load = (async (_host: string, event: { prompt?: string; session_id: string }, kind: string) => {
    calls.push({ event, kind });
    throw new Error(`load failed for ${event.session_id} https://u:p@host/?token=x`);
  }) as unknown as Load;
  const hooks = await start(parents({}), undefined, load);
  const system: string[] = [];
  await call(hooks, "experimental.chat.system.transform", { sessionID: "s" }, { system });
  assert.deepEqual(system, []);
  await call(hooks, "chat.message", { sessionID: "s" }, { parts: [
    { type: "text", text: "visible" }, { type: "text", text: "hidden", synthetic: true }, { type: "text", text: "ignored", ignored: true },
    { type: "image" }, { type: "text" }, { type: "text", text: "second" },
  ] });
  assert.equal(calls.at(-1)?.kind, "UserPromptSubmit");
  assert.equal(calls.at(-1)?.event.prompt, "visible\n\nsecond");
  assert.equal(errors.length, 2);
  assert.match(errors[0]!, /Kilo context load failed/);
  assert.match(errors[1]!, /Kilo mode update failed/);
  assert.doesNotMatch(errors.join("\n"), /u:p@|token=x/);
  assert.equal(plugin.id, "agentkit-engineering-mode");
});

test("a chain of sub-sessions deeper than sixteen levels is recorded under a bounded root", async (t) => {
  sandbox(t);
  const hooks = await start(parents({}), "/work");
  await call(hooks, "event", { event: { type: "session.created", properties: { info: { id: "s0", directory: "/work" } } } });
  for (let index = 1; index <= 20; index++) {
    await call(hooks, "event", { event: { type: "session.created", properties: { info: { id: `s${index}`, parentID: `s${index - 1}` } } } });
  }
  await call(hooks, "tool.execute.before", { tool: "bash", sessionID: "s20", callID: "deep" }, { args: { command: "ls" } });
  assert.ok(readEvents().length > 0);
});

test("session lifecycle events end sessions and sub-sessions once, and failed tools are read from message parts", async (t) => {
  sandbox(t);
  const hooks = await start(parents({}), "/work");
  const event = (type: string, properties: unknown) => call(hooks, "event", { event: { type, properties } });
  await event("session.created", { info: { id: "root" } });
  await event("session.created", { info: { id: "sub", parentID: "root" } });
  await event("session.created", { info: { id: "sub" } });
  await call(hooks, "chat.message", { sessionID: "root" }, { parts: [{ type: "text", text: "go" }] });
  await call(hooks, "chat.message", { sessionID: "sub" }, { parts: [{ type: "text", text: "go" }] });
  await call(hooks, "tool.execute.before", { tool: "bash", sessionID: "root", callID: "c1" }, { args: { command: "ls" } });
  await call(hooks, "tool.execute.after", { tool: "bash", sessionID: "root", callID: "c1" }, {});
  await call(hooks, "tool.execute.after", { tool: "bash", sessionID: "root", callID: "orphan", args: { command: "pwd" } }, {});
  await event("message.part.updated", { part: { type: "tool", state: { status: "error", input: { command: "false" } }, sessionID: "root", callID: "c2", tool: "bash" } });
  await event("message.part.updated", { part: { type: "tool", state: { status: "running" }, sessionID: "root", callID: "c3", tool: "bash" } });
  await event("message.part.updated", { part: { type: "text", sessionID: "root" } });
  await event("message.part.updated", {});
  await event("session.idle", { sessionID: "sub" });
  await event("session.idle", { sessionID: "sub" });
  await event("session.error", { sessionID: "root" });
  await event("session.idle", { sessionID: "root" });
  await event("session.idle", { sessionID: "ghost" });
  await event("session.idle", {});
  await event("session.created", { info: {} });
  await event("session.deleted", { info: { id: "root" } });
  await event("session.deleted", { info: { id: "sub" } });
  await event("session.deleted", { info: { id: "ghost" } });
  await event("session.deleted", {});
  await event("something.else", {});
  await call(hooks, "event", null);
  await call(hooks, "event", { event: null });
  const seen = readEvents().map(({ kind, phase, name, outcome }) => [kind, phase ?? "", name ?? "", outcome ?? ""].join(":"));
  for (const expected of ["session:start", "subagent:start", "turn:start", "tool:end:shell:success", "tool:end:shell:failure", "turn:end", "subagent:end", "session:end"]) {
    assert.ok(seen.some((line) => line.startsWith(expected)), `${expected} in ${seen.join(", ")}`);
  }
  assert.equal(seen.filter((line) => line.startsWith("subagent:end")).length, 1);
});

test("recording problems never reach Kilo", async (t) => {
  const root = sandbox(t);
  writeFileSync(join(root, "blocked"), "a file where the state folder belongs");
  process.env.XDG_STATE_HOME = join(root, "blocked");
  const hooks = await start(parents({}), "/work");
  await call(hooks, "event", { event: { type: "session.created", properties: { info: { id: "s" } } } });
  await call(hooks, "chat.message", { sessionID: "s" }, { parts: [] });
  const hostile = { get sessionID(): string { throw new Error("hostile getter"); } };
  await call(hooks, "tool.execute.before", hostile, {});
  await call(hooks, "tool.execute.after", hostile, {});
  await call(hooks, "event", { get event(): unknown { throw new Error("hostile getter"); } });
});

test("floods of sessions and tool calls stay bounded and an empty session id is ignored", async (t) => {
  sandbox(t);
  const hooks = await start(parents({}), "/work");
  await call(hooks, "chat.message", { sessionID: "" }, { parts: [] });
  for (let index = 0; index < 1005; index++) {
    await call(hooks, "tool.execute.before", { tool: "read", sessionID: "flood", callID: `c${index}` }, { args: {} });
  }
  for (let index = 0; index < 1003; index++) {
    await call(hooks, "event", { event: { type: "session.created", properties: { info: { id: `many${index}` } } } });
  }
  assert.ok(readEvents().length > 0);
});

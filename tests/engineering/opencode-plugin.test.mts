import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import server from "../../hooks/opencode/server.js";
import { sessionStats } from "../../hooks/opencode/session-stats.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

type Event = Record<string, unknown>;

function sandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit opencode plugin "));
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

const at = (type: string, created: number | undefined, data: Event, extra: Event = {}) => ({ id: `${type}-${created}`, type, created, data, ...extra });
const kinds = (events: ReturnType<typeof readEvents>) => events.map(({ kind, phase, name, outcome }) => [kind, phase ?? "", name ?? "", outcome ?? ""].join(":"));

async function replay(events: unknown[], options: { subscribe?: unknown; extra?: Record<string, unknown> } = {}) {
  const context = {
    storage: { get: () => undefined, set: () => undefined },
    session: { get: () => ({}), hook: () => undefined },
    command: { transform: () => undefined },
    event: options.subscribe === null ? undefined : { subscribe: options.subscribe ?? (async function* () { for (const event of events) yield event; }) },
    ...options.extra,
  };
  const cleanup = await server.setup(context as never);
  if (typeof cleanup === "function") await cleanup();
}

test("OpenCode events become sessions, turns, tools, skills and subagents without prompts or output", async (t) => {
  sandbox(t);
  const s = "ses_1";
  const child = "ses_2";
  await replay([
    at("session.created", 1000, { sessionID: s, location: { directory: "/work" } }),
    at("session.created", 1000, { sessionID: s }),
    at("session.execution.started", 1001, { sessionID: s }, { id: "turn-a" }),
    at("session.created", 1002, { sessionID: child, parentID: s }, { location: { directory: "/child" } }),
    at("session.execution.started", 1003, { sessionID: child }),
    at("session.tool.input.started", 1004, { sessionID: s, id: "c1", name: "bash" }),
    at("session.tool.called", 1005, { sessionID: s, id: "c1", input: { command: "echo SECRET" } }),
    at("session.tool.success", 1009, { sessionID: s, id: "c1", content: "SECRET OUTPUT" }),
    at("session.tool.called", 1010, { sessionID: s, id: "c2", input: "not an object" }),
    at("session.tool.failed", 1005, { sessionID: s, id: "c2" }),
    at("session.tool.input.started", 1011, { sessionID: s, name: "no id" }),
    at("session.execution.failed", 1012, { sessionID: child }),
    at("session.execution.succeeded", 1013, { sessionID: s }),
    at("session.execution.interrupted", 1014, { sessionID: s }),
    at("session.execution.failed", 1015, { sessionID: s }),
    at("session.execution.started", undefined, { sessionID: "late" }),
    at("session.deleted", 1016, { sessionID: child }),
    at("session.archived", 1017, { sessionID: s }),
    at("session.unknown", 1018, { sessionID: s }),
    at("session.skill.activated", 1019, { sessionID: s, name: "design" }),
    { type: "session.created", created: 1020, data: { sessionID: "noid-parent" } },
    { type: "session.created", created: 1021, data: { sessionID: "noid-child", parentID: "noid-parent" } },
    { type: "session.execution.started", data: { sessionID: "noid-parent" } },
    { type: "session.execution.started", created: 4, location: { directory: "/started" }, data: { sessionID: "preexisting" } },
    { type: "session.execution.started", created: 5, data: { sessionID: "noid-parent" } },
    at("session.execution.succeeded", 1022, { sessionID: "noid-child" }),
    at("session.execution.failed", 1023, { sessionID: "noid-child" }),
    at("session.created", 1024, { sessionID: "gone-child", parentID: "noid-parent" }),
    at("session.deleted", 1025, { sessionID: "gone-child" }),
    { get type(): string { throw new Error("hostile getter"); }, data: { sessionID: s } },
    null, 5, { type: "session.created" }, { type: "session.created", data: {} }, { type: 5, data: { sessionID: s } },
  ]);
  const seen = kinds(readEvents());
  for (const expected of ["session:start::", "turn:start::", "subagent:start:other:", "subagent:end:other:failure", "tool:end:shell:success", "session:end::"]) {
    assert.ok(seen.some((line) => line.startsWith(expected.replace(/:$/, ""))), `${expected} in ${seen.join(", ")}`);
  }
  assert.equal(JSON.stringify(readEvents()).includes("SECRET"), false);
});

test("a plugin without an event source, with a failing one, or with an unwritable store still returns control", async (t) => {
  const root = sandbox(t);
  await replay([], { subscribe: null });
  await replay([], { subscribe: () => { throw new Error("subscription failed"); } });
  await replay([], { subscribe: async function* () { yield at("session.created", 1, { sessionID: "x" }); throw new Error("stream dropped"); } });
  writeFileSync(join(root, "blocked"), "a file where the state folder belongs");
  process.env.XDG_STATE_HOME = join(root, "blocked");
  await replay([at("session.created", 1, { sessionID: "y" }), at("session.execution.started", 2, { sessionID: "y" })]);
});

test("a long chain of sub-sessions and a flood of sessions and tools stay bounded", async (t) => {
  sandbox(t);
  const events: unknown[] = [at("session.created", 1, { sessionID: "s0" })];
  for (let index = 1; index <= 20; index++) events.push(at("session.created", 1, { sessionID: `s${index}`, parentID: `s${index - 1}` }));
  events.push(at("session.tool.called", 2, { sessionID: "s20", id: "deep", input: {} }));
  for (let index = 0; index < 1005; index++) events.push(at("session.tool.input.started", 3, { sessionID: "flood", id: `t${index}`, name: "bash" }));
  for (let index = 0; index < 1003; index++) events.push(at("session.created", 4, { sessionID: `many${index}` }));
  await replay(events);
  assert.ok(readEvents().length > 0);
});

test("the stream is stopped promptly when the plugin shuts down, even if the stream never ends", async (t) => {
  sandbox(t);
  const cleanup = await server.setup({
    storage: { get: () => undefined, set: () => undefined }, session: { get: () => ({}), hook: () => undefined }, command: { transform: () => undefined },
    event: { subscribe: async function* (signal: AbortSignal) { yield at("session.created", 1, { sessionID: "live" }); await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve())); } },
  } as never);
  assert.equal(typeof cleanup, "function");
  await (cleanup as () => Promise<void>)();
});

function engineering(extra: Record<string, unknown> = {}) {
  const hooks = new Map<string, (event: { sessionID: string; system: Array<{ type: string; text: string }> }) => Promise<void>>();
  const commands: Array<{ name: string; execute: (input: { sessionID: string; prompt: { text?: string } }) => Promise<void> }> = [];
  const store = new Map<string, unknown>();
  const parents = new Map<string, string | undefined>();
  const context = {
    storage: { get: async (key: string) => store.get(key), set: async (key: string, value: unknown) => { store.set(key, value); } },
    session: {
      hook: async (name: string, handler: never) => { hooks.set(name, handler); },
      get: async ({ sessionID }: { sessionID: string }) => { if (parents.get(sessionID) === "throw") throw new Error("gone"); return { parentID: parents.get(sessionID) }; },
    },
    command: { transform: async (change: (editor: { add: (command: never) => void }) => void) => { change({ add: (command) => commands.push(command) }); } },
    ...extra,
  };
  return { context, hooks, commands, store, parents };
}

test("the engineering mode is set by command, inherited down the session tree and written into context", async (t) => {
  sandbox(t);
  const { context, hooks, commands, store, parents } = engineering();
  assert.equal(await server.setup(context as never) instanceof Function, true);
  assert.deepEqual([...hooks.keys()].sort(), ["compaction", "context"]);
  const [command] = commands;
  assert.equal(command?.name, "engineering-mode");
  await assert.rejects(command!.execute({ sessionID: "a", prompt: { text: "extreme" } }), /Use \/engineering-mode lite, full, ultra, or off\./);
  await assert.rejects(command!.execute({ sessionID: "a", prompt: {} }), /Use \/engineering-mode/);
  await command!.execute({ sessionID: "root", prompt: { text: " ultra " } });
  assert.equal(store.get("engineering-mode/root"), "ultra");
  const system = async (session: string, hook = "context") => {
    const event = { sessionID: session, system: [] as Array<{ type: string; text: string }> };
    await hooks.get(hook)!(event);
    return event.system.map((entry) => entry.text).join("\n");
  };
  assert.match(await system("alone"), /mode: full\./);
  parents.set("child", "root");
  parents.set("grandchild", "child");
  assert.match(await system("grandchild", "compaction"), /mode: ultra\./);
  parents.set("loop-a", "loop-b");
  parents.set("loop-b", "loop-a");
  assert.match(await system("loop-a"), /mode: full\./);
  parents.set("broken", "throw");
  assert.match(await system("broken"), /mode: full\./);
  await command!.execute({ sessionID: "silent", prompt: { text: "off" } });
  assert.match(await system("silent"), /mode: off\./);
});

test("a rules file that cannot be read is reported and leaves the model request alone", async (t) => {
  sandbox(t);
  const { context, hooks } = engineering();
  const errors: string[] = [];
  t.mock.method(console, "error", (line: string) => { errors.push(line); });
  const readFile = fsPromises.readFile;
  t.mock.method(fsPromises, "readFile", async (...args: Parameters<typeof readFile>) => {
    if (String(args[0]).endsWith("engineering-mode.md")) throw new Error("rules unreadable");
    return readFile(...args);
  });
  syncBuiltinESMExports();
  try {
    await server.setup(context as never);
    const event = { sessionID: "x", system: [] as Array<{ type: string; text: string }> };
    await hooks.get("context")!(event);
    assert.deepEqual(event.system, []);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.match(errors[0] ?? "", /could not prepare Agentkit engineering context: rules unreadable/);
});

test("session stats add up tokens, cost, turns and the time between work and idle", () => {
  assert.deepEqual(sessionStats(), {});
  assert.deepEqual(sessionStats(null, null), {});
  assert.deepEqual(sessionStats({ cost: 1.5 }), { cost: 1.5 });
  assert.deepEqual(sessionStats({ cost: 2, tokens: { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } } }), { cost: 2, tokens: 15 });
  const messages = [
    { type: "user", time: { created: 1 } }, { type: "assistant", time: { created: 100 } }, { type: "assistant", time: { created: 150 } },
    { type: "idle", time: { created: 400 } }, { type: "idle", time: { created: 500 } },
    { type: "user", time: { created: 600 } }, { type: "assistant", time: { created: 700 } }, { type: "idle", time: { created: 650 } },
    { type: "assistant", time: { created: 800 } }, { type: "idle", time: { created: 1000 } }, { type: "other", time: { created: 1 } },
  ];
  assert.deepEqual(sessionStats(undefined, messages), { turns: 2, busyMs: 500 });
  assert.deepEqual(sessionStats(undefined, []), { turns: 0 });
});

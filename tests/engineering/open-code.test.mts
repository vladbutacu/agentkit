import assert from "node:assert/strict";
import test from "node:test";
import server from "../../hooks/opencode/server.js";
import { sessionStats } from "../../hooks/opencode/session-stats.mjs";

test("applies the mode to future context, compaction, and child sessions", async () => {
  const hooks = new Map<string, (event: { sessionID: string; system: { type: "text"; text: string }[] }) => Promise<void>>();
  const modes = new Map<string, string>();
  const commands = new Map<string, { execute(input: { sessionID: string; prompt: { text: string } }): Promise<void> }>();
  const sessions = new Map<string, { parentID?: string }>([["parent", {}], ["child", { parentID: "parent" }], ["other", {}]]);
  await server.setup({
    storage: { get: (key) => modes.get(key), set: (key, value) => { modes.set(key, value); } },
    session: {
      get: ({ sessionID }) => sessions.get(sessionID) ?? {},
      hook: (name, fn) => { hooks.set(name, fn); },
    },
    command: { transform: (fn) => fn({ add: (command) => { commands.set(command.name, command); } }) },
  });

  async function context(sessionID: string, name = "context") {
    const event = { sessionID, system: [{ type: "text" as const, text: "Project rules" }] };
    const hook = hooks.get(name);
    assert.ok(hook);
    await hook(event);
    return event.system.map((part) => part.text);
  }

  assert.match((await context("parent"))[1] ?? "", /Agentkit engineering mode: full/);
  const command = commands.get("engineering-mode");
  assert.ok(command);
  await command.execute({ sessionID: "parent", prompt: { text: "ultra" } });
  assert.match((await context("child"))[1] ?? "", /Question unnecessary scope/);
  assert.match((await context("parent", "compaction"))[1] ?? "", /Agentkit engineering mode: ultra/);
  assert.match((await context("other"))[1] ?? "", /Agentkit engineering mode: full/);
  await command.execute({ sessionID: "child", prompt: { text: "off" } });
  assert.deepEqual(await context("child"), [
    "Project rules", "Agentkit engineering mode: off. Stop applying the previously injected mode.",
  ]);
  await assert.rejects(() => command.execute({ sessionID: "parent", prompt: { text: "bogus" } }), /lite/);
});

test("uses host totals and counts user turns without guessing missing values", () => {
  const session = {
    cost: 0.12,
    tokens: { input: 20, output: 5, reasoning: 2, cache: { read: 10, write: 3 } },
  };
  const messages = [
    { type: "user", time: { created: 500 } },
    { type: "assistant", time: { created: 1000 } },
    { type: "assistant", time: { created: 3000 } },
    { type: "idle", time: { created: 5000 } },
    { type: "user", time: { created: 10000 } },
    { type: "assistant", time: { created: 11000 } },
  ];
  assert.deepEqual(sessionStats(session, messages), { cost: 0.12, tokens: 40, turns: 2, busyMs: 4000 });
  assert.deepEqual(sessionStats(undefined, undefined), {});
});

import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import server from "../../hooks/opencode/server.ts";
import { sessionStats } from "../../hooks/opencode/session-stats.mts";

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

test("ancestry cycles and failed parent lookups fall back to full mode", async () => {
  const hooks = new Map<string, (event: { sessionID: string; system: { type: "text"; text: string }[] }) => Promise<void>>();
  const sessions = new Map<string, { parentID?: string }>([["cycle-a", { parentID: "cycle-b" }], ["cycle-b", { parentID: "cycle-a" }]]);
  await server.setup({
    storage: { get: () => undefined, set: () => undefined },
    session: {
      get: ({ sessionID }) => {
        if (sessionID === "broken") return Promise.reject(new Error("session unavailable"));
        return sessions.get(sessionID) ?? {};
      },
      hook: (name, fn) => { hooks.set(name, fn); },
    },
    command: { transform: (fn) => fn({ add: () => undefined }) },
  });
  for (const sessionID of ["cycle-a", "broken"]) {
    const event = { sessionID, system: [] as { type: "text"; text: string }[] };
    await hooks.get("context")?.(event);
    assert.match(event.system[0]?.text ?? "", /Agentkit engineering mode: full/);
  }
});

test("mode storage failures leave context and compaction events unchanged", async () => {
  const hooks = new Map<string, (event: { sessionID: string; system: { type: "text"; text: string }[] }) => Promise<void>>();
  const diagnostics: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => diagnostics.push(values.join(" "));
  try {
    await server.setup({
      storage: { get: () => Promise.reject(new Error("mode storage unavailable")), set: () => undefined },
      session: { get: () => undefined, hook: (name, callback) => { hooks.set(name, callback); } },
      command: { transform: (fn) => fn({ add: () => undefined }) },
    });
    for (const name of ["context", "compaction"]) {
      const event = { sessionID: name, system: [{ type: "text" as const, text: "Existing project context" }] };
      await hooks.get(name)?.(event);
      assert.deepEqual(event.system, [{ type: "text", text: "Existing project context" }]);
    }
  } finally {
    console.error = originalError;
  }
  assert.equal(diagnostics.length, 2);
  assert.ok(diagnostics.every((message) => /mode storage unavailable/.test(message)));
});

test("OpenCode registers without rules, handles off without reading them, and contains active read failures", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit opencode missing rules "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const entry = join(temp, "hooks", "opencode", "server.mjs");
  mkdirSync(dirname(entry), { recursive: true });
  for (const [source, targetPath] of [
    ["hooks/opencode/server.js", "hooks/opencode/server.mjs"],
    ["hooks/engineering/mode-policy.mjs", "hooks/engineering/mode-policy.mjs"],
    ["hooks/runtime/value.mjs", "hooks/runtime/value.mjs"],
  ] as const) {
    const target = join(temp, targetPath);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(new URL(`../../dist/${source}`, import.meta.url), target);
  }
  const isolatedServer = (await import(pathToFileURL(entry).href)).default as typeof server;

  const hooks = new Map<string, (event: { sessionID: string; system: { type: "text"; text: string }[] }) => Promise<void>>();
  const modes = new Map<string, string>([["engineering-mode/off", "off"], ["engineering-mode/enabled", "full"]]);
  const commands = new Map<string, { execute(input: { sessionID: string; prompt: { text: string } }): Promise<void> }>();
  const diagnostics: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => diagnostics.push(values.join(" "));
  try {
    await isolatedServer.setup({
      storage: { get: (key) => modes.get(key), set: (key, value) => { modes.set(key, value); } },
      session: { get: () => undefined, hook: (name, callback) => { hooks.set(name, callback); } },
      command: { transform: (fn) => fn({ add: (command) => { commands.set(command.name, command); } }) },
    });
    assert.deepEqual([...hooks.keys()], ["context", "compaction"]);
    const command = commands.get("engineering-mode");
    assert.ok(command);
    await command.execute({ sessionID: "off", prompt: { text: "off" } });
    const off = { sessionID: "off", system: [] as { type: "text"; text: string }[] };
    await hooks.get("context")?.(off);
    assert.match(off.system[0]?.text ?? "", /mode: off/);
    assert.equal(diagnostics.length, 0);

    const active = { sessionID: "enabled", system: [] as { type: "text"; text: string }[] };
    await hooks.get("context")?.(active);
    assert.deepEqual(active.system, []);
    assert.match(diagnostics[0] ?? "", /engineering-mode\.md/);
  } finally {
    console.error = originalError;
  }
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

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { assertSuccess, installerFixture, put } from "../installer/installer-fixture.mts";

test("Kilo installs an auto-discovered engineering plugin and uninstalls only its own entry", (t) => {
  const kit = installerFixture(t);
  const folder = join(kit.config, "kilo", "plugin");
  const entry = join(folder, "agentkit-engineering-mode.ts");
  const personal = join(folder, "personal.ts");
  const runtime = join(kit.repo, "hooks", "kilo", "server.mjs");
  const flags = ["--tools", "kilo", "--plugins", "none", "--delivery", "links"];
  put(runtime, "export default {}\n");
  put(personal, "export default {}\n");

  assertSuccess(kit.invoke(...flags, "--dry-run"));
  assert.equal(existsSync(entry), false);
  assertSuccess(kit.invoke(...flags));
  const installed = readFileSync(entry, "utf8");
  assert.ok(installed.includes(`export { default } from ${JSON.stringify(pathToFileURL(runtime).href)}`));
  assertSuccess(kit.invoke(...flags));
  assert.equal(readFileSync(entry, "utf8"), installed);
  const previousRuntime = pathToFileURL(join(kit.root, "previous Agentkit folder", "hooks", "kilo", "server.mjs")).href;
  put(entry, installed.replace(pathToFileURL(runtime).href, previousRuntime));
  assertSuccess(kit.invoke(...flags));
  assert.equal(readFileSync(entry, "utf8"), installed);
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(existsSync(entry), false);
  assert.equal(readFileSync(personal, "utf8"), "export default {}\n");
});

test("Kilo retains user content at the engineering plugin path", (t) => {
  const kit = installerFixture(t);
  const entry = join(kit.config, "kilo", "plugin", "agentkit-engineering-mode.ts");
  const userModule = "export default {}\n";
  put(entry, userModule);
  const result = kit.invoke("--tools", "kilo", "--plugins", "none", "--delivery", "links");
  assertSuccess(result);
  assert.match(result.stdout, /agentkit-engineering-mode\.ts/);
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(entry, "utf8"), userModule);
});

test("Kilo hook registration rejects a config subdirectory symlink outside XDG_CONFIG_HOME", (t) => {
  const kit = installerFixture(t);
  const outside = join(kit.root, "external-kilo-config");
  mkdirSync(outside, { recursive: true });
  mkdirSync(kit.config, { recursive: true });
  symlinkSync(outside, join(kit.config, "kilo"), "junction");

  const result = kit.invoke("--tools", "kilo", "--plugins", "none", "--delivery", "links");
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /parent escapes its configured root/);
  assert.equal(existsSync(join(outside, "plugin", "agentkit-engineering-mode.ts")), false);
});

test("Kilo transforms real prompts, model context and compaction with a per-session mode", async (t) => {
  const kit = installerFixture(t);
  const oldState = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = kit.env.XDG_STATE_HOME;
  t.after(() => {
    if (oldState === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = oldState;
  });
  const { default: plugin } = await import(new URL("../../hooks/kilo/server.mjs", import.meta.url).href) as
    typeof import("../../hooks/kilo/server.mjs");
  let lookups = 0;
  const hooks = await plugin.server({ client: { session: {
    get: async ({ path: { id } }) => { lookups++; return { data: {
      parentID: id === "child" ? "parent" : id === "middle" ? "root" : id === "grandchild" ? "middle" : null,
    } }; },
  } } });
  const defaultContext = { system: ["Kilo instructions"] };
  await hooks["experimental.chat.system.transform"]({ sessionID: "parent" }, defaultContext);
  assert.equal(defaultContext.system[0], "Kilo instructions");
  assert.match(defaultContext.system[1] ?? "", /^Agentkit engineering mode: full\./);

  await hooks["chat.message"]({ sessionID: "parent" }, { parts: [{ type: "text", text: "/engineering-mode ultra" }] });
  lookups = 0;
  const childContext = { system: [] as string[] };
  await hooks["experimental.chat.system.transform"]({ sessionID: "child" }, childContext);
  assert.match(childContext.system[0] ?? "", /^Agentkit engineering mode: ultra\./);
  assert.equal(lookups, 1);

  await hooks["chat.message"]({ sessionID: "root" }, { parts: [{ type: "text", text: "/engineering-mode off" }] });
  lookups = 0;
  const grandchildContext = { system: [] as string[] };
  await hooks["experimental.chat.system.transform"]({ sessionID: "grandchild" }, grandchildContext);
  assert.match(grandchildContext.system[0] ?? "", /^Agentkit engineering mode: off\./);
  assert.equal(lookups, 2);

  await hooks["chat.message"]({ sessionID: "child" }, { parts: [{ type: "text", text: "/engineering-mode off" }] });
  lookups = 0;
  const localContext = { system: [] as string[] };
  await hooks["experimental.chat.system.transform"]({ sessionID: "child" }, localContext);
  assert.match(localContext.system[0] ?? "", /^Agentkit engineering mode: off\./);
  assert.equal(lookups, 0);
  await hooks["chat.message"]({ sessionID: "child" }, { parts: [
    { type: "text", text: "/engineering-mode full", synthetic: true },
    { type: "text", text: "continue" },
  ] });
  const compacted = { context: [] as string[] };
  await hooks["experimental.session.compacting"]({ sessionID: "child" }, compacted);
  assert.equal(compacted.context.length, 1);
  assert.match(compacted.context[0] ?? "", /^Agentkit engineering mode: off\./);
  assert.match(compacted.context[0] ?? "", /Before drafting or revising text.*references\/prose\.md/);
});

test("Kilo reports context and mode-write failures while keeping hooks fail-open", async (t) => {
  const kit = installerFixture(t);
  const blockedState = join(kit.root, "state-file");
  put(blockedState, "not a directory");
  const oldState = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = blockedState;
  t.after(() => {
    if (oldState === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = oldState;
  });
  const { default: plugin } = await import(new URL("../../hooks/kilo/server.mjs", import.meta.url).href) as
    typeof import("../../hooks/kilo/server.mjs");
  const hooks = await plugin.server({ client: { session: { get: async () => ({ data: {} }) } } });
  const diagnostics: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => diagnostics.push(values.join(" "));
  const context = { system: ["Kilo instructions"] };
  try {
    await hooks["experimental.chat.system.transform"]({ sessionID: "blocked-context" }, context);
    await hooks["chat.message"]({ sessionID: "blocked-mode" }, { parts: [{ type: "text", text: "/engineering-mode ultra" }] });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(context.system, ["Kilo instructions"]);
  assert.equal(diagnostics.length, 2);
  assert.match(diagnostics[0] ?? "", /Kilo.*context load.*ENOTDIR/i);
  assert.match(diagnostics[1] ?? "", /Kilo.*mode update.*ENOTDIR/i);
});

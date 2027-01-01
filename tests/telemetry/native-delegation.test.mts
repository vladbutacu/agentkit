import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { readDelegations, delegationModels, withHistoricalNative } from "../../hooks/telemetry/delegation.mts";

test("Codex child requests enrich one lifecycle without attributing parent requests", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, fields: object, at: number) =>
    recordHook("codex", { hook_event_name, session_id: "session", ...fields }, { at, stateDirectory: dir });
  send("PostModelRequest", { model: "gpt-6", status: "completed" }, 100);
  send("SubagentStart", { agent_id: "child", model: "gpt-6" }, 110);
  send("PostModelRequest", { agent_id: "child", model: "private model", status: "failed" }, 120);
  send("PostModelRequest", { agent_id: "child", model: "gpt-6-luna", status: "completed" }, 130);
  send("PostModelRequest", { agent_id: "child", model: "gpt-6-luna", status: "completed" }, 130);
  send("SubagentStop", { agent_id: "child", status: "completed" }, 150);
  send("SubagentStop", { agent_id: "child", status: "completed" }, 150);
  const runs = readDelegations({}, dir);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.observedModel, "gpt-6-luna");
  assert.equal(runs[0]?.durationMs, 40);
  assert.equal(runs[0]?.outcome, "success");
  const rows = delegationModels(runs);
  assert.equal(rows[0]?.successes, 1);
  assert.equal(rows[0]?.medianMs, 40);
});

test("lifecycle model fields are not child evidence and unfinished runs remain distinct", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-unknown-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, agent_id: string, at: number) =>
    recordHook("codex", { hook_event_name, session_id: "session", agent_id, model: "gpt-6" }, { at, stateDirectory: dir });
  send("SubagentStart", "a", 100);
  send("SubagentStop", "a", 120);
  send("SubagentStart", "b", 130);
  const rows = delegationModels(readDelegations({}, dir));
  assert.equal(rows[0]?.observed, null);
  assert.equal(rows[0]?.endedUnknown, 1);
  assert.equal(rows[0]?.incomplete, 1);
});

test("historical lifecycles retain unknown models and ignore ends without starts in range", async t => {
  const { withHistoricalNative } = await import("../../hooks/telemetry/delegation.mts");
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-history-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, agent_id: string, at: number) =>
    recordHook("claude", { hook_event_name, session_id: "session", agent_id }, { at, stateDirectory: dir });
  send("SubagentStart", "a", 100);
  send("SubagentStop", "a", 120);
  send("SubagentStart", "b", 130);
  const runs = withHistoricalNative([], { since: 110, until: 200, host: "claude" }, dir);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.at, 130);
  assert.equal(runs[0]?.observedModel, undefined);
  assert.equal(Reflect.get(runs[0]!, "historical"), true);
  assert.equal(Reflect.get(delegationModels(runs)[0]!, "historical"), true);
});

test("mounted Codex hooks merge child evidence and lifecycle in the overview", async t => {
  const { spawnSync } = await import("node:child_process");
  const { readFileSync } = await import("node:fs");
  const { syncHooks } = await import("../../src/installer/engineering-wiring.mts");
  const { startDashboard } = await import("../../hooks/telemetry/dashboard.mts");
  const root = mkdtempSync(join(tmpdir(), "agentkit-native-mounted-"));
  const stateDirectory = join(root, "agentkit", "telemetry");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const native = JSON.parse(readFileSync(new URL("../../hooks/codex-mode.json", import.meta.url), "utf8"));
  const linked: { hooks?: Record<string, { hooks: { command: string }[] }[]> } = {};
  syncHooks(linked, "codex", true, process.cwd(), "python");
  for (const settings of [native, linked]) {
    assert.match(settings.hooks.PostModelRequest[0].hooks[0].command, /record\.mjs/);
  }
  const script = fileURLToPath(new URL("../../hooks/telemetry/record.mts", import.meta.url));
  const env = { ...process.env, XDG_STATE_HOME: root, AGENTKIT_TELEMETRY: "1", DO_NOT_TRACK: "0" };
  const send = (hook_event_name: string, fields: object, extra = {}) => {
    const result = spawnSync(process.execPath, [script, "codex"], {
      input: JSON.stringify({ hook_event_name, session_id: "session", ...fields }), encoding: "utf8", env: { ...env, ...extra },
    });
    assert.equal(result.status, 0, result.stderr);
  };
  send("SessionStart", {});
  send("SubagentStart", { agent_id: "child", agent_type: "implementer" });
  send("PostModelRequest", { agent_id: "child", model: "gpt-5.4", status: "completed", error: "private" });
  send("PostModelRequest", { agent_id: "child", model: "gpt-5.4", status: "completed" });
  send("SubagentStop", { agent_id: "child", status: "completed", duration_ms: 10 });
  send("SubagentStart", { agent_id: "disabled" }, { AGENTKIT_TELEMETRY: "0" });
  const server = await startDashboard({ stateDirectory, installationStateDirectory: root, sessionRoots: {} });
  try {
    const url = new URL(server.url);
    const get = async (host: string) => {
      const response = await fetch(new URL("/api/overview?host=" + host, url), { headers: { authorization: "Bearer " + url.hash.slice(1) } });
      assert.equal(response.status, 200);
      return await response.json() as { delegationModels: ReturnType<typeof delegationModels> };
    };
    const rows = (await get("codex")).delegationModels;
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], { delegate: "native", requested: null, observed: "gpt-5.4", count: 1,
      successes: 1, failures: 0, endedUnknown: 0, incomplete: 0, medianMs: 10 });
    assert.deepEqual((await get("claude")).delegationModels, []);
    assert.ok(!JSON.stringify(rows).includes("private"));
  } finally { await server.close(); }
});

test("failed delegation writes preserve existing lifecycle telemetry", async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readEvents } = await import("../../hooks/telemetry/store.mts");
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-failure-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, at: number) =>
    recordHook("codex", { hook_event_name, session_id: "session", agent_id: "child", status: "completed" }, { at, stateDirectory: dir });
  send("SubagentStart", 100);
  const db = new DatabaseSync(join(dir, "telemetry.sqlite"));
  try { db.exec("ALTER TABLE delegations RENAME COLUMN observed TO broken"); } finally { db.close(); }
  send("SubagentStop", 120);
  assert.deepEqual(readEvents({ kind: "subagent" }, dir).map(event => event.phase), ["start", "end"]);
});

test("missing session or child identity cannot attribute model evidence", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-identity-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  recordHook("codex", { hook_event_name: "SubagentStart", agent_id: "child" }, { stateDirectory: dir });
  recordHook("codex", { hook_event_name: "PostModelRequest", session_id: "session", model: "gpt-6", status: "completed" }, { stateDirectory: dir });
  assert.deepEqual(readDelegations({}, dir), []);
});

test("continued Codex child closes once with final duration and fresh evidence", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-continued-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, fields: object, at: number) =>
    recordHook("codex", { hook_event_name, session_id: "session", agent_id: "child", ...fields }, { at, stateDirectory: dir });
  send("SubagentStart", {}, 100);
  send("PostModelRequest", { model: "gpt-6", status: "completed" }, 110);
  send("SubagentStop", { status: "completed" }, 120);
  send("PostModelRequest", { model: "gpt-6-luna", status: "completed" }, 140);
  send("SubagentStop", { status: "completed" }, 120);
  const pending = withHistoricalNative(readDelegations({}, dir), {}, dir);
  assert.equal(pending[0]?.ended, false);
  assert.equal(pending[0]?.durationMs, undefined);
  send("SubagentStop", { status: "completed" }, 160);
  send("SubagentStop", { status: "completed" }, 160);
  const runs = readDelegations({}, dir);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.durationMs, 60);
  assert.equal(runs[0]?.observedModel, "gpt-6-luna");
  assert.equal(runs[0]?.ended, true);
});

test("unknown model on continuation clears the previous model", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-resumed-unknown-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, model: string, at: number) =>
    recordHook("codex", { hook_event_name, session_id: "session", agent_id: "child", status: "completed", model }, { at, stateDirectory: dir });
  send("SubagentStart", "gpt-6", 100);
  send("PostModelRequest", "gpt-6", 110);
  send("SubagentStop", "gpt-6", 120);
  send("PostModelRequest", "private model", 140);
  send("PostModelRequest", "gpt-6", 110);
  assert.equal(readDelegations({}, dir)[0]?.observedModel, undefined);
  assert.equal(readDelegations({}, dir)[0]?.ended, false);
});

test("Cursor records only the explicit requested child model", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-cursor-model-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, subagent_id: string, fields: object, at: number) =>
    recordHook("cursor", { hook_event_name, conversation_id: "session", subagent_id, model: "gpt-6", ...fields }, { at, stateDirectory: dir });
  send("subagentStart", "a", { subagent_model: "claude-sonnet-4-20250514" }, 100);
  send("subagentStop", "a", { status: "completed" }, 120);
  send("subagentStart", "b", { subagent_model: "private model" }, 130);
  const runs = readDelegations({}, dir);
  assert.equal(runs.length, 2);
  assert.equal(runs[0]?.requestedModel, "claude-sonnet-4-20250514");
  assert.equal(runs[0]?.observedModel, undefined);
  assert.equal(runs[1]?.requestedModel, undefined);
  assert.equal(runs[1]?.observedModel, undefined);
});

test("redelivery of the same completed child request after stop preserves the result", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-native-repeat-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const send = (hook_event_name: string, at: number) =>
    recordHook("codex", { hook_event_name, session_id: "one", agent_id: "child", turn_id: "turn",
      status: "completed", model: "gpt-6-luna" }, { at, stateDirectory: dir });
  send("SubagentStart", 100);
  send("PostModelRequest", 110);
  send("SubagentStop", 120);
  send("PostModelRequest", 150);
  assert.equal(readDelegations({}, dir)[0]?.durationMs, 20);
});

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { recordDelegation, readDelegations } from "../../hooks/telemetry/delegation.mts";

test("delegations deduplicate replies, retain interrupted runs and exclude unlinked runs from adoption", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-delegation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = { host: "pi" as const, session: "pi-session", key: "run", delegate: "pi" as const, linkKey: "codex-1", at: 1000 };
  recordDelegation({ ...base, phase: "start", requestedModel: "splash/qwen4-pi" }, dir);
  recordDelegation({ ...base, phase: "end", outcome: "success", durationMs: 20, observedModel: "secret prompt" }, dir);
  recordDelegation({ ...base, phase: "end", outcome: "success" }, dir);
  recordDelegation({ ...base, key: "lost", phase: "start", linkKey: undefined }, dir);
  const runs = readDelegations({}, dir);
  assert.equal(runs.length, 2);
  assert.equal(runs.find(r => r.outcome === "success")?.observedModel, undefined);
  assert.equal(runs.filter(r => !r.outcome).length, 1);
  assert.ok(!JSON.stringify(runs).includes("codex-1"));
  assert.ok(!JSON.stringify(runs).includes("secret prompt"));
});

test("weekly Pi adoption counts distinct linked Codex sessions, not replies", async () => {
  const { weeklyDelegations } = await import("../../hooks/telemetry/delegation.mts");
  const sessions = ["a", "b", "c", "d"].map(session => ({ session, at: 1000 }));
  const runs = ["1", "2"].map(run => ({ host: "pi", session: run, run, delegate: "pi" as const,
    at: 1000, link: "a", reply: true, outcome: "success" as const }));
  const weeks = weeklyDelegations(runs, sessions);
  assert.equal(weeks[0]?.sessions, 4);
  assert.equal(weeks[0]?.replySessions, 1);
  assert.equal(weeks[0]?.attempts, 2);
});

test("observer accepts only assistant text replies and cannot create runs", async t => {
  const { default: observer } = await import("../../hooks/pi/delegate-observer.mts");
  const dir = mkdtempSync(join(tmpdir(), "agentkit-observer-"));
  const oldState = process.env.XDG_STATE_HOME;
  const oldRun = process.env.AGENTKIT_PI_RUN;
  process.env.XDG_STATE_HOME = dir;
  process.env.AGENTKIT_PI_RUN = "run";
  t.after(() => {
    if (oldState === undefined) delete process.env.XDG_STATE_HOME; else process.env.XDG_STATE_HOME = oldState;
    if (oldRun === undefined) delete process.env.AGENTKIT_PI_RUN; else process.env.AGENTKIT_PI_RUN = oldRun;
    rmSync(dir, { recursive: true, force: true });
  });
  let emit!: (event: Record<string, unknown>) => void;
  observer({ on: (_name, handler) => { emit = handler; } });
  const reply = { message: { role: "assistant", provider: "splash", model: "qwen4-pi",
    stopReason: "stop", content: [{ type: "text", text: "private reply" }] } };
  emit(reply);
  const state = join(dir, "agentkit", "telemetry");
  assert.deepEqual(readDelegations({}, state), []);
  recordDelegation({ host: "pi", session: "run", key: "run", delegate: "pi", phase: "start" }, state);
  emit({ message: { ...reply.message, stopReason: "error" } });
  emit({ message: { ...reply.message, stopReason: "aborted" } });
  emit({ message: { ...reply.message, content: [{ type: "toolCall" }] } });
  assert.equal(readDelegations({}, state)[0]?.reply, false);
  emit(reply);
  emit(reply);
  const runs = readDelegations({}, state);
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.reply, true);
  assert.equal(runs[0]?.observedModel, "splash/qwen4-pi");
  assert.ok(!JSON.stringify(runs).includes("private reply"));
  process.env.AGENTKIT_PI_RUN = "unknown-run";
  recordDelegation({ host: "pi", session: "unknown-run", key: "unknown-run", delegate: "pi", phase: "start" }, state);
  emit({ message: { ...reply.message, provider: "private provider", model: "private model" } });
  const unknown = readDelegations({}, state).find(run => run.reply && !run.observedModel);
  assert.ok(unknown);
  assert.equal(unknown.observedModel, undefined);
});

test("an existing store without delegation tables retains its events", async t => {
  const { writeEvents, readEvents } = await import("../../hooks/telemetry/store.mts");
  const { recordedCodexWeeks, firstPiDelegation, delegationModels } = await import("../../hooks/telemetry/delegation.mts");
  const dir = mkdtempSync(join(tmpdir(), "agentkit-old-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = Date.now();
  writeEvents([{ host: "codex", session: "existing", kind: "session", phase: "start", at }], dir);
  assert.deepEqual(readDelegations({}, dir), []);
  assert.equal(firstPiDelegation(dir), undefined);
  recordDelegation({ host: "pi", session: "run", key: "run", delegate: "pi", phase: "start",
    requestedModel: "splash/qwen4-pi", at }, dir);
  assert.equal(readEvents({}, dir).length, 1);
  assert.equal(recordedCodexWeeks({}, dir)[0]?.session, "existing");
  assert.deepEqual(delegationModels(readDelegations({}, dir)), [
    { delegate: "pi", requested: "splash/qwen4-pi", observed: null, count: 1,
      successes: 0, failures: 0, endedUnknown: 0, incomplete: 1, medianMs: null },
  ]);
});

test("retention uses an index and stored model columns never contain unknown input", async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "agentkit-delegation-sql-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  recordDelegation({ host: "pi", session: "session secret", key: "key secret", delegate: "pi",
    phase: "start", requestedModel: "private requested", observedModel: "private observed", linkKey: "private link" }, dir);
  const db = new DatabaseSync(join(dir, "telemetry.sqlite"), { readOnly: true });
  try {
    const row = db.prepare("SELECT * FROM delegations").get();
    assert.ok(!JSON.stringify(row).includes("private"));
    assert.ok(!JSON.stringify(row).includes("secret"));
    const plan = db.prepare("EXPLAIN QUERY PLAN DELETE FROM delegations WHERE at < ?").all(Date.now());
    assert.ok(plan.some(row => String(row.detail).includes("delegations_by_time")));
  } finally { db.close(); }
});

test("weeks after enablement show zero adoption even with no runs in the range", async () => {
  const { weeklyDelegations } = await import("../../hooks/telemetry/delegation.mts");
  const day = 86400000;
  const first = Date.UTC(2026, 0, 5);
  const later = first + 7 * day;
  const weeks = weeklyDelegations([], [{ session: "codex", at: later }], first);
  assert.equal(weeks[0]?.sessions, 1);
  assert.equal(weeks[0]?.replySessions, 0);
  assert.deepEqual(weeklyDelegations([], [{ session: "old", at: first - 7 * day }], first), []);
});

test("enablement survives pruning and clipped weeks are marked partial", async t => {
  const { setRetention } = await import("../../hooks/telemetry/store.mts");
  const { firstPiDelegation, weeklyDelegations } = await import("../../hooks/telemetry/delegation.mts");
  const dir = mkdtempSync(join(tmpdir(), "agentkit-delegation-retention-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const day = 86400000;
  const old = Date.now() - 10 * day;
  recordDelegation({ host: "pi", session: "old", key: "old", delegate: "pi", phase: "start", at: old }, dir);
  setRetention(1, dir);
  assert.deepEqual(readDelegations({}, dir), []);
  assert.equal(firstPiDelegation(dir), old);
  const monday = Date.UTC(2026, 0, 5);
  const weeks = weeklyDelegations([], [{ session: "a", at: monday + day }, { session: "b", at: monday + 8 * day }],
    monday + day, { since: monday + day, until: monday + 9 * day });
  assert.equal(weeks[0]?.partial, true);
  assert.equal(weeks[1]?.partial, true);
});

test("midweek enablement marks the first week partial without a date filter", async () => {
  const { weeklyDelegations } = await import("../../hooks/telemetry/delegation.mts");
  const monday = Date.UTC(2026, 0, 5);
  const tuesday = monday + 86400000;
  const weeks = weeklyDelegations([], [{ session: "before", at: monday }, { session: "after", at: tuesday }], tuesday);
  assert.equal(weeks[0]?.partial, true);
  assert.equal(weeks[0]?.sessions, 2);
});

test("the overview includes launcher-only Pi and marks retention-clipped weeks", async t => {
  const { startDashboard } = await import("../../hooks/telemetry/dashboard.mts");
  const { setRetention } = await import("../../hooks/telemetry/store.mts");
  const stateDirectory = mkdtempSync(join(tmpdir(), "agentkit-pi-overview-"));
  t.after(() => rmSync(stateDirectory, { recursive: true, force: true }));
  const day = 86400000;
  const now = Date.now();
  const monday = Math.floor((now + 3 * day) / (7 * day)) * 7 * day - 3 * day;
  for (const at of [monday - 15 * day, monday - day]) {
    recordDelegation({ host: "pi", session: String(at), key: "attempt", delegate: "pi", phase: "start", at }, stateDirectory);
  }
  setRetention(Math.floor((now - monday) / day) + 4, stateDirectory);
  const server = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, sessionRoots: {} });
  try {
    const url = new URL(server.url);
    const response = await fetch(new URL("/api/overview?range=all", url), {
      headers: { authorization: "Bearer " + url.hash.slice(1) },
    });
    const data = await response.json() as { availableClients: string[]; delegationWeeks: {partial: boolean}[] };
    assert.deepEqual([data.availableClients, data.delegationWeeks.map(w => w.partial)], [["pi"], [true]]);
  } finally { await server.close(); }
});

import assert from "node:assert/strict";
import test from "node:test";
import { CoverageActivity } from "../../hooks/telemetry/coverage.mts";
import type { TelemetryEvent } from "../../hooks/telemetry/contracts.mts";

const context = { host: "codex", session: "s", turnKey: "t", actorKey: "p", role: "parent", attribution: "native", pluginVersion: "1.0.0" } as const;
const event = (at: number, kind: TelemetryEvent["kind"], extra: Partial<TelemetryEvent> = {}): TelemetryEvent => ({ ...context, at, kind, ...extra });
function coverage(events: TelemetryEvent[], since = 0) {
  const activity = new CoverageActivity(since, 100);
  events.forEach(e => activity.add(e));
  return activity.finish(() => undefined);
}
test("a direct read before the window belongs to a completed boundary turn", () => {
  const result = coverage([event(5, "turn", { phase: "start" }),
    event(6, "reference-read", { name: "engineering/debugging", readEvidence: "access" }),
    event(15, "turn", { phase: "end" })], 10);
  assert.equal(result.reads.direct, 1);
  assert.equal(result.reads.unmatched, 1);
});
test("turn version cohorts require a read from that version", () => {
  const result = coverage([event(1, "turn", { phase: "start" }),
    event(2, "skill", { phase: "start", name: "engineering" }),
    event(3, "reference-read", { name: "engineering/debugging", readEvidence: "access", pluginVersion: undefined }),
    event(4, "turn", { phase: "end" })]);
  assert.deepEqual(result.turn, { matched: 1, total: 1 });
  assert.deepEqual(result.versions.find(v => v.id === "1.0.0")?.turn, { matched: 0, total: 1 });
});
test("a direct read between completed activations precedes the next one", () => {
  const result = coverage([event(1, "turn", { phase: "start" }),
    event(2, "skill", { phase: "start", name: "engineering" }), event(3, "turn", { phase: "end" }),
    event(4, "turn", { phase: "start", turnKey: "u" }),
    event(5, "reference-read", { turnKey: "u", name: "engineering/debugging", readEvidence: "access" }),
    event(6, "turn", { phase: "end", turnKey: "u" }),
    event(7, "turn", { phase: "start", turnKey: "v" }),
    event(8, "skill", { phase: "start", name: "engineering", turnKey: "v" }),
    event(9, "turn", { phase: "end", turnKey: "v" })]);
  assert.equal(result.reads.earlier, 1);
  assert.equal(result.reads.unmatched, 0);
});
test("an incomplete activation cannot make a direct read earlier", () => {
  const result = coverage([event(1, "turn", { phase: "start" }),
    event(2, "reference-read", { name: "engineering/debugging", readEvidence: "access" }),
    event(3, "turn", { phase: "end" }),
    event(4, "skill", { phase: "start", name: "engineering", turnKey: "open" })]);
  assert.equal(result.reads.earlier, 0);
  assert.equal(result.reads.unmatched, 1);
});

test("ambiguous turns and unidentified activations cannot earn exact credit", () => {
  const activity = new CoverageActivity(undefined, undefined);
  for (const e of [event(1, "turn", { phase: "start" }), event(2, "turn", { phase: "start" }),
    event(4, "skill", { phase: "start", name: "engineering" }),
    event(3, "skill", { phase: "start", name: "engineering", role: "unknown", actorKey: undefined }),
    event(5, "turn", { phase: "end" })]) activity.add(e);
  const result = activity.finish(() => undefined);
  assert.deepEqual(result.turn, { matched: 0, total: 0 });
  assert.deepEqual(result.excluded, { unknown: 1, inferred: 0, incomplete: 1 });
});

test("unknown versions do not prevent an exact match within an identified turn", () => {
  const activity = new CoverageActivity(undefined, undefined);
  for (const e of [event(1, "turn", { phase: "start" }),
    event(2, "skill", { phase: "start", name: "engineering", pluginVersion: undefined }),
    event(3, "reference-read", { name: "engineering/debugging", readEvidence: "access", pluginVersion: undefined }),
    event(4, "turn", { phase: "end" })]) activity.add(e);
  assert.deepEqual(activity.finish(() => undefined).versions.find(v => v.id === "unknown")?.turn, { matched: 1, total: 1 });
});

test("open-ended windows request only retained evidence for clipped turns", () => {
  const activity = new CoverageActivity(5, undefined);
  activity.add(event(8, "turn", { phase: "end" }));
  assert.deepEqual(activity.boundaryScopes(), [{ host: "codex", session: "s", turnKey: "t" }]);
});

test("session chart buckets match independently filtered daily coverage", () => {
  const events = [
    event(1, "skill", { phase: "start", name: "engineering" }),
    event(11, "skill", { phase: "start", name: "engineering" }),
    event(21, "reference-read", { name: "engineering/debugging", readEvidence: "access" }),
    event(22, "skill", { phase: "start", name: "engineering" }),
    event(23, "skill", { phase: "start", name: "engineering", session: "other" }),
  ];
  const buckets = Array.from({ length: 3 }, () => ({ routeStarts: 0, routed: 0,
    coverage: { session: { matched: 0, total: 0 }, turn: { matched: 0, total: 0 } } }));
  const activity = new CoverageActivity(0, 30);
  events.forEach(e => activity.add(e));
  assert.deepEqual(activity.finish(at => buckets[Math.floor(at / 10)]).session, { matched: 1, total: 2 });
  for (let day = 0; day < 3; day++) {
    const daily = new CoverageActivity(day * 10, (day + 1) * 10);
    events.filter(e => Math.floor(e.at / 10) === day).forEach(e => daily.add(e));
    assert.deepEqual(buckets[day]?.coverage.session, daily.finish(() => undefined).session);
  }
});

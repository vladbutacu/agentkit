import { coverageFixture } from "./coverage-fixture.mts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawHeatmap } from "../../hooks/telemetry/heatmap.js";
const { drawAdoptionTrend, drawDeltas, drawReferences, drawSkillInsights, loadEvaluation, routingChecks, summarizeRouting } = await import(new URL("../../dist/hooks/telemetry/skill-insights.js", import.meta.url).href) as typeof import("../../hooks/telemetry/skill-insights.js");
import { FakeDocument, FakeNode } from "./fake-dom.mts";

const asDoc = (doc: FakeDocument) => doc as unknown as Document;
const noHosts = { claude: 0, codex: 0, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0 };

function overview(extra: Record<string, unknown> = {}): any {
  return {
    coverage: coverageFixture(), actions: [], routing: [], subagentReads: [], versions: [], references: [], sessionHosts: { ...noHosts },
    counts: { skills: 0 }, series: [], availableClients: [], intervalDays: 1, seriesIntervalMs: 86_400_000, ...extra,
  };
}

test("the skill table shows session and turn coverage without threshold colors", () => {
  const doc = new FakeDocument();
  const actions = ["design", "audit", "frontend", "writing"].map(name => ({ kind: "skill", name, count: 4 }));
  const counts = coverageFixture(17, 30);
  const skills = ["design", "audit", "frontend"].map(id => ({ ...counts, id }));
  drawSkillInsights(asDoc(doc), overview({ actions, coverage: { ...counts, skills } }), () => {});
  const rows = doc.node("skill-rows").children;
  const rate = (name: string) => rows.find(row => row.children[0]!.textContent === name)!.children[2]!;
  assert.equal(rate("design").classes.has("good"), false);
  assert.equal(rate("audit").classes.has("warn"), false);
  assert.equal(rate("frontend").classes.has("bad"), false);
  assert.equal(rate("writing").children[0]!.textContent, "No data");
  assert.equal(doc.node("routing-rate").textContent, "56.7%");
  assert.equal(doc.node("routing-count").textContent, "17 of 30 skill and session pairs");
});

test("the side lists order ties by name and the session split names the client", () => {
  const doc = new FakeDocument();
  drawSkillInsights(asDoc(doc), overview({ subagentReads: [{ id: "b", count: 1 }, { id: "a", count: 1 }], versions: [{ id: "2.0.0", count: 3 }] }), () => {});
  assert.deepEqual(doc.node("subagent-reads").children.map((row) => row.children[0]!.textContent), ["a", "b"]);
  assert.equal(doc.node("routing-rate").textContent, "—");
  assert.equal(doc.node("routing-count").textContent, "No invoked sessions");
  assert.equal(doc.node("session-breakdown").textContent, "No sessions in this view");
  drawSkillInsights(asDoc(doc), overview({ sessionHosts: { ...noHosts, codex: 3 } }), () => {});
  assert.equal(doc.node("session-breakdown").textContent, "All in Codex");
  drawSkillInsights(asDoc(doc), overview({ sessionHosts: { ...noHosts, codex: 3, pi: 1 } }), () => {});
  assert.equal(doc.node("session-breakdown").textContent, "75% of them in Codex");
});

test("a page without a control the drawing needs fails by naming it", () => {
  const doc = new FakeDocument();
  doc.missing.add("skill-rows");
  assert.throws(() => drawSkillInsights(asDoc(doc), overview(), () => {}), /Missing dashboard control: skill-rows/);
});

test("change badges show direction for sessions and for the routing rate", () => {
  const doc = new FakeDocument();
  const withSessions = (count: number, followed: number, invocations: number) => overview({
    sessionHosts: { ...noHosts, codex: count }, counts: { skills: count }, coverage: coverageFixture(followed, invocations),
  });
  drawDeltas(asDoc(doc), withSessions(10, 5, 10), undefined);
  assert.equal(doc.node("sessions-delta").hidden, true);
  drawDeltas(asDoc(doc), withSessions(10, 5, 10), withSessions(20, 8, 10));
  assert.equal(doc.node("sessions-delta").textContent, "−50%");
  assert.equal(doc.node("sessions-delta").className, "delta down");
  assert.equal(doc.node("routing-delta").textContent, "−30 pt");
  assert.equal(doc.node("routing-delta").className, "delta");
  drawDeltas(asDoc(doc), withSessions(30, 9, 10), withSessions(20, 8, 10));
  assert.equal(doc.node("sessions-delta").textContent, "+50%");
  assert.equal(doc.node("sessions-delta").className, "delta up");
  assert.equal(doc.node("routing-delta").textContent, "+10 pt");
  drawDeltas(asDoc(doc), withSessions(20, 8, 10), withSessions(20, 8, 10));
  assert.equal(doc.node("sessions-delta").textContent, "0%");
  assert.equal(doc.node("sessions-delta").className, "delta");
  assert.equal(doc.node("routing-delta").textContent, "0 pt");
  drawDeltas(asDoc(doc), withSessions(20, 0, 0), withSessions(20, 8, 10));
  assert.equal(doc.node("routing-delta").hidden, true);
  drawDeltas(asDoc(doc), withSessions(20, 8, 10), withSessions(0, 0, 10));
  assert.equal(doc.node("sessions-delta").hidden, true);
});

test("a routing report that is malformed says which part is wrong", () => {
  const good = { category: "selection", expected: "a", observed: "b", coverageId: "a/b", outcome: "pass" };
  const report = (trial: unknown) => ({ schemaVersion: 1, trials: [trial] });
  assert.throws(() => routingChecks(report(null)), /Invalid trial/);
  assert.throws(() => routingChecks(report({ caseId: 3, checks: [] })), /Invalid trial/);
  assert.throws(() => routingChecks(report({ caseId: "c", checks: "no" })), /Invalid trial/);
  assert.throws(() => routingChecks(report({ caseId: "c", checks: ["no"] })), /Invalid check/);
  for (const broken of [{ expected: 1 }, { observed: null }, { coverageId: undefined }, { outcome: "maybe" }]) {
    assert.throws(() => routingChecks(report({ caseId: "c", checks: [{ ...good, ...broken }] })), /Invalid selection result/);
  }
  assert.equal(routingChecks(report({ caseId: "c", checks: [good] })).length, 1);
});

test("routing summaries skip unknown outcomes and group a missing skill name as Unassigned", () => {
  assert.deepEqual(summarizeRouting([
    { coverageId: "design/a", outcome: "maybe" },
    { coverageId: "", outcome: "pass" },
    { coverageId: "/x", outcome: "fail" },
  ]), [{ skill: "Unassigned", pass: 1, fail: 1, inconclusive: 0 }]);
});

function picker(doc: FakeDocument, file: unknown) {
  const input = doc.node("eval-file");
  input.files = file === undefined ? [] : [file];
  return input;
}

test("loading an evaluation report refuses a huge file, ignores a replaced file and explains a read failure", async () => {
  const doc = new FakeDocument();
  picker(doc, { size: 33 * 1024 * 1024, text: async () => "{}" });
  await loadEvaluation(asDoc(doc));
  assert.equal(doc.node("eval-status").textContent, "Choose an individual run report under 32 MB.");

  const input = picker(doc, { size: 2, text: async () => { input.files = [{ size: 2, text: async () => "{}" }]; return JSON.stringify({ schemaVersion: 1, trials: [] }); } });
  await loadEvaluation(asDoc(doc));
  assert.equal(doc.node("eval-status").textContent, "");

  const failing = picker(doc, { size: 2, text: async () => { throw "disk gone"; } });
  await loadEvaluation(asDoc(doc));
  assert.equal(doc.node("eval-status").textContent, "Could not read the evaluation report.");

  doc.node("eval-status").textContent = "kept";
  const replaced = picker(doc, { size: 2, text: async () => { failing.files = []; throw new Error("late failure"); } });
  await loadEvaluation(asDoc(doc));
  assert.equal(doc.node("eval-status").textContent, "");
  assert.equal(replaced.files?.length, 0);
});

function series(count: number, step: number, values: { calls: number; routeStarts?: number; routed?: number }[], start = Date.UTC(2026, 0, 1)) {
  return values.slice(0, count).map((value, index) => ({
    at: start + index * step, calls: value.calls, reads: 0, count: 0, sessions: 0, invokingSessions: 0,
    hostSessions: { ...noHosts, claude: value.calls }, routeStarts: value.routeStarts ?? 0, routed: value.routed ?? 0,
  }));
}

test("a single bucket draws flat lines, and a routing start adds the routing sparkline", () => {
  const doc = new FakeDocument();
  const data = overview({ availableClients: ["claude"], series: series(1, 86_400_000, [{ calls: 28, routeStarts: 2, routed: 1 }]).map(p => ({ ...p, coverage: { session: { matched: 1, total: 2 }, turn: { matched: 0, total: 0 } } })) });
  drawAdoptionTrend(asDoc(doc), data, "", () => {});
  assert.equal(doc.node("chart").find((node) => node.tagName === "button").length, 1);
  const labels = doc.node("chart").children[0]!.children.map((span) => span.textContent);
  assert.deepEqual(labels, ["40", "30", "20", "10", "0"]);
  const paths = doc.node("chart").find((node) => (node.attributes.d ?? "").startsWith("M0.00"));
  assert.ok(paths.length > 0);
  assert.equal(doc.node("trend-title").textContent, "Skill invocations per day");
});

test("hourly charts name the hour, zoom to the day and ignore secondary buttons and touch", async () => {
  const doc = new FakeDocument();
  const zooms: number[][] = [];
  const hour = 3_600_000;
  const data = overview({ availableClients: ["claude"], seriesIntervalMs: hour, series: series(3, hour, [{ calls: 3 }, { calls: 2 }, { calls: 0 }], Date.now() - 10 * 86_400_000) });
  drawAdoptionTrend(asDoc(doc), data, "", (from, to) => zooms.push([from, to]));
  assert.equal(doc.node("trend-title").textContent, "Skill invocations per hour");
  const plot = doc.node("chart").children[1]!;
  const points = plot.find((node) => node.className === "points")[0]!;
  await points.children[1]!.fire("click", { detail: 0 });
  const at = data.series[1].at;
  assert.deepEqual(zooms, [[Math.floor(at / 86_400_000) * 86_400_000, Math.floor(at / 86_400_000) * 86_400_000]]);
  await plot.fire("pointermove", { clientX: 50 });
  const tip = plot.find((node) => node.className.startsWith("tip"))[0]!;
  assert.match(tip.children[0]!.textContent, /, \d\d:\d\d$/);
  await plot.fire("pointerdown", { button: 1, pointerType: "mouse", clientX: 0, pointerId: 1 });
  await plot.fire("pointerdown", { button: 0, pointerType: "touch", clientX: 0, pointerId: 1 });
  await plot.fire("pointerup", { clientX: 100 });
  assert.equal(zooms.length, 1);
  await plot.fire("pointerdown", { button: 0, pointerType: "mouse", clientX: 0, pointerId: 1 });
  await plot.fire("pointercancel");
  await plot.fire("pointerup", { clientX: 100 });
  assert.equal(zooms.length, 1);
  await plot.fire("pointerdown", { button: 0, pointerType: "mouse", clientX: 0, pointerId: 1 });
  await plot.fire("pointermove", { clientX: 100 });
  await plot.fire("pointerup", { clientX: 100 });
  assert.equal(zooms.length, 2);
});

test("heatmap cells for a period that has not started are marked, and other keys do nothing", async () => {
  const doc = new FakeDocument();
  const chart = new FakeNode();
  const readout = new FakeNode();
  const soon = Date.now() + 86_400_000;
  const data = overview({ heatmapIntervalMs: 21_600_000, heatmap: [{ at: 0, bands: [1, 0, 0, 0, 0, 0] }, { at: soon, bands: [0, 0, 0, 0, 0, 0] }] });
  drawHeatmap(asDoc(doc), chart as unknown as HTMLElement, readout as unknown as HTMLElement, data, null, () => {});
  const cells = chart.find((node) => node.className === "heat-cell");
  const future = cells.filter((cell) => cell.dataset.future === "true");
  assert.equal(future.length, 6);
  assert.match(future[0]!.attributes["aria-label"]!, /Upcoming period$/);
  assert.ok(cells.some((cell) => /Under 15s · 1 timed turn$/.test(cell.attributes["aria-label"]!)));
  await cells[0]!.fire("keydown", { key: "Home" });
  await cells[0]!.fire("keydown", { key: "Escape" });
});

test("an empty reference inventory distinguishes missing activity from a search miss", () => {
  const doc = new FakeDocument();
  drawReferences(asDoc(doc), [], "count", -1);
  assert.equal(doc.node("reference-rows").children[0]?.children[0]?.textContent, "No recorded data.");
  assert.equal(doc.node("reference-count").textContent, "0 references");
  assert.ok(doc.node("reference-next").disabled && doc.node("reference-previous").disabled);
});

test("skill rows include completed turns whose activation precedes the window", () => {
  const doc = new FakeDocument();
  const c = coverageFixture();
  const skill = { ...c, id: "engineering", turn: { matched: 1, total: 1 } };
  drawSkillInsights(asDoc(doc), overview({ coverage: { ...c, skills: [skill] } }), () => {});
  assert.equal(doc.node("skill-rows").children[0]?.children[0]?.textContent, "engineering");
});

test("coverage sparklines preserve populated buckets across missing denominators", () => {
  const doc = new FakeDocument();
  const points = series(5, 86_400_000, [{ calls: 0 }, { calls: 1 }, { calls: 1 }, { calls: 0 }, { calls: 1 }]);
  const data = overview({ series: points.map((point, i) => ({ ...point, coverage: {
    session: { matched: i === 1 ? 1 : 0, total: i % 3 === 0 ? 0 : 1 },
    turn: { matched: i === 1 ? 1 : 0, total: i % 3 === 0 ? 0 : 1 },
  } })) });
  drawAdoptionTrend(asDoc(doc), data, "", () => {});
  assert.equal(doc.node("routing-spark").children[0]?.find(node => node.tagName === "path").length, 2);
  assert.equal(doc.node("turn-coverage-spark").children[0]?.find(node => node.tagName === "path").length, 2);
});

test("older selection reports preserve unknown direction in the reference table", async () => {
  const doc = new FakeDocument();
  const check = { category: "selection", coverageId: "design/feature-work", expected: "design", observed: "design", outcome: "pass" };
  const report = { schemaVersion: 1, trials: [{ caseId: "legacy", checks: [check] }] };
  picker(doc, { size: 256, text: async () => JSON.stringify(report) });
  await loadEvaluation(asDoc(doc));
  assert.equal(doc.node("eval-reference-rows").children[0]?.children[2]?.textContent, "unknown");
});

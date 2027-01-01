import { coverageFixture } from "./coverage-fixture.mts";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
const { startDashboardClient } = await import(new URL("../../dist/hooks/telemetry/dashboard-client.js", import.meta.url).href) as typeof import("../../hooks/telemetry/dashboard-client.js");
import { FakeDocument, FakeNode } from "./fake-dom.mts";

const token = "a".repeat(64);
const noHosts = { claude: 0, codex: 0, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0 };
const settle = () => new Promise((resolve) => setImmediate(resolve));
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

function session(extra: Record<string, unknown> = {}) {
  return { calls: 0, reads: 1, tools: 0, host: "claude", session: "abcdef0123456789", first: 0, last: 5, turns: 0, actions: 2, medianTurnMs: null, ...extra };
}

function overview(extra: Record<string, unknown> = {}) {
  return {
    coverage: coverageFixture(),
    assessments: { reviewed: 3, expected: { design: 1, frontend: 2 }, unnecessary: 1, unobservable: 0, uncertain: 0 },
    availableClients: ["claude", "codex"],
    sessionHosts: { ...noHosts, claude: 1 }, routing: [], references: [{ id: "design/a", count: 1 }, { id: "audit/b", count: 2 }], versions: [], subagentReads: [],
    workEvidence: { readsOnly: 0, noEvidence: 0 },
    counts: { sessions: 1, skills: 2, commands: 3, subagents: 4 },
    skillOrigins: { manual: 1, agent: 0, unknown: 1 },
    reportsAgentSelections: false,
    performance: { turns: 1, timedTurns: 1, tools: 1, failures: 0, knownToolOutcomes: 1, tokens: 5, tokenSamples: 1, medianTurnMs: 2.5 },
    invokingSessions: 1,
    series: [{ at: 0, count: 1, sessions: 1, invokingSessions: 1, calls: 1, reads: 0, hostSessions: { ...noHosts, claude: 1 }, routeStarts: 0, routed: 0 }],
    heatmap: [{ at: 0, bands: [0, 0, 0, 0, 0, 1] }], heatmapIntervalMs: 21_600_000,
    intervalDays: 1, seriesIntervalMs: 86_400_000, page: 0, pageSize: 12, hasOlder: false, hasNewer: false,
    sessions: [session()],
    actions: [{ kind: "skill", name: "example", count: 2, origins: { manual: 1, agent: 0, unknown: 1 } }],
    ...extra,
  };
}

type Handler = (path: string, options: RequestInit) => unknown;

// The panel state is shared by the page code, so every client is stopped before the next test.
const running: (() => void)[] = [];
afterEach(() => { for (const stop of running.splice(0)) stop(); });

function boot(handlers: Record<string, Handler>, context: Record<string, unknown> = {}, prepare: (doc: FakeDocument) => void = () => {}) {
  const doc = new FakeDocument();
  prepare(doc);
  const timers: (() => void)[] = [];
  const requests: string[] = [];
  const fetch = async (path: string, options: RequestInit = {}) => {
    requests.push(`${options.method ?? "GET"} ${path}`);
    const handler = handlers[path.split("?")[0]!];
    return handler ? handler(path, options) : reply(404, { error: "Not found." });
  };
  const stop = startDashboardClient({
    document: doc as unknown as Document, location: { hash: `#${token}` } as Location, fetch: fetch as typeof globalThis.fetch, token,
    setInterval: (handler: () => void) => { timers.push(handler); return 0; }, clearInterval: () => {}, ...context,
  } as never);
  running.push(stop);
  return { doc, stop, timers, requests, node: (id: string) => doc.node(id) };
}

test("the client starts and stops with the browser's own timers", async () => {
  const { stop, requests } = boot({ "/api/overview": () => reply(200, overview()) }, { setInterval: undefined, clearInterval: undefined });
  await settle();
  assert.ok(requests.some((request) => request.startsWith("GET /api/overview?")));
  stop();
});

test("a page missing one of its controls refuses to start", () => {
  assert.throws(() => boot({}, {}, (doc) => doc.missing.add("session-detail")), /Dashboard is missing control session-detail\./);
});

test("a missing launch credential is explained instead of sent", async () => {
  const { node, requests } = boot({}, { token: "short" });
  await settle();
  assert.equal(node("notice").textContent, "Open the dashboard using its launch link.");
  assert.equal(node("inventory-notice").textContent, "Open the dashboard using its launch link.");
  assert.deepEqual(requests, []);
});

test("failures that are not Error objects still produce a readable message", async () => {
  let failure: unknown = "boom";
  const { node, doc, requests } = boot({
    "/api/overview": () => { throw failure; },
    "/api/inventory": () => { throw failure; },
    "/api/settings": () => { throw failure; },
  });
  await settle();
  assert.equal(node("notice").textContent, "Could not load the dashboard.");
  assert.equal(node("inventory-notice").textContent, "Could not load installation status.");
  await doc.fire("control:settings");
  assert.equal(node("control-retention").textContent, "Could not load retention settings.");
  node("retention-days").valueAsNumber = 5;
  await node("save-settings").fire("click");
  assert.equal(node("control-settings-status").textContent, "Could not save retention settings.");
  assert.ok(requests.includes("PUT /api/settings"));
  failure = undefined;
});

test("an error reply without a message falls back to the status", async () => {
  const { node } = boot({ "/api/overview": () => reply(500, {}) });
  await settle();
  assert.equal(node("notice").textContent, "Request failed (500).");
});

test("sessions open, show every kind of event, and report failures plainly", async () => {
  let sessionReply: () => unknown = () => reply(200, { events: [], page: 0, pageSize: 100, hasOlder: false, hasNewer: false });
  let saved: unknown;
  const { node, requests } = boot({
    "/api/overview": () => reply(200, overview()),
    "/api/session": () => sessionReply(),
    "/api/review": (_path, options) => { saved = options.body; throw "boom"; },
  });
  await settle();
  // Nothing is open yet, so these do nothing.
  await node("event-previous").fire("click");
  await node("event-next").fire("click");
  await node("review-form").fire("submit");
  assert.equal(requests.some((request) => request.includes("/api/session")), false);

  const row = node("sessions").children[0]!;
  await row.fire("click");
  await settle();
  assert.equal(node("detail-status").textContent, "No events on this page.");
  // Only reads and actions happened, so the person can still assess it.
  assert.equal(node("review-form").hidden, false);
  await node("review-form").fire("submit");
  assert.equal(saved, undefined);

  node("review-reason").value = "unnecessary";
  await node("review-form").fire("submit");
  assert.equal(node("review-status").textContent, "Could not save your assessment.");

  sessionReply = () => reply(200, {
    events: [
      { at: 1, kind: "session", phase: "end" },
      { at: 2, kind: "tool" },
      { at: 3, kind: "tool", name: "weird", role: "parent" },
      { at: 4, kind: "subagent", phase: "end", name: "helper" },
      { at: 5, kind: "skill", name: "design", origin: "agent", outcome: "success", role: "subagent", pluginVersion: "1.6.0", readEvidence: "mention" },
      { at: 6, kind: "command", name: "other" },
      { at: 7, kind: "session", name: "last-user-activity" },
    ], page: 0, pageSize: 100, hasOlder: false, hasNewer: false,
  });
  await node("event-previous").fire("click");
  await settle();
  const labels = node("event-list").children.map((event) => event.children[0]!.children[0]!.textContent);
  assert.deepEqual(labels, ["Session ended", "Other tool", "Other tool", "Subagent stop · helper", "Skill use · design", "Command", "Last user activity"]);
  const details = node("event-list").children[4]!.children[0]!.children[1]!.textContent;
  assert.equal(details, "Shell path mention · Subagent · Plugin 1.6.0 · Agent-selected · Completed");

  sessionReply = () => { throw "boom"; };
  await node("event-next").fire("click");
  await settle();
  assert.equal(node("detail-status").textContent, "Could not load session activity.");
  sessionReply = () => reply(500, { error: "The session is gone." });
  await node("event-next").fire("click");
  await settle();
  assert.equal(node("detail-status").textContent, "The session is gone.");
});

test("the filters follow the data: agent selections, vanished clients and the period before", async () => {
  let overviews = 0;
  let failPrevious = true;
  let current: unknown = overview();
  const { node, doc, timers, requests } = boot({
    "/api/overview": (path) => {
      overviews++;
      if (failPrevious && path.includes("from=")) throw new Error("no previous period");
      return reply(200, current);
    },
  }, {}, (document) => { document.node("action-kind").value = "agent"; });
  await settle();
  assert.equal(node("action-kind").value, "skill");
  assert.equal(node("notice").textContent, "");
  assert.match(node("actions").children[0]!.title, /100% of the 2 observations/);
  assert.match(node("actions").children[0]!.children[0]!.title, /1 manual · Agent selection unavailable · 1 unknown/);
  assert.deepEqual(node("expected-skills").children.map((item) => item.textContent), ["frontend expected in 2 reviewed sessions", "design expected in 1 reviewed session"]);

  // The chosen client stops reporting: the list is rebuilt and the view reloads without it.
  node("host").value = "codex";
  current = overview({ partialHistory: true, availableClients: ["claude"], counts: { sessions: 1, skills: 3, commands: 3, subagents: 4 } });
  const before = overviews;
  timers[0]!();
  await settle();
  assert.equal(node("host").value, "");
  assert.ok(overviews - before >= 2);
  assert.match(node("notice").textContent, /scan limit/);

  // A client that is still reported keeps its place when the list changes.
  node("host").value = "claude";
  current = overview({ availableClients: ["claude", "codex", "pi"], counts: { sessions: 1, skills: 4, commands: 3, subagents: 4 } });
  timers[0]!();
  await settle();
  assert.equal(node("host").value, "claude");

  // Today and All time have no period before them, so only the main request goes out.
  for (const choice of ["all", "1"]) {
    const asked = requests.length;
    await node("range").fire("click", { target: { closest: () => ({ dataset: { range: choice } }) } });
    await settle();
    assert.equal(requests.slice(asked).filter((request) => request.includes("/api/overview")).length, 1);
  }
  await node("range").fire("click", { target: { closest: () => null } });
  await node("range").fire("click", { target: { closest: () => ({ dataset: {} }) } });

  // A window that starts at the beginning of time has no period before it.
  node("range-from").value = "1970-01-01";
  node("range-to").value = "1970-01-05";
  failPrevious = false;
  const seen = requests.length;
  await node("range-apply").fire("click");
  await settle();
  assert.equal(node("range-error").textContent, "");
  assert.equal(requests.slice(seen).filter((request) => request.includes("from=1970-01-01")).length, 1);

  // Sorting the references again by reads starts from the largest.
  await node("ref-name-sort").fire("click");
  await node("ref-count-sort").fire("click");
  assert.equal(node("ref-count-heading").attributes["data-sort"], "descending");
  await node("filters").fire("submit");
  void doc;
});

test("a slow answer that was replaced is dropped, and a stopped client stops asking", async () => {
  const waiting: ((response: Response) => void)[] = [];
  let calls = 0;
  const { node, timers, stop, requests } = boot({
    "/api/overview": () => (++calls === 1 ? new Promise<Response>((resolve) => waiting.push(resolve)) : reply(200, overview({ counts: { sessions: 1, skills: 7, commands: 0, subagents: 0 } }))),
  });
  await settle();
  timers[0]!();
  await settle();
  assert.equal(node("skill-count").textContent, "7");
  waiting[0]!(reply(200, overview({ counts: { sessions: 1, skills: 99, commands: 0, subagents: 0 } })));
  await settle();
  assert.equal(node("skill-count").textContent, "7");
  stop();
  const asked = requests.filter((request) => request.includes("/api/overview")).length;
  timers[0]!();
  await settle();
  assert.equal(requests.filter((request) => request.includes("/api/overview")).length, asked);
});

test("retention: choices that are not buttons are ignored, bad days are reported, a second save waits", async () => {
  let release: (response: Response) => void = () => {};
  let stored: number | null = null;
  const { node, doc } = boot({
    "/api/overview": () => reply(200, overview()),
    "/api/settings": (_path, options) => options.method === "PUT"
      ? new Promise<Response>((resolve) => { release = (response) => { stored = 1; resolve(response); }; })
      : reply(200, { retentionDays: stored }),
  });
  await settle();
  await doc.fire("control:settings");
  const group = node("retention-mode");
  await group.fire("click", { target: { closest: () => null } });
  await group.fire("click", { target: { closest: () => ({ disabled: true, dataset: { v: "limited" } }) } });
  await group.fire("click", { target: { closest: () => ({ disabled: false, dataset: { v: "limited" } }) } });
  assert.equal(node("day-field").hidden, false);

  const days = node("retention-days");
  days.validity = false;
  await node("save-settings").fire("click");
  assert.equal(days.validated, 1);

  days.validity = true;
  days.valueAsNumber = 1;
  const saving = node("save-settings").fire("click");
  await settle();
  // A second save, and a switch to indefinite, while the first is in flight do nothing.
  await node("save-settings").fire("click");
  await group.fire("click", { target: { closest: () => ({ disabled: false, dataset: { v: "indefinite" } }) } });
  // Reopening Settings twice waits for the save; the first wait is replaced by the second.
  const first = doc.fire("control:settings");
  const second = doc.fire("control:settings");
  await settle();
  release(reply(200, { retentionDays: 1 }));
  await Promise.all([saving, first, second]);
  assert.equal(node("control-retention").textContent, "Keeps the last 1 day");
});

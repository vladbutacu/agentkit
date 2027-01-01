import { coverageFixture } from "./coverage-fixture.mts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  isNonnegativeSafeInteger, isOverviewResponse, isRetentionDays, isRetentionSettings, isSessionResponse, isSessionReview,
  isTelemetryHost, isTelemetryTimestamp, skillNames,
} from "../../hooks/telemetry/contracts.mts";

const hostCounts = { codex: 1, claude: 0, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0 };
const valid = (): Record<string, any> => ({
  coverage: coverageFixture(1, 2),
  assessments: { reviewed: 1, expected: { design: 1 }, unnecessary: 0, unobservable: 0, uncertain: 0 },
  availableClients: ["claude"], sessionHosts: hostCounts,
  routing: [{ skill: "design", invocations: 2, followed: 1 }], references: [{ id: "a/b", count: 1 }], versions: [{ id: "0.26.0", count: 1 }],
  subagentReads: [{ id: "a/scout", count: 1 }], workEvidence: { readsOnly: 0, noEvidence: 0 },
  counts: { sessions: 1, skills: 2, commands: 3, subagents: 4 }, skillOrigins: { manual: 1, agent: 1, unknown: 0 }, reportsAgentSelections: true,
  performance: { turns: 1, timedTurns: 1, tools: 1, failures: 0, knownToolOutcomes: 1, tokens: 5, tokenSamples: 1, medianTurnMs: 2.5 },
  invokingSessions: 1,
  series: [{ at: 0, count: 1, sessions: 1, invokingSessions: 1, calls: 1, reads: 0, hostSessions: hostCounts, routeStarts: 0, routed: 0 }],
  heatmap: [{ at: 0, bands: [0, 0, 0, 0, 0, 1] }, { at: 21_600_000, bands: [1, 0, 0, 0, 0, 0] }], heatmapIntervalMs: 21_600_000,
  intervalDays: 1, seriesIntervalMs: 86_400_000, page: 0, pageSize: 12, hasOlder: false, hasNewer: false,
  sessions: [{ calls: 0, reads: 0, tools: 0, host: "claude", session: "s", first: 0, last: 1, turns: 1, actions: 1, medianTurnMs: 2,
    review: { reason: "skill-expected", skill: "design" } }],
  actions: [{ kind: "skill", name: "design", count: 1, origins: { manual: 1, agent: 0, unknown: 0 } }, { kind: "command", name: "x", count: 1 }],
});

test("a complete overview is accepted in every optional shape", () => {
  assert.equal(isOverviewResponse(valid()), true);
  assert.equal(isOverviewResponse({ ...valid(), partialHistory: "yes" }), false);
  const bare = valid();
  bare.sessions[0].medianTurnMs = null;
  delete bare.sessions[0].review;
  bare.performance.tokens = null;
  bare.heatmap = [];
  bare.series = [];
  assert.equal(isOverviewResponse(bare), true);
});

test("an overview is rejected for each field that breaks its contract", () => {
  const breakIt = (change: (value: Record<string, any>) => void) => {
    const value = valid();
    change(value);
    return isOverviewResponse(value);
  };
  const mutations: Array<[string, (value: Record<string, any>) => void]> = [
    ["availableClients", (v) => { v.availableClients = "claude"; }], ["unknown client", (v) => { v.availableClients = ["nobody"]; }],
    ["sessionHosts type", (v) => { v.sessionHosts = null; }], ["sessionHosts count", (v) => { v.sessionHosts = { codex: -1 }; }],
    ["routing type", (v) => { v.routing = {}; }], ["routing row", (v) => { v.routing = [null]; }], ["routing skill", (v) => { v.routing = [{ skill: 1, invocations: 1, followed: 0 }]; }],
    ["routing invocations", (v) => { v.routing = [{ skill: "a", invocations: -1, followed: 0 }]; }],
    ["routing followed", (v) => { v.routing = [{ skill: "a", invocations: 1, followed: "x" }]; }],
    ["routing followed above invocations", (v) => { v.routing = [{ skill: "a", invocations: 1, followed: 2 }]; }],
    ["references type", (v) => { v.references = null; }], ["references row", (v) => { v.references = [{ id: 1, count: 1 }]; }],
    ["versions count", (v) => { v.versions = [{ id: "a", count: 1.5 }]; }], ["subagentReads type", (v) => { v.subagentReads = "x"; }],
    ["assessments type", (v) => { v.assessments = null; }], ["assessments expected type", (v) => { v.assessments.expected = null; }],
    ["assessments expected count", (v) => { v.assessments.expected = { design: -1 }; }], ["assessments reviewed", (v) => { v.assessments.reviewed = "1"; }],
    ["assessments uncertain", (v) => { v.assessments.uncertain = -1; }],
    ["workEvidence type", (v) => { v.workEvidence = []; }], ["workEvidence readsOnly", (v) => { v.workEvidence.readsOnly = -1; }],
    ["workEvidence noEvidence", (v) => { v.workEvidence.noEvidence = 1.5; }],
    ["counts type", (v) => { v.counts = null; }], ["counts value", (v) => { v.counts.commands = -1; }],
    ["skillOrigins", (v) => { v.skillOrigins = { manual: 1 }; }], ["skillOrigins type", (v) => { v.skillOrigins = []; }],
    ["reportsAgentSelections", (v) => { v.reportsAgentSelections = "yes"; }],
    ["performance type", (v) => { v.performance = null; }], ["performance value", (v) => { v.performance.turns = -1; }],
    ["performance tokens", (v) => { v.performance.tokens = -1; }], ["performance tokens type", (v) => { v.performance.tokens = "5"; }],
    ["heatmap point", (v) => { v.heatmap = [null]; }], ["heatmap time", (v) => { v.heatmap[0].at = -1; }],
    ["heatmap spacing", (v) => { v.heatmap[1].at = 5; }], ["heatmap bands type", (v) => { v.heatmap[0].bands = "x"; }],
    ["heatmap bands length", (v) => { v.heatmap[0].bands = [0]; }], ["heatmap bands value", (v) => { v.heatmap[0].bands = [0, 0, 0, 0, 0, -1]; }],
    ["sessions type", (v) => { v.sessions = null; }], ["session row", (v) => { v.sessions = [null]; }], ["session host", (v) => { v.sessions[0].host = "x"; }],
    ["session id", (v) => { v.sessions[0].session = 1; }], ["session first", (v) => { v.sessions[0].first = -1; }], ["session last", (v) => { v.sessions[0].last = 1.5; }],
    ["session calls", (v) => { v.sessions[0].calls = -1; }], ["session reads", (v) => { v.sessions[0].reads = "1"; }], ["session tools", (v) => { v.sessions[0].tools = -1; }],
    ["session review", (v) => { v.sessions[0].review = { reason: "bogus", skill: null }; }], ["session turns", (v) => { v.sessions[0].turns = -1; }],
    ["session actions", (v) => { v.sessions[0].actions = -1; }], ["session median", (v) => { v.sessions[0].medianTurnMs = -1; }],
    ["session median type", (v) => { v.sessions[0].medianTurnMs = "1"; }], ["session median missing", (v) => { delete v.sessions[0].medianTurnMs; }],
    ["actions type", (v) => { v.actions = null; }], ["action row", (v) => { v.actions = [null]; }], ["action kind", (v) => { v.actions[0].kind = "x"; }],
    ["action name", (v) => { v.actions[0].name = 1; }], ["action count", (v) => { v.actions[0].count = -1; }], ["action origins", (v) => { v.actions[0].origins = { manual: 1 }; }],
    ["intervalDays", (v) => { v.intervalDays = 0; }], ["seriesIntervalMs", (v) => { v.seriesIntervalMs = 0; }], ["page", (v) => { v.page = -1; }],
    ["pageSize", (v) => { v.pageSize = 0; }], ["hasOlder", (v) => { v.hasOlder = 1; }], ["hasNewer", (v) => { v.hasNewer = "no"; }],
  ];
  for (const [name, change] of mutations) assert.equal(breakIt(change), false, name);
  for (const value of [null, undefined, 5, "x", [], true]) assert.equal(isOverviewResponse(value), false);
});

test("a session response is accepted only with well-formed events", () => {
  const base = { events: [{ at: 1, kind: "skill" }, { at: 2, kind: "tool", name: "shell", phase: "end", outcome: "success", origin: "agent", durationMs: 4, tokens: 9 }],
    page: 0, pageSize: 100, hasOlder: false, hasNewer: true };
  assert.equal(isSessionResponse(base), true);
  const bad: Array<Record<string, unknown>> = [{ events: "x" }, { page: -1 }, { pageSize: 0 }, { hasOlder: 1 }, { hasNewer: null },
    { events: [null] }, { events: [{ at: -1, kind: "skill" }] }, { events: [{ at: 1, kind: "other" }] }, { events: [{ at: 1, kind: "skill", name: 5 }] },
    { events: [{ at: 1, kind: "skill", phase: "middle" }] }, { events: [{ at: 1, kind: "skill", outcome: "maybe" }] },
    { events: [{ at: 1, kind: "skill", origin: "robot" }] }, { events: [{ at: 1, kind: "skill", durationMs: -1 }] },
    { events: [{ at: 1, kind: "skill", tokens: 1.5 }] }];
  for (const change of bad) assert.equal(isSessionResponse({ ...base, ...change }), false, JSON.stringify(change));
  for (const value of [null, 5, [], "x"]) assert.equal(isSessionResponse(value), false);
});

test("small predicates accept exactly their domain", () => {
  assert.equal(isTelemetryHost("codex"), true);
  assert.equal(isTelemetryHost("nobody"), false);
  assert.equal(isTelemetryHost(5), false);
  assert.equal(isNonnegativeSafeInteger(0), true);
  assert.equal(isNonnegativeSafeInteger(-1), false);
  assert.equal(isNonnegativeSafeInteger(2 ** 53), false);
  assert.equal(isNonnegativeSafeInteger("1"), false);
  assert.equal(isTelemetryTimestamp(8_640_000_000_000_000), true);
  assert.equal(isTelemetryTimestamp(8_640_000_000_000_001), false);
  assert.equal(isRetentionDays(null), true);
  assert.equal(isRetentionDays(1), true);
  for (const value of [0, -1, 1.5, "7", undefined, Number.NaN]) assert.equal(isRetentionDays(value), false);
  assert.equal(isRetentionSettings({ retentionDays: 7 }), true);
  assert.equal(isRetentionSettings({ retentionDays: 0 }), false);
  assert.equal(isRetentionSettings({}), false);
  assert.equal(isRetentionSettings(null), false);
  assert.equal(isRetentionSettings([]), false);
});

test("a review names a known skill when the skill was expected and none otherwise", () => {
  for (const skill of skillNames) assert.equal(isSessionReview({ reason: "skill-expected", skill }), true, skill);
  for (const reason of ["unnecessary", "unobservable", "uncertain"]) assert.equal(isSessionReview({ reason, skill: null }), true, reason);
  for (const value of [{ reason: "skill-expected", skill: null }, { reason: "skill-expected", skill: "bogus" }, { reason: "skill-expected", skill: 5 },
    { reason: "unnecessary", skill: "design" }, { reason: "unnecessary" }, { reason: "bogus", skill: null }, null, "x", []]) {
    assert.equal(isSessionReview(value), false, JSON.stringify(value));
  }
});

test("coverage validates cohort rows, denominators and observed chart values", () => {
  const overview = valid();
  const base = coverageFixture(1, 2);
  overview.coverage.versions = [{ id: "1.6.0", ...base }];
  overview.series[0].coverage = { session: base.session, turn: base.turn };
  assert.ok(isOverviewResponse(overview));
  for (const coverage of [null, { ...base, skills: [null] }, { ...base, roles: [{ id: 2, ...base }] },
    { ...base, turn: { matched: 3, total: 2 } }, { ...base, reads: null }, { ...base, excluded: { ...base.excluded, unknown: -1 } }]) {
    assert.equal(isOverviewResponse({ ...overview, coverage }), false);
  }
  assert.equal(isOverviewResponse({ ...overview, series: [{ ...overview.series[0], coverage: { session: base.session, turn: null } }] }), false);
});

test("timeline validates attribution and evidence independently", () => {
  const event = { at: 1, kind: "reference-read", turnKey: "t", actorKey: "a", attribution: "native",
    role: "parent", readEvidence: "mention", pluginVersion: "1.6.0" };
  const page = { events: [event], page: 0, pageSize: 10, hasOlder: false, hasNewer: false };
  assert.ok(isSessionResponse(page));
  for (const field of ["turnKey", "actorKey", "attribution", "role", "readEvidence", "pluginVersion"]) {
    assert.equal(isSessionResponse({ ...page, events: [{ ...event, [field]: 2 }] }), false, field);
  }
});

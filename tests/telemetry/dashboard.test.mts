import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { get } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { browserCommand, dashboardMode, startDashboard } from "../../hooks/telemetry/dashboard.mts";
import { setRetention, writeEvents } from "../../hooks/telemetry/store.mts";
import type { TelemetryEvent } from "../../hooks/telemetry/contracts.mts";

const day = 86_400_000;
const now = Date.now();
const started = now - 1_000;
const session = "4c24be2dc0a31d32";
const codex = { host: "codex", session } as const;
const claude = { host: "claude", session } as const;

test("dashboard browser dispatch covers macOS, Linux and Windows arguments", () => {
  const url = "http://127.0.0.1:4321/#token";
  assert.deepEqual(browserCommand("darwin", url), ["open", url]);
  assert.deepEqual(browserCommand("linux", url), ["xdg-open", url]);
  assert.deepEqual(browserCommand("win32", url), ["rundll32.exe", "url.dll,FileProtocolHandler", url]);
});

test("dashboard accepts only complete supported command lines", () => {
  assert.equal(dashboardMode([], false), "foreground");
  assert.equal(dashboardMode(["--status"], false), "status");
  assert.equal(dashboardMode(["--open"], false), "open");
  assert.equal(dashboardMode(["--background"], true), "background");
  assert.throws(() => dashboardMode(["--stats"], false), /usage:/);
  assert.throws(() => dashboardMode(["--status", "extra"], false), /usage:/);
  assert.throws(() => dashboardMode(["--background"], false), /usage:/);
});

async function dashboard(t: TestContext, events: readonly TelemetryEvent[] = []) {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit telemetry "));
  if (events.length) writeEvents(events, stateDirectory);
  const instance = await startDashboard({ stateDirectory });
  t.after(async () => {
    await instance.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(instance.url);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  const request = (path: string, options: RequestInit = {}) => fetch(new URL(path, url), {
    ...options,
    headers: { authorization, ...options.headers },
  });
  return { request, url, stateDirectory };
}

test("the dashboard serves bundled assets and requires a local capability for data and settings", async (t) => {
  const { request, url } = await dashboard(t);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.hash, /^#[a-f0-9]{64}$/);
  const page = await request("/");
  assert.equal(page.status, 200);
  const policy = page.headers.get("content-security-policy") ?? "";
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /(?:^|; )script-src 'self'(?:;|$)/);
  const html = await page.text();
  assert.match(html, /Agentkit activity/);
  assert.match(html, /<script type="module" src="\/dashboard-start\.js"><\/script>/);
  const startup = await request("/dashboard-start.js");
  assert.equal(startup.status, 200);
  assert.match(startup.headers.get("content-type") ?? "", /^text\/javascript/);
  for (const file of ["dashboard.css", "dashboard-client.js", "contracts.mjs"]) {
    assert.equal((await request(`/${file}`)).status, 200);
  }

  assert.equal((await fetch(new URL("/api/overview", url))).status, 403);
  assert.equal((await request("/api/overview", { headers: { origin: "https://example.invalid" } })).status, 403);
  const reboundStatus = await new Promise((resolve, reject) => {
    get(new URL("/api/overview", url), { headers: { host: "example.invalid" } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
  assert.equal(reboundStatus, 403);
  assert.equal((await request("/api/overview?host=unknown")).status, 400);
  assert.equal((await request("/api/settings")).status, 200);
});

test("overview and session drill-down filter events and preserve metric evidence", async (t) => {
  const { request } = await dashboard(t, [
    { ...codex, kind: "turn", phase: "start", at: started - 2_000 },
    { ...codex, kind: "turn", phase: "end", at: started, durationMs: 2_000, tokens: 589 },
    { ...codex, kind: "tool", phase: "start", name: "shell", at: started - 40 },
    { ...codex, kind: "tool", phase: "end", name: "shell", at: started, outcome: "failure", durationMs: 40 },
    { ...codex, kind: "tool", phase: "end", name: "read", at: started - 10, durationMs: 20 },
    { ...codex, kind: "skill-access", name: "writing", at: started - 20 },
    { ...codex, kind: "skill-access", name: "engineering", at: started - 9 * day },
    { ...claude, kind: "skill", name: "design", origin: "manual", at: started - 30 },
    { ...claude, kind: "skill", name: "design", origin: "agent", at: started - 29 },
    { ...claude, kind: "skill", name: "writing", origin: "manual", at: started - 28 },
    { ...claude, kind: "command", name: "audit", at: started - 22 },
  ]);

  const overview = await (await request("/api/overview?host=codex&range=7")).json();
  assert.deepEqual(overview.counts, { sessions: 1, skills: 0, commands: 0, subagents: 0 });
  assert.deepEqual(overview.actions, [{ kind: "skill-access", name: "writing", count: 1 }]);
  assert.deepEqual(overview.performance, {
    turns: 1, medianTurnMs: 2_000, timedTurns: 1,
    tools: 2, failures: 1, knownToolOutcomes: 1,
    tokens: 589, tokenSamples: 1,
  });
  assert.equal(overview.series.reduce((total: number, point: { count: number }) => total + point.count, 0), 1);

  assert.deepEqual(overview.skillOrigins, { manual: 0, agent: 0, unknown: 0 });
  assert.equal(overview.reportsAgentSelections, true);
  const combined = await (await request("/api/overview")).json();
  assert.deepEqual(combined.skillOrigins, { manual: 2, agent: 1, unknown: 0 });
  assert.equal(combined.reportsAgentSelections, true);
  assert.deepEqual(combined.actions[0], {
    kind: "skill", name: "design", count: 2, origins: { manual: 1, agent: 1, unknown: 0 },
  });

  const detail = await (await request(`/api/session?host=codex&session=${session}&range=7`)).json();
  assert.equal(detail.events.length, 4);
  assert.deepEqual(detail.events.map(({ kind }: { kind: string }) => kind), ["skill-access", "tool", "turn", "tool"]);
  assert.equal((await request(`/api/session?host=claude&session=unobserved`)).status, 404);
});

test("overview heatmap buckets timed completed turns and filters only session pagination", async (t) => {
  const at = Math.floor(started / day) * day + 12 * 60 * 60_000;
  const durations = [14_999, 15_000, 30_000, 60_000, 120_000, 300_000];
  const events = durations.map((durationMs, index): TelemetryEvent => ({
    host: "codex", session: `timed-${index}`, kind: "turn", phase: "end", at, durationMs,
  }));
  events.push(...Array.from({ length: 12 }, (_, index): TelemetryEvent => ({
    host: "codex", session: `quick-${index}`, kind: "turn", phase: "end", at, durationMs: 10_000,
  })));
  events.push({ host: "codex", session: "untimed", kind: "turn", phase: "end", at: at + 1 });
  const { request } = await dashboard(t, events);
  const heatmapBucket = Math.floor(at / (6 * 60 * 60_000)) * (6 * 60 * 60_000);

  const overview = await (await request("/api/overview?host=codex&range=7")).json() as {
    counts: { sessions: number }; performance: { turns: number };
    series: { at: number }[]; heatmap: { at: number; bands: number[] }[];
    heatmapIntervalMs: number; page: number; hasOlder: boolean; hasNewer: boolean;
    sessions: { session: string; medianTurnMs: number | null }[];
  };
  assert.equal(overview.series.length, 7);
  assert.equal(overview.heatmap.length, 28);
  assert.equal(overview.heatmapIntervalMs, 6 * 60 * 60_000);
  assert.deepEqual(overview.heatmap.find(({ at: bucket }) => bucket === heatmapBucket)?.bands, [13, 1, 1, 1, 1, 1]);
  assert.equal(overview.heatmap.filter(({ bands }) => bands.some(Boolean)).length, 1);
  assert.equal(overview.heatmap.every(({ at: bucket }, index) => index === 0 || bucket - overview.heatmap[index - 1]!.at === 6 * 60 * 60_000), true);
  assert.equal(overview.counts.sessions, 19);
  assert.equal(overview.performance.turns, 19);
  assert.equal(overview.sessions.find(({ session }) => session === "untimed")?.medianTurnMs, null);

  const filtered = await (await request(`/api/overview?host=codex&range=7&bucket=${heatmapBucket}&band=0`)).json() as typeof overview;
  assert.equal(filtered.sessions.length, 12);
  assert.equal(filtered.sessions.some(({ session }) => session === "timed-0"), true);
  assert.equal(filtered.sessions.every(({ medianTurnMs }) => medianTurnMs === 10_000 || medianTurnMs === 14_999), true);
  assert.equal(filtered.counts.sessions, 19);
  assert.equal(filtered.performance.turns, 19);
  assert.equal(filtered.page, 0);
  assert.equal(filtered.hasOlder, true);
  const lastFilteredPage = await (await request(`/api/overview?host=codex&range=7&bucket=${heatmapBucket}&band=0&page=1`)).json() as typeof overview;
  assert.equal(lastFilteredPage.sessions.length, 1);
  assert.equal(lastFilteredPage.hasOlder, false);
  assert.equal(lastFilteredPage.hasNewer, true);

  const monthly = await (await request("/api/overview?host=codex&range=30")).json() as typeof overview;
  assert.equal(monthly.heatmapIntervalMs, day);
  assert.equal(monthly.heatmap.length, 30);
  assert.deepEqual(monthly.heatmap.map(({ at }) => at), monthly.series.map(({ at }) => at));

  for (const query of ["bucket=1", "band=0", "bucket=1&band=6", "bucket=1&band=-1", "bucket=1&band=0"]) {
    const response = await request(`/api/overview?range=7&${query}`);
    assert.equal(response.status, 400, query);
  }
});

test("session detail accepts every session ID returned by the overview", async (t) => {
  const ids = ["editor/session", ""];
  const { request } = await dashboard(t, ids.map((id, at) => ({ host: "codex", session: id, kind: "tool", at, phase: "end" } as const)));
  const overview = await (await request("/api/overview?host=codex&range=all")).json() as { sessions: { session: string }[] };
  assert.deepEqual(overview.sessions.map(({ session: id }) => id).sort(), ids.slice().sort());
  for (const id of overview.sessions.map(({ session: value }) => value)) {
    const response = await request(`/api/session?host=codex&session=${encodeURIComponent(id)}&range=all`);
    assert.equal(response.status, 200, id);
  }
  assert.equal((await request("/api/session?host=codex&range=all")).status, 400);
});

test("overview token totals become unavailable when valid samples exceed safe precision", async (t) => {
  const { request } = await dashboard(t, [
    { host: "codex", session: "large", kind: "turn", phase: "end", at: started, tokens: Number.MAX_SAFE_INTEGER },
    { host: "codex", session: "large", kind: "turn", phase: "end", at: started + 1, tokens: 1 },
  ]);
  const overview = await (await request("/api/overview?host=codex&range=all")).json() as {
    performance: { tokens: number | null; tokenSamples: number };
  };
  assert.deepEqual(overview.performance, {
    turns: 2, timedTurns: 0, tools: 0, failures: 0, knownToolOutcomes: 0, tokens: null, tokenSamples: 2, medianTurnMs: null,
  });
});

test("legacy invalid telemetry fields do not poison session or overview responses", async (t) => {
  const { request, stateDirectory } = await dashboard(t, [
    { ...codex, kind: "turn", phase: "end", at: started, durationMs: 20, tokens: 10 },
    { ...codex, kind: "turn", phase: "end", at: started + 1, durationMs: 30, tokens: 5 },
  ]);
  const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  db.prepare("UPDATE events SET at = -1, duration_ms = -4, tokens = -3 WHERE at = ?").run(started);
  db.close();

  const response = await request(`/api/session?host=codex&session=${session}&range=all`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    events: [{ at: started + 1, kind: "turn", phase: "end", durationMs: 30, tokens: 5 }],
    page: 0, pageSize: 100, hasOlder: false, hasNewer: false,
  });
  const overview = await (await request("/api/overview?range=all")).json();
  assert.deepEqual(overview.performance, {
    turns: 1, timedTurns: 1, medianTurnMs: 30, tools: 0, failures: 0, knownToolOutcomes: 0,
    tokens: 5, tokenSamples: 1,
  });
});

test("session paging clamps to the oldest page and reports older-page availability", async (t) => {
  const session = "many-events";
  const events = Array.from({ length: 235 }, (_, at): TelemetryEvent => ({
    host: "codex", session, kind: "tool", phase: "end", name: "shell", at,
  }));
  const { request } = await dashboard(t, events);
  const response = await request(`/api/session?host=codex&session=${session}&range=all&page=99`);
  const page = await response.json() as {
    page: number; pageSize: number; hasOlder: boolean; hasNewer: boolean; events: TelemetryEvent[];
  };
  assert.equal(page.page, 2);
  assert.equal(page.pageSize, 100);
  assert.equal(page.hasOlder, false);
  assert.equal(page.hasNewer, true);
  assert.equal(page.events.length, 35);
  assert.equal(page.events[0]?.at, 0);
  assert.equal(page.events.at(-1)?.at, 34);
  const last = await (await request(`/api/session?host=codex&session=${session}&range=all&page=2`)).json() as typeof page;
  assert.deepEqual(page, last);
  const first = await (await request(`/api/session?host=codex&session=${session}&range=all&page=0`)).json() as typeof page;
  assert.equal(first.hasOlder, true);
  assert.equal(first.hasNewer, false);
});

test("overview pagination reports the same navigation metadata as session timelines", async (t) => {
  const events = Array.from({ length: 25 }, (_, index): TelemetryEvent => ({
    host: "codex", session: `session-${index}`, kind: "tool", phase: "end", name: "shell", at: index,
  }));
  const { request } = await dashboard(t, events);
  const first = await (await request("/api/overview?range=all&page=0")).json() as {
    page: number; pageSize: number; hasOlder: boolean; hasNewer: boolean; counts: { sessions: number };
  };
  assert.equal(first.counts.sessions, 25);
  assert.deepEqual(
    { page: first.page, pageSize: first.pageSize, hasOlder: first.hasOlder, hasNewer: first.hasNewer },
    { page: 0, pageSize: 12, hasOlder: true, hasNewer: false },
  );
  const middle = await (await request("/api/overview?range=all&page=1")).json() as typeof first;
  assert.deepEqual(
    { page: middle.page, pageSize: middle.pageSize, hasOlder: middle.hasOlder, hasNewer: middle.hasNewer },
    { page: 1, pageSize: 12, hasOlder: true, hasNewer: true },
  );
});

test("retention stays indefinite until saved and immediately prunes expired events", async (t) => {
  const { request, stateDirectory } = await dashboard(t, [
    { ...codex, kind: "skill-access", name: "engineering", at: started - 100 * day },
    { ...codex, kind: "skill-access", name: "writing", at: started },
  ]);
  assert.deepEqual(await (await request("/api/settings")).json(), { retentionDays: null });
  const count = async () => (await (await request("/api/overview?range=all")).json()).actions.length;
  const save = (retentionDays: unknown, origin?: string, contentType = "application/json") => request("/api/settings", {
    method: "PUT",
    headers: { "content-type": contentType, ...(origin ? { origin } : {}) },
    body: JSON.stringify({ retentionDays }),
  });

  assert.equal(await count(), 2);
  assert.equal((await save(30, "https://example.invalid")).status, 403);
  assert.equal((await save(-1)).status, 400);
  assert.equal((await save(0)).status, 400);
  assert.equal((await save(1.5)).status, 400);
  assert.equal((await save("30")).status, 400);
  assert.equal((await save(Number.MAX_SAFE_INTEGER + 1)).status, 400);
  assert.equal(await count(), 2);
  assert.deepEqual(await (await save(30)).json(), { retentionDays: 30 });
  assert.equal(await count(), 1);

  const restarted = await startDashboard({ stateDirectory });
  t.after(() => restarted.close());
  const url = new URL(restarted.url);
  const persisted = await fetch(new URL("/api/settings", url), {
    headers: { authorization: `Bearer ${url.hash.slice(1)}` },
  });
  assert.deepEqual(await persisted.json(), { retentionDays: 30 });
  assert.deepEqual(await (await save(null)).json(), { retentionDays: null });
  assert.equal(await count(), 1);
  assert.deepEqual(await (await save(30, undefined, "application/json; charset=utf-8")).json(), { retentionDays: 30 });
});

test("stored retention values round-trip through settings up to the safe integer limit", async (t) => {
  const { request, stateDirectory } = await dashboard(t);
  for (const retentionDays of [100_000_000, Number.MAX_SAFE_INTEGER]) {
    setRetention(retentionDays, stateDirectory);
    const settings = await (await request("/api/settings")).json();
    assert.deepEqual(settings, { retentionDays });
    const saved = await request("/api/settings", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(settings),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), settings);
    assert.deepEqual(await (await request("/api/settings")).json(), settings);
  }
});

test("no-call review separates reads from unobserved skill use and persists the reviewer's reason", async t => {
  const events: TelemetryEvent[] = ["called", "read", "neither"].map(session => ({ at: now, host: "codex", session, kind: "turn", phase: "end" }));
  events.push({ ...codex, at: now, session: "called", kind: "skill", name: "audit" },
    { ...codex, at: now, session: "read", kind: "skill-access", name: "design" },
    { ...codex, at: now, session: "idle", kind: "session", phase: "start" });
  const { request, stateDirectory } = await dashboard(t, events);
  const queue = "/api/overview?work=no-call";
  const data = await (await request(queue)).json();
  assert.deepEqual(data.sessions.map((s: {session:string}) => s.session).sort(), ["neither", "read"]);
  assert.deepEqual(data.workEvidence, { readsOnly: 1, noEvidence: 1 });
  const save = await request("/api/review?host=codex&session=read", { method:"PUT", headers:{"content-type":"application/json"}, body:JSON.stringify({reason:"skill-expected", skill:"design"}) });
  assert.equal(save.status, 200);
  const refreshed = await (await request(queue)).json();
  assert.deepEqual(refreshed.sessions.find((s: {session:string}) => s.session === "read").review, {reason:"skill-expected",skill:"design"});
  assert.deepEqual(refreshed.assessments.expected, { design: 1 });
  assert.deepEqual((await (await request("/api/overview?work=no-evidence")).json()).sessions.map((s: {session:string}) => s.session), ["neither"]);
  const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  try {
    db.prepare("DELETE FROM events WHERE session = ?").run("read");
    assert.equal(db.prepare("SELECT count(*) AS n FROM skill_reviews").get()?.n, 0);
  } finally { db.close(); }
});

test("adoption counts distinct sessions and tracks skill calls and reads per bucket", async t => {
  const utcDay = Math.floor(now / day) * day;
  const { request } = await dashboard(t, [
    { ...codex, at: utcDay - day + 100, kind: "skill", name: "frontend", origin: "agent" },
    { ...codex, at: utcDay - day + 200, kind: "skill", name: "frontend", origin: "agent" },
    { ...codex, at: utcDay + 10, kind: "skill-access", name: "frontend" },
    { ...codex, at: utcDay + 20, kind: "turn", phase: "end", session: "second" },
    { ...claude, at: utcDay + 10, kind: "skill", name: "writing", origin: "manual" },
  ]);
  const result = await (await request("/api/overview?host=codex&range=7")).json();
  assert.equal(result.invokingSessions, 1);
  assert.deepEqual(result.series.slice(-2).map(({ sessions, invokingSessions, calls, reads }: Record<string, number>) =>
    [sessions, invokingSessions, calls, reads]), [[1, 1, 2, 0], [2, 0, 0, 1]]);
});

test("routing counts tracked invocations with a matching read in the same session and exposes unused references", async t => {
  const { request } = await dashboard(t, [
    { ...codex, at: now - 60, kind: "skill", name: "frontend" },
    { ...codex, at: now - 50, kind: "reference-read", name: "frontend/workflow" },
    { ...codex, at: now - 40, kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 30, kind: "reference-read", name: "frontend/workflow" },
    { ...codex, at: now - 20, kind: "reference-read", name: "frontend/qa-gates" },
    { ...codex, at: now - 10, kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 7, session: "pending", kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 6, session: "pending", kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 4, session: "pending", kind: "reference-read", name: "frontend/qa-gates" },
    { ...codex, at: now - 3, session: "pending", kind: "reference-read", name: "frontend/qa-gates" },
    { ...codex, at: now - 2, session: "unmatched", kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 1, session: "unmatched", kind: "reference-read", name: "design/feature-work" },
  ]);
  const result = await (await request("/api/overview?skill=frontend")).json();
  assert.deepEqual(result.routing, [{ skill: "frontend", invocations: 5, followed: 4 }]);
  assert.equal(result.references.find((r: { id: string }) => r.id === "frontend/workflow").count, 2);
  assert.equal(result.references.find((r: { id: string }) => r.id === "frontend/specialist-map").count, 0);
  assert.equal(result.references.some((r: { id: string }) => r.id.startsWith("design/")), false);
});

test("the dashboard accepts UTC date ranges and selects active sessions by client", async t => {
  const end = Math.floor(now / day) * day;
  const previous = end - day;
  const date = new Date(previous).toISOString().slice(0, 10);
  const { request } = await dashboard(t, [
    { ...claude, at: previous + 100, kind: "reference-read", name: "writing/prose" },
    { ...claude, at: previous + 102, kind: "reference-read", name: "writing/prose" },
    { ...codex, at: previous + 150, kind: "turn", phase: "end" },
    { ...codex, at: end, kind: "skill", name: "frontend" },
  ]);
  const response = await request(`/api/overview?from=${date}&to=${date}`);
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.sessionHosts, { codex: 0, claude: 1, cursor: 0 });
  assert.equal(result.series.length, 1);
  assert.deepEqual(result.series[0].hostSessions, { codex: 0, claude: 1, cursor: 0 });
  assert.equal((await request("/api/overview?from=2026-02-31&to=2026-03-01")).status, 400);
});

test("the client picker lists retained clients across filters and omits clients without recorded activity", async t => {
  const { request } = await dashboard(t, [
    { ...claude, at: now - 60 * day, kind: "skill", name: "writing" },
    { ...codex, at: now, kind: "skill", name: "frontend" },
  ]);
  const result = await (await request("/api/overview?host=codex&range=7")).json();
  assert.deepEqual(result.availableClients, ["claude", "codex"]);
  const retention = await request("/api/settings", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ retentionDays: 30 }),
  });
  assert.equal(retention.status, 200);
  const updated = await (await request("/api/overview")).json();
  assert.deepEqual(updated.availableClients, ["codex"]);
});

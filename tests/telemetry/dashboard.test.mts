import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { startDashboard } from "../../hooks/telemetry/dashboard.mts";
import { writeEvents, type TelemetryEvent } from "../../hooks/telemetry/store.mts";

const day = 86_400_000;
const now = Date.now();
const started = now - 1_000;
const session = "4c24be2dc0a31d32";
const codex = { host: "codex", session } as const;
const claude = { host: "claude", session } as const;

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
  assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  assert.match(await page.text(), /Agentkit activity/);
  for (const file of ["dashboard.css", "dashboard-client.js"]) {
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
  assert.equal(overview.agentSkillHost, null);
  const combined = await (await request("/api/overview")).json();
  assert.deepEqual(combined.skillOrigins, { manual: 2, agent: 1, unknown: 0 });
  assert.equal(combined.agentSkillHost, "claude");
  assert.deepEqual(combined.actions[0], {
    kind: "skill", name: "design", count: 2, origins: { manual: 1, agent: 1, unknown: 0 },
  });

  const detail = await (await request(`/api/session?host=codex&session=${session}&range=7`)).json();
  assert.equal(detail.events.length, 4);
  assert.deepEqual(detail.events.map(({ kind }: { kind: string }) => kind), ["skill-access", "tool", "turn", "tool"]);
  assert.equal((await request(`/api/session?host=claude&session=unobserved`)).status, 404);
});

test("retention stays indefinite until saved and immediately prunes expired events", async (t) => {
  const { request, stateDirectory } = await dashboard(t, [
    { ...codex, kind: "skill-access", name: "engineering", at: started - 100 * day },
    { ...codex, kind: "skill-access", name: "writing", at: started },
  ]);
  assert.deepEqual(await (await request("/api/settings")).json(), { retentionDays: null });
  const count = async () => (await (await request("/api/overview?range=all")).json()).actions.length;
  const save = (retentionDays: unknown, origin?: string) => request("/api/settings", {
    method: "PUT",
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    body: JSON.stringify({ retentionDays }),
  });

  assert.equal(await count(), 2);
  assert.equal((await save(30, "https://example.invalid")).status, 403);
  assert.equal((await save(-1)).status, 400);
  assert.equal((await save(1.5)).status, 400);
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
});

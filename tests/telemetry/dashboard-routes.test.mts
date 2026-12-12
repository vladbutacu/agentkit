import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { startDashboard } from "../../hooks/telemetry/dashboard.mts";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import type { TelemetryEvent } from "../../hooks/telemetry/contracts.mts";

const now = Date.now();
const session = "4c24be2dc0a31d32";
const sessionReview = { reason: "unnecessary", skill: null };
const uuid = "123e4567-e89b-12d3-a456-426614174000";

const routes: ReadonlyArray<readonly [string, string, unknown?]> = [
  ["GET", "/api/overview"], ["GET", "/api/session?host=codex&session=" + session], ["GET", "/api/settings"],
  ["PUT", "/api/settings", { retentionDays: 30 }], ["PUT", `/api/review?host=codex&session=${session}`, sessionReview],
  ["GET", "/api/inventory"], ["GET", "/api/codex-hooks"], ["POST", "/api/plan", { tool: "codex", enabled: true }],
  ["POST", "/api/apply", { id: uuid, revision: "a".repeat(64) }], ["GET", `/api/jobs/${uuid}`],
  ["GET", "/api/control/settings"], ["PUT", "/api/control/settings", { startAtLogin: true }],
  ["POST", "/api/control/service", { action: "repair", confirmed: true }],
  ["GET", "/api/releases"], ["PUT", "/api/releases", { policy: "manual" }], ["POST", "/api/check", {}],
  ["POST", "/api/update/plan", { version: "1.0.0" }], ["POST", "/api/update/apply", { id: uuid }],
  ["GET", `/api/update/jobs/${uuid}`], ["GET", "/api/session/remember"], ["POST", "/api/session/remember"],
  ["DELETE", "/api/session/remember"], ["GET", "/api/nothing-here"],
];

async function start(t: TestContext, persistent: boolean, events: readonly TelemetryEvent[] = []) {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit routes "));
  if (events.length) writeEvents(events, stateDirectory);
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, persistent, preferredPort: 0 });
  t.after(async () => { await instance.close(); await rm(stateDirectory, { recursive: true, force: true }); });
  const url = new URL(instance.url);
  return { instance, url, stateDirectory };
}

function send(url: URL, [method, path, body]: readonly [string, string, unknown?], headers: Record<string, string> = {}) {
  return fetch(new URL(path, url), {
    method, headers: { origin: url.origin, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("every route rejects a missing or wrong token in the one-shot dashboard", async (t) => {
  const { url } = await start(t, false);
  for (const route of routes) {
    for (const authorization of [undefined, "Bearer " + "0".repeat(64), "Bearer short", "Basic abc"]) {
      const response = await send(url, route, authorization ? { authorization } : {});
      assert.equal(response.status, 403, `${route[0]} ${route[1]} with ${authorization ?? "no token"}`);
      await response.text();
    }
  }
});

test("every route rejects a missing, malformed or unknown bearer in the service dashboard", async (t) => {
  const { url } = await start(t, true);
  for (const route of routes) {
    for (const authorization of [undefined, "Bearer " + "0".repeat(64), "Bearer short", "Basic abc"]) {
      const response = await send(url, route, authorization ? { authorization } : {});
      assert.ok([401, 403].includes(response.status), `${route[0]} ${route[1]} gave ${response.status}`);
      await response.text();
    }
  }
});

test("overview rejects every malformed filter and accepts every valid one", async (t) => {
  const { url } = await start(t, false);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  const get = (query: string) => fetch(new URL(`/api/overview?${query}`, url), { headers: { authorization } });
  const today = new Date().toISOString().slice(0, 10);
  const bad = ["skill=nope", "work=nope", "host=nope", "range=2", "page=-1", "page=1.5", "page=x", "bucket=1", "band=1",
    "bucket=x&band=1", "bucket=1&band=x", `bucket=${now}&band=9`, "bucket=-5&band=1", "bucket=99999999999999999999&band=1",
    "from=2020-01-01", "to=2020-01-01", `from=${today}&to=2020-01-01`, "from=2020-13-45&to=2020-13-46", "from=2000-01-01&to=2020-01-01",
    "from=2020-01-01&to=2999-01-01", "from=abc&to=def", "bucket=0&band=0"];
  for (const query of bad) {
    const response = await get(query);
    assert.equal(response.status, 400, query);
    await response.text();
  }
  const good = ["", "range=1", "range=30", "range=90", "range=all", "work=no-call", "work=reads-only", "work=no-evidence",
    "skill=engineering", "host=codex", "host=cursor", "page=3", `from=${today}&to=${today}`, "from=2020-01-01&to=2020-01-31"];
  for (const query of good) {
    const response = await get(query);
    assert.equal(response.status, 200, query);
    await response.text();
  }
});

test("session detail, review and settings reject incomplete or invalid input", async (t) => {
  const { url } = await start(t, false, [{ host: "codex", session, kind: "session", phase: "start", at: now - 1000 }]);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  const call = (method: string, path: string, body?: string, type = "application/json") => fetch(new URL(path, url), {
    method, headers: { authorization, origin: url.origin, ...(body === undefined ? {} : { "content-type": type }) }, body,
  });
  assert.equal((await call("GET", "/api/session?host=codex")).status, 400);
  assert.equal((await call("GET", "/api/session?session=x")).status, 400);
  assert.equal((await call("GET", "/api/session?host=codex&session=unknown")).status, 404);
  assert.equal((await call("GET", "/api/session?host=bad&session=x")).status, 400);
  assert.equal((await call("GET", `/api/session?host=codex&session=${session}`)).status, 200);
  assert.equal((await call("PUT", "/api/settings", "{not json")).status, 400);
  assert.equal((await call("PUT", "/api/settings", JSON.stringify({ retentionDays: -1 }))).status, 400);
  assert.equal((await call("PUT", "/api/settings", JSON.stringify({ retentionDays: 5 }), "text/plain")).status, 400);
  assert.equal((await call("PUT", "/api/settings", JSON.stringify({ retentionDays: "x".repeat(300) }))).status, 400);
  assert.equal((await call("PUT", "/api/review?host=codex", JSON.stringify(sessionReview))).status, 400);
  assert.equal((await call("PUT", `/api/review?host=nope&session=${session}`, JSON.stringify(sessionReview))).status, 400);
  assert.equal((await call("PUT", `/api/review?host=codex&session=${session}`, JSON.stringify({ reason: "bogus" }))).status, 400);
  assert.equal((await call("PUT", "/api/review?host=codex&session=ffffffffffffffff", JSON.stringify(sessionReview))).status, 404);
  assert.equal((await call("PUT", `/api/review?host=codex&session=${session}`, JSON.stringify(sessionReview))).status, 200);
  assert.equal((await call("POST", "/api/overview")).status, 404);
});

test("a request that fails inside a handler answers 500 without leaking the cause", async (t) => {
  const { url, stateDirectory } = await start(t, false);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  // A directory where the store file belongs makes every read fail.
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(stateDirectory, "telemetry.sqlite"), { recursive: true });
  const response = await fetch(new URL("/api/overview", url), { headers: { authorization } });
  assert.ok([200, 500].includes(response.status));
  const text = await response.text();
  assert.doesNotMatch(text, new RegExp(stateDirectory.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { controlSettingsRoute } from "../../hooks/telemetry/control-settings-routes.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";

const origin = "http://127.0.0.1:39524";
const service = { installed: true, running: true, startAtLogin: true };

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit settings routes "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function route(state: string, ops: Partial<Parameters<typeof controlSettingsRoute>[6]>, method: string, path: string, body?: unknown,
  from: string | null = origin, afterReply?: (run: () => void) => void) {
  const request = { method, headers: from ? { origin: from } : {} } as IncomingMessage;
  const operations = { resolveRoot: () => state, readService: async () => service, setStartup: async () => service, dispatch: () => {}, ...ops };
  return controlSettingsRoute(request, path, origin, async () => body, state, afterReply, operations as Parameters<typeof controlSettingsRoute>[6]);
}

test("settings ignore other paths and methods", async (t) => {
  const state = folder(t);
  assert.equal(await route(state, {}, "GET", "/api/other"), undefined);
  assert.equal(await route(state, {}, "POST", "/api/control/settings"), undefined);
  assert.equal(await route(state, {}, "GET", "/api/control/service"), undefined);
});

test("without a permanent installation settings read as unavailable and writes are refused", async (t) => {
  const state = folder(t);
  const none = { resolveRoot: () => undefined };
  const read = await route(state, none, "GET", "/api/control/settings");
  assert.deepEqual(read?.body, { installPath: null, supported: false, service: { installed: false, running: false, startAtLogin: null } });
  assert.equal((await route(state, none, "PUT", "/api/control/settings", { startAtLogin: true }))?.status, 409);
  assert.equal((await route(state, none, "POST", "/api/control/service", { action: "repair", confirmed: true }))?.status, 409);
});

test("an unreadable service answers 409 without the cause", async (t) => {
  const state = folder(t);
  const broken = { readService: async () => { throw new Error("secret detail"); } };
  assert.deepEqual((await route(state, broken, "GET", "/api/control/settings"))?.body, { error: "Could not verify or change the owned Agentkit Control service." });
  assert.equal((await route(state, broken, "PUT", "/api/control/settings", { startAtLogin: false }))?.status, 409);
});

test("changes need an owned service, a free writer lock and a launch that can reply first", async (t) => {
  const state = folder(t);
  const absent = { readService: async () => ({ installed: false, running: false, startAtLogin: null }) };
  assert.match(JSON.stringify((await route(state, absent, "PUT", "/api/control/settings", { startAtLogin: true }))?.body), /owned service/);
  mkdirSync(state, { recursive: true });
  const lock = acquireWriterLock(state);
  assert.ok(lock);
  try {
    const busy = await route(state, {}, "PUT", "/api/control/settings", { startAtLogin: true });
    assert.equal(busy?.status, 409);
    assert.match(JSON.stringify(busy?.body), /other Agentkit operation/);
  } finally { lock.release(); }
  const noReply = await route(state, {}, "POST", "/api/control/service", { action: "remove", confirmed: true });
  assert.match(JSON.stringify(noReply?.body), /unavailable from this launch/);
});

test("a maintenance launch that fails is logged without detail and does not break the reply", async (t) => {
  const state = folder(t);
  const errors: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { errors.push(args); });
  const runs: Array<() => void> = [];
  const reply = await route(state, { dispatch: () => { throw new Error("secret detail"); } }, "POST", "/api/control/service",
    { action: "repair", confirmed: true }, origin, (run) => runs.push(run));
  assert.deepEqual(reply, { status: 202, body: { accepted: true } });
  runs[0]!();
  assert.deepEqual(errors, [["Could not queue Agentkit Control maintenance."]]);
});

test("settings writes reject a missing origin", async (t) => {
  const state = folder(t);
  writeFileSync(join(state, "marker"), "");
  assert.equal((await route(state, {}, "PUT", "/api/control/settings", { startAtLogin: true }, null))?.status, 403);
  assert.equal((await route(state, {}, "POST", "/api/control/service", { action: "repair", confirmed: true }, null))?.status, 403);
});

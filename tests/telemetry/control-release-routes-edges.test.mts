import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { controlReleaseRoute } from "../../hooks/telemetry/control-release-routes.mts";
import { managedInstall, writeJson } from "./managed-install.mts";

const origin = "http://127.0.0.1:43761";
const uuid = "123e4567-e89b-12d3-a456-426614174000";

function call(state: string, method: string, path: string, body?: unknown, from: string | null = origin) {
  const request = { method, headers: from ? { origin: from } : {} } as IncomingMessage;
  return controlReleaseRoute(request, path, origin, async () => body, state);
}

test("release routes ignore every other path and method", async (t) => {
  const { state } = managedInstall(t);
  for (const [method, path] of [["GET", "/api/other"], ["POST", "/api/releases"], ["GET", "/api/check"], ["DELETE", "/api/releases"],
    ["GET", "/api/update/jobs/not-an-id"], ["GET", "/api/update/plan"]] as const) {
    assert.equal(await call(state, method, path), undefined, `${method} ${path}`);
  }
});

test("without a permanent installation the list is empty and every change is refused", async (t) => {
  managedInstall(t);
  const state = join(mkdtempSync(join(tmpdir(), "agentkit no release ")), "state");
  const list = await call(state, "GET", "/api/releases");
  assert.deepEqual(list?.body, { installed: null, latest: null, policy: "manual", checkedAt: null, error: null, releases: [], job: null });
  for (const [method, path] of [["PUT", "/api/releases"], ["POST", "/api/check"], ["POST", "/api/update/plan"], ["POST", "/api/update/apply"], ["GET", `/api/update/jobs/${uuid}`]] as const) {
    const reply = await call(state, method, path, {});
    assert.equal(reply?.status, 409, path);
    assert.match(JSON.stringify(reply?.body), /permanent installation/);
  }
  for (const [method, path] of [["PUT", "/api/releases"], ["POST", "/api/check"], ["POST", "/api/update/plan"], ["POST", "/api/update/apply"]] as const) {
    assert.equal((await call(state, method, path, {}, null))?.status, 403, `${method} ${path} without origin`);
  }
});

test("update requests with the wrong shape get a 400 and unknown jobs a 404", async (t) => {
  const { state } = managedInstall(t);
  writeJson(join(state, "control-release-policy.json"), { policy: "manual" });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  assert.equal((await call(state, "PUT", "/api/releases", undefined))?.status, 400);
  assert.equal((await call(state, "PUT", "/api/releases", [1]))?.status, 400);
  for (const [method, path, body] of [["PUT", "/api/releases", { policy: "never" }], ["PUT", "/api/releases", { policy: "manual", extra: 1 }],
    ["POST", "/api/check", { force: true }], ["POST", "/api/update/plan", { version: 1 }], ["POST", "/api/update/plan", { version: "9".repeat(61) }],
    ["POST", "/api/update/plan", {}], ["POST", "/api/update/apply", { id: "short" }], ["POST", "/api/update/apply", { id: 5 }], ["POST", "/api/update/apply", { id: uuid, extra: 1 }]] as const) {
    const reply = await call(state, method, path, body);
    assert.equal(reply?.status, 400, `${method} ${path} ${JSON.stringify(body)}`);
    assert.match(JSON.stringify(reply?.body), /valid release or update policy/);
  }
  assert.equal((await call(state, "GET", `/api/update/jobs/${uuid}`))?.status, 404);
});

test("a release check that fails reports 409, and an update to an unknown version is refused", async (t) => {
  const { state } = managedInstall(t);
  t.mock.method(globalThis, "fetch", async () => Response.json([]));
  const plan = await call(state, "POST", "/api/update/plan", { version: "9.9.9" });
  assert.equal(plan?.status, 409);
  const apply = await call(state, "POST", "/api/update/apply", { id: uuid });
  assert.equal(apply?.status, 409);
});

test("enrolled tools with Vault configured widen the release scopes, and a launch failure never escapes", async (t) => {
  const { state } = managedInstall(t);
  writeJson(join(state, "delivery.json"), { complete: true, resolved: { codex: "links" } });
  writeJson(join(state, "vault-profiles.json"), { tools: { codex: true } });
  writeJson(join(state, "plugins.json"), { selected: ["obsidian"], offered: ["obsidian"] });
  t.mock.method(globalThis, "fetch", async () => Response.json([
    { tag_name: "v0.27.0", immutable: true, draft: false, prerelease: false, body: "Fixes" },
    { tag_name: "v0.26.0", immutable: true, draft: false, prerelease: false, body: "Installed" },
  ]));
  const list = await call(state, "GET", "/api/releases");
  assert.equal(list?.status, 200);
  assert.equal((list?.body as { latest: string }).latest, "0.27.0");
  const plan = await call(state, "POST", "/api/update/plan", { version: "0.27.0" });
  assert.equal(plan?.status, 200);
  const { id } = plan?.body as { id: string };
  const apply = await call(state, "POST", "/api/update/apply", { id });
  assert.equal(apply?.status, 202);
  assert.doesNotThrow(() => apply?.afterResponse?.());
  assert.equal(((await call(state, "GET", `/api/update/jobs/${id}`))?.body as { status: string }).status, "failed");
});

test("a manual check refreshes the cache even under the manual policy", async (t) => {
  const { state } = managedInstall(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return Response.json([]); });
  assert.equal((await call(state, "POST", "/api/check", {}))?.status, 200);
  assert.equal(calls, 1);
});

test("a release request whose body cannot be read gets a plain 409 even when the failure is not an Error", async (t) => {
  const { state } = managedInstall(t);
  const request = { method: "PUT", headers: { origin } } as IncomingMessage;
  const failing = (reason: unknown) => controlReleaseRoute(request, "/api/releases", origin, async () => { throw reason; }, state);
  assert.deepEqual((await failing("boom"))?.body, { error: "The release operation is unavailable." });
  assert.deepEqual((await failing(new Error("too large")))?.body, { error: "too large" });
});

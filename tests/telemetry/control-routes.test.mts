import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { chmodSync, mkdtempSync, realpathSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import childProcess from "node:child_process";
import test, { type TestContext } from "node:test";
import { controlRoute } from "../../hooks/telemetry/control-routes.mts";
import { managedInstall, writeJson } from "./managed-install.mts";

const origin = "http://127.0.0.1:43761";
const missing = "11111111-1111-4111-8111-111111111111";

function call(state: string | undefined, method: string, path: string, body?: unknown, requestOrigin: string | null = origin) {
  const request = { method, headers: requestOrigin === null ? {} : { origin: requestOrigin } } as IncomingMessage;
  return controlRoute(request, path, origin, async () => body, state);
}

/** Replaces spawn for the controller module and hands back the children it started. */
function fakeSpawn(t: TestContext) {
  const children: Array<EventEmitter & { unref: () => void; args: unknown[] }> = [];
  t.mock.method(childProcess, "spawn", (...args: unknown[]) => {
    const child = Object.assign(new EventEmitter(), { unref() {}, args });
    children.push(child);
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return children;
}

test("Control ignores requests that are not plans, applies or job reads", async () => {
  assert.equal(await call(undefined, "GET", "/api/plan"), undefined);
  assert.equal(await call(undefined, "POST", "/api/other"), undefined);
  assert.equal(await call(undefined, "GET", "/api/jobs/not-an-id"), undefined);
});

test("plans and applies need the dashboard's own origin; job reads do not", async (t) => {
  const { state } = managedInstall(t);
  for (const path of ["/api/plan", "/api/apply"]) {
    assert.equal((await call(state, "POST", path, {}, null))?.status, 403);
    assert.equal((await call(state, "POST", path, {}, "https://example.invalid"))?.status, 403);
  }
  assert.equal((await call(state, "GET", `/api/jobs/${missing}`, undefined, null))?.status, 404);
});

test("plans and applies reject malformed bodies before touching the installation", async (t) => {
  const { state } = managedInstall(t);
  for (const body of [undefined, null, [], {}, { tool: "nope", enabled: true }, { tool: "codex", enabled: "yes" }, { tool: "codex", enabled: true, extra: 1 },
    { tool: "codex", action: "teleport" }, { tool: "codex", action: "delivery" }, { tool: "codex", action: "repair", value: "links" }]) {
    assert.equal((await call(state, "POST", "/api/plan", body))?.status, 400, JSON.stringify(body));
  }
  for (const body of [undefined, [], { id: missing }, { id: missing, revision: "short" }, { id: 1, revision: "a".repeat(64) },
    { id: missing, revision: "a".repeat(64), extra: 1 }, { id: missing, revision: "A".repeat(64) }]) {
    assert.equal((await call(state, "POST", "/api/apply", body))?.status, 400, JSON.stringify(body));
  }
});

test("Control refuses changes outside a permanent installation", async (t) => {
  managedInstall(t);
  const empty = join(mkdtempSync(join(realpathSync(tmpdir()), "agentkit no install ")), "state");
  for (const [method, path, body] of [["POST", "/api/plan", { tool: "codex", action: "repair" }],
    ["POST", "/api/apply", { id: missing, revision: "a".repeat(64) }], ["GET", `/api/jobs/${missing}`, undefined]] as const) {
    const reply = await call(empty, method, path, body);
    assert.equal(reply?.status, 409, path);
    assert.match(JSON.stringify(reply?.body), /permanent installation/);
  }
});

test("a vault plan is accepted once, starts the installer worker and reports a failed launch", async (t) => {
  const { state, repo } = managedInstall(t);
  const children = fakeSpawn(t);
  writeJson(join(state, "delivery.json"), { complete: true, resolved: { codex: "links" } });
  const plan = await call(state, "POST", "/api/plan", { tool: "codex", enabled: true });
  assert.equal(plan?.status, 200);
  const { id, revision } = plan?.body as { id: string; revision: string };
  const accepted = await call(state, "POST", "/api/apply", { id, revision });
  assert.equal(accepted?.status, 202);
  assert.equal(children.length, 1);
  assert.deepEqual((children[0]!.args[1] as string[]).slice(1), ["--run-control-job", id]);
  assert.equal((children[0]!.args[1] as string[])[0], join(repo, "hooks", "runtime", "install.mjs"));
  assert.equal(((await call(state, "GET", `/api/jobs/${id}`))?.body as { status: string }).status, "queued");
  children[0]!.emit("exit", 1);
  assert.equal(((await call(state, "GET", `/api/jobs/${id}`))?.body as { status: string }).status, "failed");
  const again = await call(state, "POST", "/api/apply", { id, revision });
  assert.equal(again?.status, 409);
  assert.match(JSON.stringify(again?.body), /already accepted/);
});

test("a worker that exits cleanly leaves the job alone, and a spawn error fails it", async (t) => {
  const { state } = managedInstall(t);
  const children = fakeSpawn(t);
  writeJson(join(state, "delivery.json"), { complete: true, resolved: { codex: "links" } });
  const start = async () => {
    const plan = await call(state, "POST", "/api/plan", { tool: "codex", action: "repair" });
    const { id, revision } = plan?.body as { id: string; revision: string };
    assert.equal((await call(state, "POST", "/api/apply", { id, revision }))?.status, 202);
    return id;
  };
  const clean = await start();
  children[0]!.emit("exit", 0);
  assert.equal(((await call(state, "GET", `/api/jobs/${clean}`))?.body as { status: string }).status, "queued");
  const broken = await start();
  children[1]!.emit("error", Object.assign(new Error("spawn failed"), { code: "ENOENT" }));
  const failed = (await call(state, "GET", `/api/jobs/${broken}`))?.body as { status: string; message: string };
  assert.equal(failed.status, "failed");
  assert.match(failed.message, /Node.*ENOENT.*Restart Control/);
});

test("plan and job errors become 409 answers that name no internals", { skip: process.platform === "win32" && "private directory modes do not exist on Windows" }, async (t) => {
  const { state } = managedInstall(t);
  const children = fakeSpawn(t);
  writeJson(join(state, "delivery.json"), { complete: true, resolved: { codex: "links", "kiro-cli": "links" } });
  const unknown = await call(state, "POST", "/api/plan", { tool: "claude", action: "repair" });
  assert.equal(unknown?.status, 409);
  assert.match(JSON.stringify(unknown?.body), /no verified Agentkit enrollment/);
  const vault = await call(state, "POST", "/api/plan", { tool: "kiro-cli", enabled: true });
  assert.equal(vault?.status, 409);
  const needsDream = await (async () => {
    writeJson(join(state, "dream.json"), { runner: "codex" });
    return call(state, "POST", "/api/plan", { tool: "codex", enabled: false });
  })();
  assert.deepEqual(needsDream?.body, { error: "Choose what happens to the nightly dream.", dreamRequired: true });
  const plan = await call(state, "POST", "/api/plan", { tool: "codex", action: "repair" });
  const { id, revision } = plan?.body as { id: string; revision: string };
  // A shared state folder others can read cannot hold plans or jobs.
  chmodSync(join(state, "control"), 0o755);
  assert.deepEqual((await call(state, "POST", "/api/plan", { tool: "codex", action: "repair" }))?.body, { error: "The operation could not be prepared." });
  assert.equal((await call(state, "POST", "/api/apply", { id, revision }))?.status, 409);
  assert.equal(children.length, 0);
  // Reading the job after a launch failure cannot raise either.
  chmodSync(join(state, "control"), 0o700);
  const accepted = await call(state, "POST", "/api/apply", { id, revision });
  assert.equal(accepted?.status, 202);
  chmodSync(join(state, "control"), 0o755);
  children[0]!.emit("exit", 1);
  chmodSync(join(state, "control"), 0o700);
  assert.equal(((await call(state, "GET", `/api/jobs/${id}`))?.body as { status: string }).status, "queued");
});

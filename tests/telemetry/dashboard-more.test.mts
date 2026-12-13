import assert from "node:assert/strict";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  cleanupExpiredDashboardHandoffs, createDashboardBrowserHandoff, run, startDashboard, startDashboardService,
} from "../../hooks/telemetry/dashboard.mts";
import type { TelemetryEvent } from "../../hooks/telemetry/contracts.mts";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import { fakeHome, managedInstall, writeJson } from "./managed-install.mts";

const now = Date.now();
const hash = "a".repeat(64);

async function serve(t: TestContext, options: Parameters<typeof startDashboard>[0] = {}, events: readonly TelemetryEvent[] = [], state?: string) {
  const stateDirectory = state ?? fs.mkdtempSync(join(tmpdir(), "agentkit dashboard more "));
  if (events.length) writeEvents(events, stateDirectory);
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, ...options });
  t.after(async () => { await instance.close().catch(() => undefined); fs.rmSync(stateDirectory, { recursive: true, force: true }); });
  const url = new URL(instance.url);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  const request = (path: string, init: RequestInit = {}) => fetch(new URL(path, url), {
    ...init, headers: { authorization, origin: url.origin, ...init.headers },
  });
  return { request, url, instance, stateDirectory };
}

test("overview counts plugin versions per session, with or without a skill filter", async (t) => {
  const codex = { host: "codex", session: "a1" } as const;
  const claude = { host: "claude", session: "b2" } as const;
  const { request } = await serve(t, {}, [
    { ...codex, kind: "plugin-version", name: "0.26.0", at: now - 5 },
    { ...codex, kind: "skill", name: "design", at: now - 4 },
    { ...claude, kind: "plugin-version", name: "0.25.0", at: now - 3 },
    { ...claude, kind: "turn", phase: "start", key: "k", at: now - 2 },
  ]);
  const all = await (await request("/api/overview")).json() as { versions: Array<{ id: string; count: number }> };
  assert.deepEqual(all.versions.map((version) => version.id).sort(), ["0.25.0", "0.26.0"]);
  const filtered = await (await request("/api/overview?skill=design")).json() as { versions: Array<{ id: string; count: number }> };
  assert.deepEqual(filtered.versions, [{ id: "0.26.0", count: 1 }]);
});

test("a session's median turn time uses every timed turn, and subagent ends are not actions", async (t) => {
  const codex = { host: "codex", session: "m1" } as const;
  const turn = (key: string, start: number, end: number): TelemetryEvent[] => [
    { ...codex, kind: "turn", phase: "start", key, at: now - start }, { ...codex, kind: "turn", phase: "end", key, at: now - end },
  ];
  const { request } = await serve(t, {}, [
    ...turn("a", 9000, 8000), ...turn("b", 7000, 4000), ...turn("c", 3000, 2900),
    { ...codex, kind: "subagent", phase: "start", name: "scout", key: "s", at: now - 1500 },
    { ...codex, kind: "subagent", phase: "end", name: "scout", key: "s", at: now - 1400 },
  ]);
  const overview = await (await request("/api/overview")).json() as {
    sessions: Array<{ medianTurnMs: number | null }>; actions: Array<{ name: string; count: number }>; performance: { medianTurnMs: number | null };
  };
  assert.equal(overview.sessions[0]?.medianTurnMs, 1000);
  assert.equal(overview.performance.medianTurnMs, 1000);
  assert.deepEqual(overview.actions, [{ kind: "subagent", name: "scout", count: 1 }]);
});

test("a session timeline that fills whole pages pages cleanly", async (t) => {
  const codex = { host: "codex", session: "p1" } as const;
  const events: TelemetryEvent[] = Array.from({ length: 200 }, (_, index) => ({ ...codex, kind: "command", name: "x", key: `c${index}`, at: now - 10_000 + index }));
  const { request } = await serve(t, {}, events);
  const first = await (await request("/api/session?host=codex&session=p1")).json() as { events: unknown[]; hasOlder: boolean; hasNewer: boolean };
  assert.equal(first.events.length, 100);
  assert.deepEqual([first.hasOlder, first.hasNewer], [true, false]);
  const second = await (await request("/api/session?host=codex&session=p1&page=1")).json() as { events: unknown[]; hasOlder: boolean; hasNewer: boolean };
  assert.deepEqual([second.events.length, second.hasOlder, second.hasNewer], [100, false, true]);
  const beyond = await (await request("/api/session?host=codex&session=p1&page=9")).json() as { events: unknown[]; page: number };
  assert.equal(beyond.page, 1);
  assert.equal(beyond.events.length, 100);
});

test("Codex hook trust that cannot be read reports unknown", async (t) => {
  const { request } = await serve(t, { codexHookTrust: async () => { throw new Error("no codex"); } });
  assert.deepEqual(await (await request("/api/codex-hooks")).json(), { status: "unknown" });
});

test("an answer that cannot be serialized after the headers went out ends the response instead of hanging", async (t) => {
  const { request } = await serve(t, { codexHookTrust: async () => ({ status: "needs-review", total: 1n, pending: 1 } as never) });
  // The status line is already sent when serialization fails, so the client gets an empty body, never a hang.
  const response = await request("/api/codex-hooks");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
  assert.equal((await request("/api/settings")).status, 200);
});

test("closing a dashboard twice reports the second close, and a bad port stops a service dashboard", async (t) => {
  const { instance } = await serve(t);
  await instance.close();
  await assert.rejects(instance.close());
  const state = fs.mkdtempSync(join(tmpdir(), "agentkit dashboard port "));
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  await assert.rejects(startDashboard({ stateDirectory: state, installationStateDirectory: state, persistent: true, preferredPort: 70_000 }), { code: "ERR_SOCKET_BAD_PORT" });
});

test("update applies hand their launch to the response, and Control settings come from the injected service", async (t) => {
  const { state } = managedInstall(t);
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (String(input).startsWith("https://api.github.com")) {
      return Response.json([
        { tag_name: "v0.27.0", immutable: true, draft: false, prerelease: false, body: "Fixes" },
        { tag_name: "v0.26.0", immutable: true, draft: false, prerelease: false, body: "Installed" },
      ]);
    }
    return original(input, init);
  });
  const dispatched: string[] = [];
  const status = { installed: true, running: true, startAtLogin: true };
  const { request } = await serve(t, {
    serviceOperations: {
      resolveRoot: () => state, readService: async () => status, setStartup: async () => status,
      dispatch: (_paths, action) => { dispatched.push(action); },
    },
  }, [], state);
  const body = (value: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
  assert.equal((await request("/api/releases")).status, 200);
  const plan = await (await request("/api/update/plan", body({ version: "0.27.0" }))).json() as { id: string };
  const applied = await request("/api/update/apply", body({ id: plan.id }));
  assert.equal(applied.status, 202);
  await applied.text();
  const settings = await request("/api/control/settings");
  assert.equal(settings.status, 200);
  assert.equal(((await settings.json()) as { supported: boolean }).supported, true);
  const maintenance = await request("/api/control/service", body({ action: "repair", confirmed: true }));
  assert.equal(maintenance.status, 202);
  await maintenance.text();
  const deadline = Date.now() + 5_000;
  while (!dispatched.length && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(dispatched, ["repair"]);
});

test("the command entry reports a failure on stderr and sets the exit code", async (t) => {
  fakeHome(t);
  const messages: unknown[] = [];
  t.mock.method(console, "error", (message: unknown) => { messages.push(message); });
  const code = process.exitCode;
  t.after(() => { process.exitCode = code; });
  const argv = process.argv;
  t.after(() => { process.argv = argv; });
  process.argv = [argv[0]!, argv[1]!, "--nonsense"];
  await run();
  assert.match(String(messages[0]), /usage:/);
  assert.equal(process.exitCode, 1);
  process.exitCode = code;
});

test("the command entry words a failure that is not an Error in plain language and stays quiet on success", async (t) => {
  fakeHome(t);
  const messages: unknown[] = [];
  const code = process.exitCode;
  const argv = process.argv;
  t.after(() => { process.exitCode = code; process.argv = argv; });
  t.mock.method(console, "log", () => { throw "not an Error"; });
  t.mock.method(console, "error", (message: unknown) => { messages.push(message); });
  process.argv = [argv[0]!, argv[1]!, "--status"];
  await run();
  assert.deepEqual(messages, ["Could not open the Agentkit dashboard."]);
  assert.equal(process.exitCode, 1);
  // A command that succeeds leaves the exit code alone and reports nothing.
  messages.length = 0;
  process.exitCode = code;
  t.mock.method(console, "log", () => undefined);
  await run();
  assert.deepEqual(messages, []);
  assert.equal(process.exitCode, code);
});

test("a service whose address cannot be published shuts both listeners down", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit service publish "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const open = fsPromises.open;
  t.mock.method(fsPromises, "open", async (...args: Parameters<typeof open>) => {
    if (String(args[0]).endsWith(".tmp")) throw new Error("cannot write the record");
    return open(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(startDashboardService(join(root, "service"), 0, root), /cannot write the record/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  const service = await startDashboardService(join(root, "service"), 0, root);
  await service.close();
});

test("a service that cannot start its transport closes the dashboard it opened", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit service transport "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(join(root, "service"), "a file where the folder belongs");
  await assert.rejects(startDashboardService(join(root, "service"), 0, root));
});

test("on Windows the handoff folder follows local app data, and without it the profile's Local folder", async (t) => {
  const home = fakeHome(t);
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  const app = join(home, "app");
  process.env.LOCALAPPDATA = app;
  Object.defineProperty(process, "platform", { value: "win32" });
  t.after(() => { Object.defineProperty(process, "platform", platform); delete process.env.LOCALAPPDATA; });
  const handoff = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`);
  assert.ok(fs.existsSync(join(app, "Temp")));
  await handoff.cleanup();
  delete process.env.LOCALAPPDATA;
  const second = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`);
  assert.ok(fs.existsSync(join(home, "AppData", "Local", "Temp")));
  await second.cleanup();
});

test("handoff cleanup tolerates files that vanish and refuses to hide real failures", { skip: process.platform === "win32" && "modes do not exist on Windows" }, async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit handoff races "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const marker = "<!-- Agentkit dashboard launch handoff -->\n";
  const old = new Date(Date.now() - 10 * 60_000);
  const make = (name: string) => {
    const path = join(root, `agentkit-dashboard-launch-${name}`);
    fs.mkdirSync(path, { mode: 0o700 });
    fs.chmodSync(path, 0o700);
    fs.writeFileSync(join(path, "index.html"), `${marker}x`, { mode: 0o600 });
    fs.chmodSync(join(path, "index.html"), 0o600);
    fs.utimesSync(path, old, old);
    return path;
  };
  const lstat = fsPromises.lstat;
  const readFile = fsPromises.readFile;
  const rmdir = fsPromises.rmdir;

  const vanished = make("vanished");
  t.mock.method(fsPromises, "lstat", async (...args: Parameters<typeof lstat>) => {
    if (args[0] === vanished) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    return lstat(...args);
  });
  syncBuiltinESMExports();
  await cleanupExpiredDashboardHandoffs(root);
  assert.ok(fs.existsSync(vanished));
  t.mock.restoreAll();

  const unreadable = make("unreadable");
  t.mock.method(fsPromises, "readFile", async (...args: Parameters<typeof readFile>) => {
    if (String(args[0]).startsWith(unreadable)) throw new Error("no access");
    return readFile(...args);
  });
  syncBuiltinESMExports();
  await cleanupExpiredDashboardHandoffs(root);
  assert.ok(fs.existsSync(unreadable));
  t.mock.restoreAll();

  const busy = make("busy");
  t.mock.method(fsPromises, "rmdir", async (...args: Parameters<typeof rmdir>) => {
    if (args[0] === busy) throw Object.assign(new Error("busy"), { code: "EBUSY" });
    return rmdir(...args);
  });
  syncBuiltinESMExports();
  await assert.rejects(cleanupExpiredDashboardHandoffs(root), { code: "EBUSY" });
  t.mock.restoreAll();
  syncBuiltinESMExports();
});

test("a handoff's own cleanup ignores a page that is already gone and refuses real failures", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit handoff own "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`, root);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root);
  await first.cleanup();

  const second = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`, root);
  const unlink = fsPromises.unlink;
  t.mock.method(fsPromises, "unlink", async (...args: Parameters<typeof unlink>) => {
    throw Object.assign(new Error("denied"), { code: "EACCES" });
  });
  syncBuiltinESMExports();
  await assert.rejects(second.cleanup(), { code: "EACCES" });
  t.mock.restoreAll();
  syncBuiltinESMExports();

  const third = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`, root);
  const rmdir = fsPromises.rmdir;
  t.mock.method(fsPromises, "rmdir", async (...args: Parameters<typeof rmdir>) => {
    throw Object.assign(new Error("busy"), { code: "EBUSY" });
  });
  syncBuiltinESMExports();
  await assert.rejects(third.cleanup(), { code: "EBUSY" });
  t.mock.restoreAll();
  syncBuiltinESMExports();
  await fsPromises.rm(join(root), { recursive: true, force: true });
});

test("a handoff page expires on its own after five minutes", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit handoff expiry "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const handoff = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`, root);
  const directory = fs.readdirSync(root).find((name) => name.startsWith("agentkit-dashboard-launch-"))!;
  assert.ok(directory);
  t.mock.timers.tick(5 * 60_000);
  const deadline = Date.now() + 5_000;
  while (fs.existsSync(join(root, directory)) && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fs.existsSync(join(root, directory)), false);
  await handoff.cleanup();
  t.mock.timers.reset();
  writeJson(join(root, "unused.json"), {});
});

test("overview counts repeated reference and subagent reads and ignores ones that name no countable skill", async (t) => {
  const base = { host: "codex", session: "s1" } as const;
  const { request } = await serve(t, {}, [
    { ...base, kind: "skill", name: "frontend", at: now - 9 },
    { ...base, kind: "reference-read", name: "frontend/workflow", at: now - 8 },
    { ...base, kind: "reference-read", name: "frontend/workflow", at: now - 7 },
    { ...base, kind: "reference-read", name: "frontend/not-in-catalog", at: now - 7 },
    { ...base, kind: "subagent-reference", name: "frontend/scout", at: now - 6 },
    { ...base, kind: "subagent-reference", name: "frontend/scout", at: now - 5 },
    { ...base, kind: "subagent-reference", name: "audit/other", at: now - 4 },
    { ...base, kind: "subagent-reference", name: "/nameless", at: now - 3 },
    { ...base, kind: "subagent-reference", at: now - 2 },
  ]);
  const all = await (await request("/api/overview")).json() as { references: Array<{ id: string; count: number }>; subagentReads: Array<{ id: string; count: number }> };
  assert.deepEqual(all.references.filter(({ count }) => count > 0), [{ id: "frontend/workflow", count: 2 }, { id: "frontend/not-in-catalog", count: 1 }]);
  assert.deepEqual(all.subagentReads, [{ id: "scout", count: 2 }, { id: "other", count: 1 }]);
  const filtered = await (await request("/api/overview?skill=frontend")).json() as typeof all;
  assert.deepEqual(filtered.subagentReads, [{ id: "scout", count: 2 }]);
});

test("the no-call queue filters by evidence and tallies each review reason", async (t) => {
  const turn = (session: string) => ({ host: "codex", session, kind: "turn", phase: "end", at: now - 5 }) as const;
  const read = (session: string, name: string) => ({ host: "codex", session, kind: "skill-access", name, at: now - 4 }) as const;
  const { request } = await serve(t, {}, [
    turn("readerA"), read("readerA", "design"), turn("readerB"), read("readerB", "design"), turn("idle"),
    turn("worked"), { host: "codex", session: "worked", kind: "skill", name: "audit", at: now - 4 },
  ]);
  const review = (session: string, body: object) => request(`/api/review?host=codex&session=${session}`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await review("readerA", { reason: "skill-expected", skill: "design" })).status, 200);
  assert.equal((await review("readerB", { reason: "skill-expected", skill: "design" })).status, 200);
  assert.equal((await review("idle", { reason: "unnecessary", skill: null })).status, 200);
  const ids = async (query: string) => ((await (await request(`/api/overview?${query}`)).json()) as { sessions: Array<{ session: string }> })
    .sessions.map(({ session }) => session).sort();
  assert.deepEqual(await ids("work=no-call"), ["idle", "readerA", "readerB"]);
  assert.deepEqual(await ids("work=reads-only"), ["readerA", "readerB"]);
  assert.deepEqual(await ids("work=no-evidence"), ["idle"]);
  const data = await (await request("/api/overview?work=no-call")).json() as { assessments: { reviewed: number; expected: object; unnecessary: number } };
  assert.deepEqual(data.assessments, { reviewed: 3, expected: { design: 2 }, unnecessary: 1, unobservable: 0, uncertain: 0 });
});

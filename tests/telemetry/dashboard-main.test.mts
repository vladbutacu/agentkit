import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { cleanupExpiredDashboardHandoffs, createDashboardBrowserHandoff, dashboardMode, main, startDashboard } from "../../hooks/telemetry/dashboard.mts";
import { startServiceTransport } from "../../hooks/telemetry/service-transport.mts";
import { fakeHome } from "./managed-install.mts";

const hash = "a".repeat(64);
const address = `http://127.0.0.1:4321/#${hash}`;

/** A fake process the dashboard believes it started. */
class FakeChild extends EventEmitter {
  killed = false;
  unref() {}
  kill() { this.killed = true; return true; }
}

type Plan = { dashboard?: (child: FakeChild) => void; browser?: (child: FakeChild) => void };

/** Replaces spawn: the dashboard's own background process and the browser each get a scripted fake. */
function fakeSpawn(t: TestContext, plan: Plan) {
  const calls: Array<{ command: string; args: string[]; child: FakeChild }> = [];
  t.mock.method(childProcess, "spawn", (command: string, args: string[]) => {
    const child = new FakeChild();
    calls.push({ command, args, child });
    queueMicrotask(() => (command === process.execPath ? plan.dashboard : plan.browser)?.(child));
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return calls;
}

test("the status command prints the retention without opening anything", async (t) => {
  fakeHome(t);
  const lines: string[] = [];
  t.mock.method(console, "log", (line: string) => { lines.push(line); });
  assert.equal(await main(["--status"], false), undefined);
  assert.deepEqual(JSON.parse(lines[0]!), { collection: "automatic", retentionDays: null });
});

test("an unknown option stops with the usage line", async () => {
  await assert.rejects(main(["--nope"], false), /usage:/);
  assert.equal(dashboardMode(["--background"], true), "background");
});

test("the foreground command prints the address of a dashboard it keeps serving", async (t) => {
  fakeHome(t);
  const lines: string[] = [];
  t.mock.method(console, "log", (line: string) => { lines.push(line); });
  const dashboard = await main([], false);
  t.after(() => dashboard?.close());
  assert.match(lines[0]!, /^Agentkit activity\nhttp:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}$/);
});

test("the background command hands its address to the parent and disconnects", async (t) => {
  fakeHome(t);
  const sent: string[] = [];
  let disconnected = 0;
  const original = { send: process.send, disconnect: process.disconnect };
  process.send = ((message: string, done?: () => void) => { sent.push(message); done?.(); return true; }) as typeof process.send;
  process.disconnect = (() => { disconnected++; }) as typeof process.disconnect;
  t.after(() => { process.send = original.send; process.disconnect = original.disconnect; });
  const dashboard = await main(["--background"], true);
  t.after(() => dashboard?.close());
  assert.match(sent[0]!, /^http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}$/);
  assert.equal(disconnected, 1);
});

test("the background command works without a parent channel", async (t) => {
  fakeHome(t);
  const original = { send: process.send, disconnect: process.disconnect };
  process.send = undefined;
  process.disconnect = undefined as never;
  t.after(() => { process.send = original.send; process.disconnect = original.disconnect; });
  const dashboard = await main(["--background"], true);
  await dashboard?.close();
});

test("opening asks a running service first and otherwise starts a background dashboard", async (t) => {
  const home = fakeHome(t);
  const calls = fakeSpawn(t, {
    dashboard: (child) => child.emit("message", address),
    browser: (child) => child.emit("exit", 0),
  });
  assert.equal(await main(["--open"], false), undefined);
  assert.equal(await main(["--open-control"], false), undefined);
  const browsers = calls.filter((call) => call.command !== process.execPath);
  assert.equal(browsers.length, 2);
  assert.match(browsers[0]!.args.at(-1)!, /^file:/);
  assert.equal(calls.filter((call) => call.command === process.execPath).length, 2);
  assert.ok(calls[0]!.args.includes("--background"));
  assert.ok(home);
});

test("opening reports a dashboard that never answers, answers badly or goes away", async (t) => {
  fakeHome(t);
  const scenarios: Array<[string, (child: FakeChild) => void, RegExp]> = [
    ["a bad address", (child) => child.emit("message", "http://example.invalid/"), /invalid address/],
    ["a non-text message", (child) => child.emit("message", 5), /invalid address/],
    ["an error", (child) => child.emit("error", new Error("spawn failed")), /spawn failed/],
    ["an early exit", (child) => child.emit("exit", 1), /could not start/],
    ["a closed channel", (child) => child.emit("disconnect"), /closed its connection/],
  ];
  for (const [name, dashboard, message] of scenarios) {
    const calls = fakeSpawn(t, { dashboard });
    await assert.rejects(main(["--open"], false), message, name);
    assert.equal(calls[0]!.child.killed, true, name);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test("a dashboard that does not start within five seconds is given up on", { timeout: 20_000 }, async (t) => {
  fakeHome(t);
  const calls = fakeSpawn(t, {});
  await assert.rejects(main(["--open"], false), /did not start in time/);
  assert.equal(calls[0]!.child.killed, true);
});

test("the browser helper's failure removes the handoff page and is reported", async (t) => {
  fakeHome(t);
  const scenarios: Array<[(child: FakeChild) => void, RegExp]> = [
    [(child) => child.emit("exit", 3), /Could not open the dashboard/],
    [(child) => child.emit("error", new Error("no browser")), /no browser/],
  ];
  for (const [browser, message] of scenarios) {
    fakeSpawn(t, { dashboard: (child) => child.emit("message", address), browser });
    await assert.rejects(main(["--open"], false), message);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test("a browser helper that stays open does not hold the command up", async (t) => {
  fakeHome(t);
  fakeSpawn(t, { dashboard: (child) => child.emit("message", address) });
  await main(["--open"], false);
});

test("opening goes straight to a running service when one answers", { skip: process.platform === "win32" && "the service socket sits under HOME only on macOS and Linux" }, async (t) => {
  const home = fakeHome(t);
  const state = join(home, ".local", "state", "agentkit", "dashboard-service");
  const url = `http://127.0.0.1:4455/#launch-${hash}`;
  const service = await startServiceTransport({ stateDirectory: state, openDashboard: async () => url });
  t.after(() => service.close());
  await service.publish(4455);
  const calls = fakeSpawn(t, { browser: (child) => child.emit("exit", 0) });
  await main(["--open"], false);
  assert.equal(calls.length, 1);
  assert.notEqual(calls[0]!.command, process.execPath);
});

test("the service command serves until it is told to stop, then closes cleanly", async (t) => {
  fakeHome(t);
  const exits: unknown[] = [];
  t.mock.method(process, "exit", (code?: number) => { exits.push(code); });
  const before = { int: process.listenerCount("SIGINT"), term: process.listenerCount("SIGTERM") };
  void main(["--service"], false);
  const deadline = Date.now() + 10_000;
  while (process.listenerCount("SIGINT") === before.int && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(process.listenerCount("SIGINT"), before.int + 1);
  process.emit("SIGINT");
  while (!exits.length && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(exits.length, 1);
  for (const listener of process.listeners("SIGTERM").slice(before.term)) process.off("SIGTERM", listener);
});

test("a handoff page is removed by its own timer-free cleanup and refuses addresses that are not the dashboard's", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit handoff "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const bad of ["not a url", "https://127.0.0.1:1/#" + hash, "http://example.invalid:1/#" + hash, "http://127.0.0.1/#" + hash,
    `http://127.0.0.1:1/other#${hash}`, `http://127.0.0.1:1/?view=other#${hash}`, "http://u:p@127.0.0.1:1/#" + hash, "http://127.0.0.1:1/#short"]) {
    await assert.rejects(createDashboardBrowserHandoff(bad, root), /launch address is invalid/, bad);
  }
  const handoff = await createDashboardBrowserHandoff(`http://127.0.0.1:1/?view=overview#launch-${hash}`, root);
  await handoff.cleanup();
  await handoff.cleanup();
});

test("a handoff that cannot be written leaves nothing behind", async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit handoff fail "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(fsPromises, "writeFile", async () => { throw new Error("disk full"); });
  syncBuiltinESMExports();
  try {
    await assert.rejects(createDashboardBrowserHandoff(address, root), /disk full/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.deepEqual(fs.readdirSync(root), []);
});

test("expired handoff cleanup skips what it does not own and reports real read errors", { skip: process.platform === "win32" && "modes and owners do not exist on Windows" }, async (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), "agentkit handoff clean "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await cleanupExpiredDashboardHandoffs(join(root, "absent"));
  fs.writeFileSync(join(root, "file"), "");
  await assert.rejects(cleanupExpiredDashboardHandoffs(join(root, "file")), { code: "ENOTDIR" });
  const marker = "<!-- Agentkit dashboard launch handoff -->\n";
  const old = new Date(Date.now() - 10 * 60_000);
  const make = (name: string, { mode = 0o700, page = `${marker}x`, pageMode = 0o600, aged = true, asFile = false, pageIsDirectory = false } = {}) => {
    const path = join(root, `agentkit-dashboard-launch-${name}`);
    if (asFile) { fs.writeFileSync(path, ""); return path; }
    fs.mkdirSync(path, { mode });
    fs.chmodSync(path, mode);
    if (pageIsDirectory) fs.mkdirSync(join(path, "index.html"));
    else if (page !== undefined) { fs.writeFileSync(join(path, "index.html"), page, { mode: pageMode }); fs.chmodSync(join(path, "index.html"), pageMode); }
    if (aged) fs.utimesSync(path, old, old);
    return path;
  };
  const keep = [make("file", { asFile: true }), make("loose", { mode: 0o755 }), make("young", { aged: false }), make("loosepage", { pageMode: 0o644 }),
    make("foreign", { page: "<html>mine</html>" }), make("pagedir", { pageIsDirectory: true })];
  const nopage = join(root, "agentkit-dashboard-launch-nopage");
  fs.mkdirSync(nopage, { mode: 0o700 });
  fs.utimesSync(nopage, old, old);
  keep.push(nopage);
  const gone = make("gone");
  await cleanupExpiredDashboardHandoffs(root);
  for (const path of keep) assert.ok(fs.existsSync(path), path);
  assert.equal(fs.existsSync(gone), false);
});

test("a repository folder the dashboard cannot read stops it from starting, and a missing one counts as empty", async (t) => {
  const readdirSync = fs.readdirSync;
  const failWith = (code: string) => {
    t.mock.restoreAll();
    t.mock.method(fs, "readdirSync", (...args: Parameters<typeof readdirSync>) => {
      if (String(args[0]).endsWith(`references${process.platform === "win32" ? "\\" : "/"}`)) throw Object.assign(new Error(code), { code });
      return readdirSync(...args);
    });
    syncBuiltinESMExports();
  };
  const state = fs.mkdtempSync(join(tmpdir(), "agentkit catalog "));
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); fs.rmSync(state, { recursive: true, force: true }); });
  failWith("ENOENT");
  const instance = await startDashboard({ stateDirectory: state, installationStateDirectory: state });
  await instance.close();
  failWith("EACCES");
  await assert.rejects(startDashboard({ stateDirectory: state, installationStateDirectory: state }), { code: "EACCES" });
});

test("a non-persistent background dashboard stops after it has been idle", async (t) => {
  const state = fs.mkdtempSync(join(tmpdir(), "agentkit idle "));
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  const instance = await startDashboard({ stateDirectory: state, installationStateDirectory: state, background: true, idleTimeoutMs: 400 });
  const url = new URL(instance.url);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  assert.equal((await fetch(new URL("/api/settings", url), { headers: { authorization } })).status, 200);
  assert.equal((await fetch(new URL("/api/settings", url), { headers: { authorization } })).status, 200);
  const deadline = Date.now() + 10_000;
  let stopped = false;
  // A bare TCP probe: an HTTP request would count as activity and keep the dashboard alive.
  while (!stopped && Date.now() < deadline) {
    stopped = await new Promise<boolean>((resolve) => {
      const socket = createConnection({ host: "127.0.0.1", port: Number(url.port) });
      socket.once("connect", () => { socket.destroy(); resolve(false); });
      socket.once("error", () => resolve(true));
    });
    if (!stopped) await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(stopped, true);
});

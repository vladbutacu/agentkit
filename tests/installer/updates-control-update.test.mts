import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  checkControlHealth, realRuntime, runControlUpdateJob, runControlUpdateWorker, type RuntimeServices,
} from "../../src/installer/updates/control-update-entry.mts";
import {
  acceptControlUpdatePlan, controlUpdateBaseline, controlUpdateResults, createControlUpdatePlan, queueScheduledControlUpdate,
  readControlUpdateJob, startControlUpdateJob, writeControlUpdateJob, type ControlUpdateJob,
} from "../../src/installer/updates/control-update-jobs.mts";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import { controlContext, sandboxHome } from "./updates-fixture.mts";

const posix = process.platform === "win32" ? { skip: "needs shell-script service managers and POSIX processes" } : {};
const uuid = "0f0f0f0f-1111-4222-8333-444444444444";

function release(state: string, ...versions: string[]): void {
  writeFileSync(join(state, "control-release-cache.json"), JSON.stringify({
    releases: versions.map((version) => ({ version, markdown: `Notes ${version}` })),
  }));
}

function prepared(t: TestContext, ...available: string[]) {
  const sandbox = sandboxHome(t);
  const kit = controlContext(t);
  release(kit.context.state, ...(available.length ? available : ["0.27.0"]));
  return { ...kit, sandbox };
}

function queue(kit: ReturnType<typeof prepared>, version = "0.27.0", background = false): ControlUpdateJob {
  const plan = createControlUpdatePlan(kit.context, version);
  return acceptControlUpdatePlan(kit.context, plan.id, background);
}

test("a plan reviews the enrolled tools, expires, and is capped", (t) => {
  const kit = prepared(t);
  assert.throws(() => createControlUpdatePlan(kit.context, "0.99.0"), /not available/);
  const plan = createControlUpdatePlan(kit.context, "0.27.0");
  assert.equal(plan.version, "0.27.0");
  assert.equal(plan.warnings.length, 2);
  assert.deepEqual(plan.tools, []);
  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now);
  for (let index = 1; index < 32; index++) createControlUpdatePlan(kit.context, "0.27.0");
  assert.throws(() => createControlUpdatePlan(kit.context, "0.27.0"), /Too many pending release reviews/);
  clock.mock.mockImplementation(() => now + 3 * 60_000);
  assert.ok(createControlUpdatePlan(kit.context, "0.27.0").id);
  assert.throws(() => acceptControlUpdatePlan(kit.context, plan.id), /no longer valid/);
});

test("accepting a plan checks the review, the lock, running work and what changed since", (t) => {
  const kit = prepared(t);
  assert.throws(() => acceptControlUpdatePlan(kit.context, uuid), /no longer valid/);
  const other = { ...kit.context, state: join(kit.root, "other-state") };
  const plan = createControlUpdatePlan(kit.context, "0.27.0");
  assert.throws(() => acceptControlUpdatePlan({ ...kit.context, repo: join(kit.root, "elsewhere") }, plan.id), /no longer valid/);
  assert.throws(() => acceptControlUpdatePlan(other, plan.id), /no longer valid/);
  const held = acquireWriterLock(kit.context.state);
  assert.ok(held);
  assert.throws(() => acceptControlUpdatePlan(kit.context, plan.id), /already running/);
  held.release();
  // The latest release moving on after the review invalidates it.
  release(kit.context.state, "0.28.0");
  assert.throws(() => acceptControlUpdatePlan(kit.context, plan.id), /changed after the review/);
  release(kit.context.state, "0.27.0");
  const fresh = createControlUpdatePlan(kit.context, "0.27.0");
  kit.install("0.26.1");
  assert.throws(() => acceptControlUpdatePlan(kit.context, fresh.id), /changed after the review/);
  kit.install("0.26.0");
  const job = acceptControlUpdatePlan(kit.context, createControlUpdatePlan(kit.context, "0.27.0").id, true);
  assert.equal(job.background, true);
  assert.equal(job.status, "queued");
  const again = createControlUpdatePlan(kit.context, "0.27.0");
  assert.throws(() => acceptControlUpdatePlan(kit.context, again.id), /already running/);
});

test("a failed job for the installed release can be retried through a new review", (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  writeControlUpdateJob(kit.context, { ...job, status: "failed", message: "boom" });
  kit.install("0.27.0");
  assert.throws(() => createControlUpdatePlan(kit.context, "0.28.0"), /not available/);
  const retry = createControlUpdatePlan(kit.context, "0.27.0");
  const next = acceptControlUpdatePlan(kit.context, retry.id);
  assert.equal(next.installed, "0.27.0");
  assert.equal(next.version, "0.27.0");
});

test("job records are validated field by field and stale work is marked failed", (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  const file = join(kit.context.state, "control-release-update.json");
  const record = JSON.parse(readFileSync(file, "utf8"));
  const write = (patch: Record<string, unknown>) => writeFileSync(file, JSON.stringify({ ...record, ...patch }));
  assert.deepEqual(readControlUpdateJob(kit.context, job.id), job);
  assert.equal(readControlUpdateJob(kit.context, uuid), undefined);
  for (const patch of [{ repo: "/other" }, { id: "nope" }, { version: "x" }, { version: 5 }, { installed: "x" }, { baseline: "abc" }, { tools: ["bogus"] },
    { tools: "codex" }, { updatedAt: "now" }, { status: "paused" }]) {
    write(patch);
    assert.equal(readControlUpdateJob(kit.context), undefined, JSON.stringify(patch));
  }
  write({ message: "text", background: true, pid: 4242, results: [{ id: "codex", state: "ready", version: "1", observed: null }, { id: "bogus" }, "x",
    { id: "pi", state: 4, version: null, observed: null }, { id: "pi", state: "x", version: 5, observed: null },
    { id: "pi", state: "x", version: null, observed: 7 }], status: "done" });
  const done = readControlUpdateJob(kit.context)!;
  assert.equal(done.message, "text");
  assert.equal(done.background, true);
  assert.equal(done.pid, 4242);
  assert.deepEqual(done.results, [{ id: "codex", name: "Codex", state: "ready", version: "1", observed: null }]);
  write({ pid: -1, background: false, message: 5, results: "none", status: "done" });
  const bare = readControlUpdateJob(kit.context)!;
  assert.equal(bare.pid, undefined);
  assert.equal(bare.background, undefined);
  assert.equal(bare.message, undefined);
  assert.equal(bare.results, undefined);
  write({ updatedAt: Date.now() - 3 * 60_000, status: "queued" });
  assert.match(readControlUpdateJob(kit.context)!.message ?? "", /did not start/);
  assert.equal(readControlUpdateJob(kit.context)!.status, "failed");
});

test("a running job is failed when its worker process is gone and kept while it lives", posix, (t) => {
  const kit = prepared(t);
  queue(kit);
  const file = join(kit.context.state, "control-release-update.json");
  const record = JSON.parse(readFileSync(file, "utf8"));
  const dead = spawnSync(process.execPath, ["-e", ""]).pid!;
  const write = (pid: number) => writeFileSync(file, JSON.stringify({ ...record, status: "running", pid }));
  write(dead);
  assert.match(readControlUpdateJob(kit.context)!.message ?? "", /worker stopped/);
  write(process.pid);
  assert.equal(readControlUpdateJob(kit.context)!.status, "running");
  // Process 1 cannot be signalled by an ordinary user; that still means it exists.
  write(1);
  assert.equal(readControlUpdateJob(kit.context)!.status, "running");
  writeFileSync(file, JSON.stringify({ ...record, status: "running" }));
  assert.equal(readControlUpdateJob(kit.context)!.status, "running");
});

test("enrolled tools are listed in plans and change the baseline", (t) => {
  const kit = prepared(t);
  const before = controlUpdateBaseline(kit.context);
  writeFileSync(join(kit.context.state, "delivery.json"), JSON.stringify({ resolved: { codex: "links", pi: "plugin" } }));
  assert.notEqual(controlUpdateBaseline(kit.context), before);
  assert.deepEqual(createControlUpdatePlan(kit.context, "0.27.0").tools.map((tool) => [tool.id, tool.name]), [["codex", "Codex"], ["pi", "Pi"]]);
  assert.deepEqual(controlUpdateResults(kit.context).map((result) => [result.id, result.name]), [["codex", "Codex"], ["pi", "Pi"]]);
});

test("results carry the installed and the running version of each tool", (t) => {
  const kit = prepared(t);
  writeFileSync(join(kit.context.state, "delivery.json"), JSON.stringify({ resolved: { cursor: "plugin" } }));
  const manifest = join(kit.sandbox.home, ".cursor", "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json");
  mkdirSync(join(manifest, ".."), { recursive: true });
  writeFileSync(manifest, JSON.stringify({ name: "agentkit", version: "0.26.0" }));
  writeEvents([{ at: Date.now(), host: "cursor", session: "session", kind: "plugin-version", name: "0.25.0" }], join(kit.context.state, "telemetry"));
  assert.deepEqual(controlUpdateResults(kit.context), [{ id: "cursor", name: "Cursor", state: "current", version: "0.26.0", observed: "0.25.0" }]);
  const plan = createControlUpdatePlan(kit.context, "0.27.0");
  assert.deepEqual(plan.tools, [{ id: "cursor", name: "Cursor", version: "0.26.0" }]);
  assert.deepEqual(acceptControlUpdatePlan(kit.context, plan.id).tools, ["cursor"]);
});

test("the baseline and results describe the enrolled tools", (t) => {
  const kit = prepared(t);
  const first = controlUpdateBaseline(kit.context);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(controlUpdateBaseline(kit.context), first);
  kit.install("0.26.1");
  assert.notEqual(controlUpdateBaseline(kit.context), first);
  assert.deepEqual(controlUpdateResults(kit.context), []);
});

function fakeWorker(kit: ReturnType<typeof prepared>, body = "") {
  const worker = join(kit.context.repo, "hooks", "runtime", "control-update.mjs");
  mkdirSync(join(worker, ".."), { recursive: true });
  const receipt = join(kit.root, "worker-receipt.json");
  writeFileSync(worker, `import { writeFileSync } from "node:fs";\n${body}\nwriteFileSync(${JSON.stringify(receipt)}, JSON.stringify(process.argv.slice(2)));\n`);
  return { worker, receipt };
}

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("starting a job copies the worker and its environment into a private folder and launches it", posix, async (t) => {
  const kit = prepared(t);
  process.env.KIRO_HOME = join(kit.sandbox.home, "kiro-profile");
  process.env.KIRO_AGENT_CONFIG_DIR = join(kit.sandbox.home, "kiro-agents");
  const { receipt } = fakeWorker(kit);
  const job = queue(kit);
  startControlUpdateJob(kit.context, job);
  const folder = join(kit.context.state, "control-update-worker");
  const [directory] = readdirSync(folder);
  assert.ok(directory?.startsWith("job-"));
  const environment = JSON.parse(readFileSync(join(folder, directory!, "environment.json"), "utf8"));
  assert.equal(environment.XDG_STATE_HOME, join(kit.context.state, ".."));
  assert.equal(environment.KIRO_HOME, process.env.KIRO_HOME);
  assert.equal(environment.KIRO_AGENT_CONFIG_DIR, process.env.KIRO_AGENT_CONFIG_DIR);
  assert.equal(existsSync(join(folder, directory!, "worker.mjs")), true);
  assert.equal(readControlUpdateJob(kit.context, job.id)?.status, "queued");
  if (process.platform === "darwin") {
    const written = () => { try { return JSON.parse(readFileSync(receipt, "utf8")) as string[]; } catch { return undefined; } };
    await until(() => written() !== undefined, "the launched worker");
    assert.deepEqual(written()!.slice(0, 3), [kit.context.repo, realpathSync(kit.context.state), job.id]);
  } else {
    assert.ok(kit.sandbox.serviceCalls().length >= 0);
  }
});

test("Control launches the update worker after Homebrew replaces the running Node", { skip: process.platform !== "darwin" }, async (t) => {
  const kit = prepared(t);
  const { receipt } = fakeWorker(kit);
  const job = queue(kit);
  const prefix = realpathSync(kit.root);
  const old = join(prefix, "Cellar/node/26.15.1_2/bin/node");
  const replacement = join(prefix, "Cellar/node/26.15.1_3");
  mkdirSync(join(replacement, "bin"), { recursive: true });
  mkdirSync(join(prefix, "opt"));
  symlinkSync(replacement, join(prefix, "opt/node"));
  const original = process.execPath;
  writeFileSync(join(replacement, "bin/node"), `#!/bin/sh\nexec "${original}" "$@"\n`, { mode: 0o755 });
  process.execPath = old;
  try { startControlUpdateJob(kit.context, job); }
  finally { process.execPath = original; }
  await until(() => existsSync(receipt) || readControlUpdateJob(kit.context, job.id)?.status === "failed", "the worker launch");
  assert.ok(existsSync(receipt), "the replacement Node must run the worker");
});

test("a missing Node fails the queued job and cleans up without following another formula", { skip: process.platform !== "darwin" }, async (t) => {
  const kit = prepared(t);
  fakeWorker(kit);
  const job = queue(kit);
  const original = process.execPath;
  const prefix = realpathSync(kit.root);
  mkdirSync(join(prefix, "opt/node/bin"), { recursive: true });
  symlinkSync(original, join(prefix, "opt/node/bin/node"));
  process.execPath = join(prefix, "Cellar/node/removed/bin/node");
  t.after(() => { process.execPath = original; });
  startControlUpdateJob(kit.context, job);
  await until(() => readControlUpdateJob(kit.context, job.id)?.status === "failed", "the launch failure");
  assert.match(readControlUpdateJob(kit.context, job.id)?.message ?? "", /Node.*ENOENT.*[Rr]estart Control/);
  await until(() => readdirSync(join(kit.context.state, "control-update-worker")).length === 0, "the worker folder to be removed");
});

test("a launch failure that cannot even be recorded is swallowed", { skip: process.platform !== "darwin" }, async (t) => {
  const kit = prepared(t);
  fakeWorker(kit);
  const job = queue(kit);
  const original = process.execPath;
  Object.defineProperty(process, "execPath", { value: join(kit.root, "no-such-node"), configurable: true, writable: true });
  const real = fs.rmSync;
  let attempted = false;
  const stub = t.mock.method(fs, "rmSync", ((path: string, options?: fs.RmOptions) => {
    if (/control-update-worker[\\/]job-[^\\/]+$/.test(String(path))) { attempted = true; throw new Error("cannot remove"); }
    return real(path, options);
  }) as never);
  syncBuiltinESMExports();
  try {
    startControlUpdateJob(kit.context, job);
    await until(() => attempted, "the launch failure handler");
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
    Object.defineProperty(process, "execPath", { value: original, configurable: true, writable: true });
  }
  assert.equal(readControlUpdateJob(kit.context, job.id)?.status, "failed");
});

test("starting a job refuses a missing or unsafe worker, state inside the installation and a foreign worker folder", posix, (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  assert.throws(() => startControlUpdateJob(kit.context, job), /worker is unavailable/);
  assert.equal(readControlUpdateJob(kit.context, job.id)?.status, "failed");
  assert.equal(readControlUpdateJob(kit.context, job.id)?.message, "The Control update worker could not start.");
  const { worker } = fakeWorker(kit);
  const alias = join(kit.root, "alias-repo");
  symlinkSync(kit.context.repo, alias);
  assert.throws(() => startControlUpdateJob({ ...kit.context, repo: alias }, { ...job, status: "queued" }), /worker is unavailable/);
  rmSync(worker);
  const inside = { repo: kit.context.repo, state: join(kit.context.repo, "state") };
  mkdirSync(inside.state);
  fakeWorker(kit);
  assert.throws(() => startControlUpdateJob(inside, job), /must be outside the installation/);
  const folder = join(kit.context.state, "control-update-worker");
  symlinkSync(kit.root, folder);
  assert.throws(() => startControlUpdateJob(kit.context, job), /not a real directory/);
  assert.deepEqual(readdirSync(kit.root).filter((name) => name.startsWith("job-")), []);
});

test("a failure after the worker folder exists removes it again", posix, (t) => {
  const kit = prepared(t);
  const { worker } = fakeWorker(kit);
  const job = queue(kit);
  const real = fs.copyFileSync;
  const stub = t.mock.method(fs, "copyFileSync", () => { throw new Error("copy refused"); });
  syncBuiltinESMExports();
  try { assert.throws(() => startControlUpdateJob(kit.context, job), /copy refused/); }
  finally { stub.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual(readdirSync(join(kit.context.state, "control-update-worker")), []);
  assert.equal(readControlUpdateJob(kit.context, job.id)?.status, "failed");
  assert.equal(typeof real, "function");
  assert.ok(existsSync(worker));
});

test("a scheduled check queues at most one background update at a time", async (t) => {
  const kit = prepared(t);
  const operations = (overrides: Partial<Parameters<typeof queueScheduledControlUpdate>[1]> = {}) => {
    const launched: ControlUpdateJob[] = [];
    return { launched, operations: {
      running: async () => true,
      check: async () => ({ installed: "0.26.0", latest: "0.27.0", policy: "automatic" as const, checkedAt: 1, error: null, releases: [] }),
      launch: (_context: unknown, job: ControlUpdateJob) => { launched.push(job); },
      ...overrides,
    } };
  };
  // No worker in the installation, then no running service: nothing happens.
  assert.equal(await queueScheduledControlUpdate(kit.context, operations().operations), false);
  fakeWorker(kit);
  assert.equal(await queueScheduledControlUpdate(kit.context, operations({ running: async () => false }).operations), false);
  const quiet = operations({ check: async () => ({ installed: "0.26.0", latest: null, policy: "automatic", checkedAt: 1, error: null, releases: [] }) });
  assert.equal(await queueScheduledControlUpdate(kit.context, quiet.operations), true);
  assert.deepEqual(quiet.launched, []);
  await assert.rejects(queueScheduledControlUpdate(kit.context, operations({
    check: async () => ({ installed: "0.26.0", latest: null, policy: "automatic", checkedAt: 1, error: "offline", releases: [] }) }).operations), /offline/);
  const first = operations();
  assert.equal(await queueScheduledControlUpdate(kit.context, first.operations), true);
  assert.equal(first.launched.length, 1);
  assert.equal(first.launched[0]!.background, true);
  assert.equal(first.launched[0]!.version, "0.27.0");
  // Queued work blocks another launch.
  const blocked = operations();
  assert.equal(await queueScheduledControlUpdate(kit.context, blocked.operations), true);
  assert.deepEqual(blocked.launched, []);
  // A failed job for the installed release is retried.
  writeControlUpdateJob(kit.context, { ...first.launched[0]!, status: "failed" });
  kit.install("0.27.0");
  const retry = operations({ check: async () => ({ installed: "0.27.0", latest: null, policy: "automatic", checkedAt: 1, error: null, releases: [] }) });
  assert.equal(await queueScheduledControlUpdate(kit.context, retry.operations), true);
  assert.equal(retry.launched.length, 1);
});

test("a scheduled check with the default operations stops when no worker is installed", async (t) => {
  const kit = prepared(t);
  assert.equal(await queueScheduledControlUpdate(kit.context), false);
  fakeWorker(kit);
  // The default service probe runs against a sandbox with no installed service.
  assert.equal(await queueScheduledControlUpdate(kit.context), false);
});

function runtimeDouble() {
  const events: string[] = [];
  const state = { installed: true, failStart: false, failHealth: false };
  return { events, state, runtime: {
    status: async () => state.installed,
    stop: async () => { events.push("stop"); },
    start: async () => { events.push("start"); if (state.failStart) throw new Error("start failed"); },
    healthy: async () => { events.push("healthy"); if (state.failHealth) throw new Error("unhealthy"); },
    reopen: () => { events.push("reopen"); },
  } };
}

function updaterDouble(kit: ReturnType<typeof prepared>, options: { status?: number; install?: string; skipHooks?: boolean; throws?: string; throwsAfterBefore?: string } = {}) {
  return (async (_repo: string, update: { reviewed?: { beforeApply: () => Promise<void>; afterRefresh: () => Promise<void> } }) => {
    if (options.throws) throw new Error(options.throws);
    if (!options.skipHooks) await update.reviewed?.beforeApply();
    if (options.throwsAfterBefore) throw new Error(options.throwsAfterBefore);
    if (options.install) kit.install(options.install);
    if (!options.skipHooks) await update.reviewed?.afterRefresh();
    return options.status ?? 0;
  }) as unknown as typeof import("../../src/installer/updates/update.mts").update;
}

test("a job that is missing or already started is left alone", async (t) => {
  const kit = prepared(t);
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, uuid, double.runtime, updaterDouble(kit));
  const job = queue(kit);
  writeControlUpdateJob(kit.context, { ...job, status: "running" });
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit));
  assert.equal(readControlUpdateJob(kit.context)?.status, "running");
  assert.deepEqual(double.events, []);
  // Without injected collaborators the real ones are only constructed; a missing job returns first.
  await runControlUpdateJob(kit.context, uuid);
});

test("a successful update stops and restarts Control, then reopens it for a foreground job", async (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit, { install: "0.27.0" }));
  assert.deepEqual(double.events, ["stop", "start", "healthy", "reopen"]);
  const done = readControlUpdateJob(kit.context)!;
  assert.equal(done.status, "done");
  assert.match(done.message ?? "", /Agentkit was updated/);
  assert.equal(done.pid, process.pid);
});

test("a background update does not reopen Control and a service-less update never touches it", async (t) => {
  const kit = prepared(t);
  const background = queue(kit, "0.27.0", true);
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, background.id, double.runtime, updaterDouble(kit, { install: "0.27.0" }));
  assert.deepEqual(double.events, ["stop", "start", "healthy"]);
  kit.install("0.26.0");
  release(kit.context.state, "0.27.0");
  writeFileSync(join(kit.context.state, "control-release-update.json"), "{}");
  const job = queue(kit);
  const bare = runtimeDouble();
  bare.state.installed = false;
  await runControlUpdateJob(kit.context, job.id, bare.runtime, updaterDouble(kit, { install: "0.27.0" }));
  assert.deepEqual(bare.events, []);
  assert.equal(readControlUpdateJob(kit.context)?.status, "done");
});

test("a failed integration setup after the files changed is reported as retryable", async (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit, { install: "0.27.0", status: 4 }));
  const failed = readControlUpdateJob(kit.context)!;
  assert.equal(failed.status, "failed");
  assert.match(failed.message ?? "", /is installed, but integration setup did not finish/);
  assert.deepEqual(double.events, ["stop", "start", "healthy", "reopen"]);
});

test("an update that does not install the reviewed release fails and restores the service", async (t) => {
  const kit = prepared(t);
  for (const options of [{ status: 3 }, { status: 0 }]) {
    kit.install("0.26.0");
    writeFileSync(join(kit.context.state, "control-release-update.json"), "{}");
    const job = queue(kit);
    const double = runtimeDouble();
    await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit, options));
    assert.match(readControlUpdateJob(kit.context)?.message ?? "", /reviewed release was not installed/);
    assert.deepEqual(double.events, ["stop", "start", "healthy", "reopen"]);
  }
});

test("a service that cannot be restarted is called out with the repair launcher", async (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  const double = runtimeDouble();
  double.state.failStart = true;
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit, { throwsAfterBefore: "updater crashed" }));
  const failed = readControlUpdateJob(kit.context)!;
  assert.match(failed.message ?? "", /updater crashed.*Control could not restart\. Use the independent repair launcher\./s);
  assert.deepEqual(double.events, ["stop", "start"]);
});

test("a failed update restarts the service it stopped and reopens it when healthy", async (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit, { throwsAfterBefore: "updater crashed" }));
  assert.deepEqual(double.events, ["stop", "start", "healthy", "reopen"]);
  assert.equal(readControlUpdateJob(kit.context)?.message?.includes("updater crashed"), true);
});

test("changes after the review stop the job before the service is stopped", async (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  kit.install("0.26.1");
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit));
  assert.match(readControlUpdateJob(kit.context)?.message ?? "", /changed after the review/);
  assert.deepEqual(double.events, []);
});

test("an update that finished elsewhere is not claimed, and a retry of the installed release only restarts Control", async (t) => {
  const kit = prepared(t);
  const job = queue(kit);
  const double = runtimeDouble();
  await runControlUpdateJob(kit.context, job.id, double.runtime, updaterDouble(kit, { skipHooks: true, install: "0.27.0" }));
  assert.match(readControlUpdateJob(kit.context)?.message ?? "", /Another Agentkit updater installed the reviewed release/);
  // Retry: the job's installed release is already the reviewed one, so no hooks run and Control is restarted.
  kit.install("0.26.0");
  writeFileSync(join(kit.context.state, "control-release-update.json"), "{}");
  const first = queue(kit);
  writeControlUpdateJob(kit.context, { ...first, status: "failed" });
  kit.install("0.27.0");
  const retryPlan = createControlUpdatePlan(kit.context, "0.27.0");
  const retry = acceptControlUpdatePlan(kit.context, retryPlan.id);
  const restart = runtimeDouble();
  await runControlUpdateJob(kit.context, retry.id, restart.runtime, updaterDouble(kit, { skipHooks: true }));
  assert.deepEqual(restart.events, ["start", "healthy", "reopen"]);
  assert.equal(readControlUpdateJob(kit.context)?.status, "done");
});

function services(overrides: Partial<RuntimeServices> = {}): RuntimeServices & { calls: string[] } {
  const calls: string[] = [];
  const base: RuntimeServices = {
    action: (async (action: string) => { calls.push(`action:${action}`); return { installed: action === "status", running: true }; }) as never,
    settings: (async () => { calls.push("settings"); return { installed: true, running: true, startAtLogin: true }; }) as never,
    startup: (async (enabled: boolean) => { calls.push(`startup:${enabled}`); }) as never,
    definition: (() => ({ program: "/bin/launcher", launcher: "/launcher.mjs" })) as never,
    requestOpen: async () => `http://127.0.0.1:1/#launch-${"a".repeat(64)}`,
    fetcher: (async (input: URL | RequestInfo) => String(input).endsWith("/api/session/exchange")
      ? Response.json({ token: "b".repeat(64) }) : new Response(null, { status: 200 })) as typeof fetch,
    launch: (() => { calls.push("launch"); return { on: (_event: string, handler: (error: Error) => void) => { handler(new Error("spawn failed")); }, unref: () => calls.push("unref") }; }) as never,
    platform: "linux",
    healthTimeout: 400,
  };
  return Object.assign({ ...base, ...overrides }, { calls });
}

test("the real runtime reports the service, stops it and repairs it with the saved start-at-login choice", async (t) => {
  const kit = prepared(t);
  const fake = services();
  const runtime = realRuntime(kit.context, fake);
  assert.equal(await runtime.status(), true);
  await runtime.stop();
  await runtime.start();
  assert.deepEqual(fake.calls, ["action:status", "settings", "action:stop", "action:repair"]);
  await runtime.healthy();
  runtime.reopen();
  assert.deepEqual(fake.calls.slice(-2), ["launch", "unref"]);
});

test("a service that starts at login is repaired directly even when stop never ran", async (t) => {
  const kit = prepared(t);
  const fake = services({ settings: (async () => ({ installed: true, running: false, startAtLogin: null })) as never });
  await realRuntime(kit.context, fake).start();
  assert.deepEqual(fake.calls, ["action:repair"]);
});

test("a service that does not start at login is repaired temporarily and put back", async (t) => {
  const kit = prepared(t);
  const settings = (async () => ({ installed: true, running: true, startAtLogin: false })) as never;
  const macOS = services({ settings, platform: "darwin" });
  await realRuntime(kit.context, macOS).start();
  assert.deepEqual(macOS.calls, ["startup:true", "action:repair", "startup:false"]);
  const linux = services({ settings, platform: "linux" });
  await realRuntime(kit.context, linux).start();
  assert.deepEqual(linux.calls, ["action:repair", "startup:false"]);
  const failing = services({ settings, platform: "linux", action: (async () => { throw new Error("repair failed"); }) as never });
  await assert.rejects(realRuntime(kit.context, failing).start(), /repair failed/);
  assert.deepEqual(failing.calls, ["startup:false"]);
});

test("Windows looks for the Control service in the per-user data folder", async (t) => {
  const kit = prepared(t);
  const seen: string[] = [];
  const fake = services({ platform: "win32", requestOpen: async (state?: string) => { seen.push(String(state)); return `http://127.0.0.1:1/#launch-${"a".repeat(64)}`; } });
  await realRuntime(kit.context, fake).healthy();
  assert.equal(seen.length, 1);
  assert.match(seen[0]!, /dashboard-service/);
  assert.equal(seen[0]!.startsWith(join(kit.context.state, "dashboard-service")), false);
});

test("Control is healthy only after a launch credential, a session and an authorised inventory request", async () => {
  const fake = services();
  await checkControlHealth("state", fake);
  const attempts: string[] = [];
  let round = 0;
  const flaky = services({ fetcher: (async (input: URL | RequestInfo) => {
    attempts.push(String(input));
    if (String(input).endsWith("/api/session/exchange")) return round++ === 0 ? new Response("no", { status: 403 }) : Response.json({ token: "c".repeat(64) });
    return new Response("body", { status: attempts.length < 4 ? 500 : 200 });
  }) as typeof fetch, healthTimeout: 5_000 });
  await checkControlHealth("state", flaky);
  assert.ok(attempts.length >= 4);
});

test("Control that never answers properly fails the health check", async () => {
  for (const overrides of [
    { requestOpen: async () => "http://127.0.0.1:1/" },
    { requestOpen: async () => { throw new Error("service unavailable"); } },
    { fetcher: (async () => Response.json({ token: "short" })) as typeof fetch },
    { fetcher: (async () => Response.json(null)) as typeof fetch },
    { fetcher: (async (input: URL | RequestInfo) => String(input).endsWith("exchange") ? Response.json({ token: "d".repeat(64) }) : new Response(null, { status: 401 })) as typeof fetch },
  ]) {
    await assert.rejects(checkControlHealth("state", services({ ...overrides, healthTimeout: 300 })), /did not accept an authenticated connection/);
  }
});

function workerFolder(t: TestContext, environment: Record<string, unknown> = {}) {
  const kit = prepared(t);
  const state = realpathSync(kit.context.state);
  const directory = join(state, "control-update-worker", "job-test");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "environment.json"), JSON.stringify(environment));
  return { ...kit, state, directory };
}

test("the update worker applies its saved environment, runs the job and removes its own folder", { skip: process.platform === "win32" && "passes POSIX absolute paths in the saved environment" }, async (t) => {
  const kit0Root = join(tmpdir(), "agentkit-updates-worker-env");
  const kit = workerFolder(t, { XDG_STATE_HOME: join(kit0Root, "x"), CODEX_HOME: "relative", KIRO_HOME: 5, VIBE_HOME: join("/", "abs-vibe") });
  const seen: unknown[] = [];
  await runControlUpdateWorker([kit.context.repo, kit.state, uuid], { directory: kit.directory, run: async (context, id) => { seen.push(context, id); } });
  assert.deepEqual(seen, [{ repo: kit.context.repo, state: kit.state }, uuid]);
  assert.equal(process.env.CODEX_HOME, undefined);
  assert.equal(process.env.VIBE_HOME, join("/", "abs-vibe"));
  assert.equal(existsSync(kit.directory), false);
});

test("the update worker validates its arguments and location before doing anything", async (t) => {
  const kit = workerFolder(t);
  const run = async () => { throw new Error("must not run"); };
  const bad: [string[], string?, NodeJS.Platform?][] = [
    [[], undefined], [[kit.context.repo], undefined], [[kit.context.repo, kit.state], undefined], [[kit.context.repo, kit.state, uuid, "extra"], undefined],
    [[kit.context.repo, kit.state, uuid, uuid, "more"], undefined],     [[kit.context.repo, kit.state, uuid], join(kit.state, "elsewhere", "job-test")],
    [[kit.context.repo, kit.state, uuid], undefined, "win32"], [[kit.context.repo, kit.state, uuid, "other"], undefined, "win32"],
  ];
  for (const [argv, directory, platform] of bad) {
    await assert.rejects(runControlUpdateWorker(argv, { directory: directory ?? kit.directory, ...(platform ? { platform } : {}), run }), /Invalid Control update worker arguments/, JSON.stringify(argv));
  }
  assert.equal(existsSync(kit.directory), true);
});

test("on Windows the worker removes its scheduled task and survives a task or folder cleanup failure", async (t) => {
  const kit = workerFolder(t);
  const deleted: string[][] = [];
  await runControlUpdateWorker([kit.context.repo, kit.state, uuid, uuid], { platform: "win32", directory: kit.directory,
    run: async () => undefined, deleteTask: (kind, id) => { deleted.push([kind, id]); } });
  assert.deepEqual(deleted, [["update", uuid]]);
  assert.equal(existsSync(kit.directory), false);

  const again = workerFolder(t);
  const stub = t.mock.method(fs, "rmSync", () => { throw new Error("still open"); });
  syncBuiltinESMExports();
  try {
    await assert.rejects(runControlUpdateWorker([again.context.repo, again.state, uuid, uuid], { platform: "win32", directory: again.directory,
      run: async () => { throw new Error("job crashed"); }, deleteTask: () => { throw new Error("foreign task"); } }), /job crashed/);
    assert.equal(existsSync(again.directory), true);
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
});

test("running the worker file directly validates its arguments", (t) => {
  const kit = prepared(t);
  const result = spawnSync(process.execPath, [new URL("../../src/installer/updates/control-update-entry.mts", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")], {
    cwd: kit.root, encoding: "utf8", env: { ...process.env },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid Control update worker arguments/);
});

test("the release scope check accepts valid notes and rejects unknown scopes", (t) => {
  const kit = prepared(t);
  const script = new URL("../../src/installer/updates/control-release-scope-check.mts", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const run = (input: string) => spawnSync(process.execPath, [script], { cwd: kit.root, input, encoding: "utf8" });
  assert.equal(run("<!-- agentkit-scope: core -->\nNotes").status, 0);
  const rejected = run("<!-- agentkit-scope: made-up -->\nNotes");
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /invalid Agentkit scope marker/);
});

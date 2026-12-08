import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { runControlUpdateJob } from "../../src/installer/updates/control-update-entry.mts";
import { test } from "node:test";
import { createControlUpdatePlan, acceptControlUpdatePlan, queueScheduledControlUpdate, readControlUpdateJob } from "../../src/installer/updates/control-update-jobs.mts";

test("a reviewed release plan queues one durable job and cannot be replayed", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-control-update-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = { repo: join(root, "agentkit"), state: join(root, "state") };
  mkdirSync(join(context.repo, ".codex-plugin"), { recursive: true });
  mkdirSync(context.state, { recursive: true });
  const manifest = { name: "agentkit", version: "0.26.0" };
  writeFileSync(join(context.repo, ".codex-plugin", "plugin.json"), JSON.stringify(manifest));
  writeFileSync(join(context.state, "control-release-cache.json"), JSON.stringify({
    releases: [{ version: "0.27.0", markdown: "Release notes" }],
  }));
  assert.throws(() => createControlUpdatePlan(context, "0.99.0"), /not available/);
  const old = createControlUpdatePlan(context, "0.27.0");
  const plan = createControlUpdatePlan(context, "0.27.0");
  assert.notEqual(plan.id, old.id);
  const job = acceptControlUpdatePlan(context, plan.id);
  assert.equal(job.version, "0.27.0");
  assert.equal(job.status, "queued");
  assert.deepEqual(readControlUpdateJob(context, job.id), job);
  assert.throws(() => acceptControlUpdatePlan(context, plan.id), /no longer valid/);
  assert.throws(() => acceptControlUpdatePlan(context, old.id), /already running/);
  assert.equal(readControlUpdateJob(context, "not-a-job"), undefined);
});

test("the durable worker stops, verifies and reopens the existing Control service", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-control-worker-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = { repo: join(root, "agentkit"), state: join(root, "state") };
  mkdirSync(join(context.repo, ".codex-plugin"), { recursive: true });
  mkdirSync(context.state, { recursive: true });
  const manifest = join(context.repo, ".codex-plugin", "plugin.json");
  const install = (version: string) => writeFileSync(manifest, JSON.stringify({ name: "agentkit", version }));
  install("0.26.0");
  writeFileSync(join(context.state, "control-release-cache.json"), JSON.stringify({
    releases: [{ version: "0.27.0", markdown: "Release notes" }],
  }));
  const plan = createControlUpdatePlan(context, "0.27.0");
  acceptControlUpdatePlan(context, plan.id);
  const operations: string[] = [];
  await runControlUpdateJob(context, plan.id, {
    status: async () => true,
    stop: async () => { operations.push("stop"); },
    start: async () => { operations.push("start"); },
    healthy: async () => { operations.push("verify"); },
    reopen: () => { operations.push("open"); },
  }, async (repo, options) => {
    assert.equal(repo, context.repo);
    assert.ok(options);
    assert.deepEqual(options.loadTools?.(), []);
    assert.equal(options.reviewed?.version, "0.27.0");
    await options.reviewed?.beforeApply();
    install("0.27.0");
    operations.push("install");
    await options.reviewed?.afterRefresh();
    return 0;
  });
  assert.deepEqual(operations, ["stop", "install", "start", "verify", "open"]);
  assert.equal(readControlUpdateJob(context, plan.id)?.status, "done");
});

test("the saved automatic path delegates only running Control to the same worker", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-scheduled-control-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = { repo: join(realpathSync(root), "agentkit"), state: join(root, "state") };
  const scheduledContext = { ...context, repo: context.repo + sep };
  mkdirSync(join(context.repo, ".codex-plugin"), { recursive: true });
  mkdirSync(join(context.repo, "hooks", "runtime"), { recursive: true });
  mkdirSync(context.state, { recursive: true });
  writeFileSync(join(context.repo, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "0.26.0" }));
  writeFileSync(join(context.repo, "hooks", "runtime", "control-update.mjs"), "// Fixture.\n");
  writeFileSync(join(context.state, "control-release-cache.json"), JSON.stringify({
    releases: [{ version: "0.27.0", markdown: "Release notes" }],
  }));
  let running = false;
  let checks = 0;
  let launchId = "";
  const operations: NonNullable<Parameters<typeof queueScheduledControlUpdate>[1]> = {
    running: async () => running,
    check: async () => {
      checks++;
      return { installed: "0.26.0", latest: "0.27.0", policy: "automatic", checkedAt: Date.now(),
        error: null, releases: [{ version: "0.27.0", markdown: "Release notes" }] };
    },
    launch: (_context, job) => { launchId = job.id; },
  };
  assert.equal(await queueScheduledControlUpdate(scheduledContext, operations), false);
  assert.equal(checks, 0);
  running = true;
  assert.equal(await queueScheduledControlUpdate(scheduledContext, operations), true);
  assert.equal(await queueScheduledControlUpdate(scheduledContext, operations), true);
  assert.equal(checks, 1);
  assert.equal(readControlUpdateJob(context, launchId)?.background, true);
});

test("the worker reports unfinished setup when the reviewed version is already on disk", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-control-incomplete-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = { repo: join(root, "agentkit"), state: join(root, "state") };
  const manifest = join(context.repo, ".codex-plugin", "plugin.json");
  mkdirSync(join(context.repo, ".codex-plugin"), { recursive: true });
  mkdirSync(context.state, { recursive: true });
  writeFileSync(manifest, JSON.stringify({ name: "agentkit", version: "0.27.0" }));
  writeFileSync(join(context.state, "control-release-cache.json"), JSON.stringify({
    releases: [{ version: "0.27.1", markdown: "Release notes" }],
  }));
  const plan = createControlUpdatePlan(context, "0.27.1");
  acceptControlUpdatePlan(context, plan.id);
  const unused = () => { assert.fail("No service was installed"); };
  await runControlUpdateJob(context, plan.id, {
    status: async () => false, stop: unused, start: unused, healthy: unused, reopen: unused,
  }, async (_repo, options) => {
    await options?.reviewed?.beforeApply();
    writeFileSync(manifest, JSON.stringify({ name: "agentkit", version: "0.27.1" }));
    return 1;
  });
  const job = readControlUpdateJob(context, plan.id);
  assert.equal(job?.status, "failed");
  assert.equal(job?.message, "Agentkit 0.27.1 is installed, but integration setup did not finish. Retry the update.");
  assert.equal(createControlUpdatePlan(context, "0.27.1").version, "0.27.1");
});

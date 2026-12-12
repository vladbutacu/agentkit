import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { acceptVaultPlan, createInstallerPlan, createVaultPlan, parseControlChoice, parseVaultChoice, readVaultJob, replaceJobFile, runVaultJob, vaultJobContext } from "../../hooks/runtime/control-jobs.mts";
import { ManagedTargetConflict, ReportableError } from "../../src/installer/files.mts";
import { installPaths } from "../../hooks/runtime/tool-paths.mts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit jobs "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  mkdirSync(state);
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "links" } }));
  return { state, revision: () => "test" };
}

test("a Vault plan is accepted once and job results persist", async (t) => {
  const context = fixture(t);
  const choice = { tool: "codex", enabled: true } as const;
  const plan = createVaultPlan(context, choice);
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  assert.throws(() => acceptVaultPlan(context, plan.id, plan.revision), /already accepted/);
  assert.equal(readVaultJob(context, job.id)?.status, "queued");
  await runVaultJob(context, job.id, async (input) => {
    assert.deepEqual(input, choice);
    return { verified: true, changed: true };
  });
  assert.equal(readVaultJob(context, job.id)?.status, "succeeded");
});

test("Vault jobs reject stale plans and unrecognized request fields", async (t) => {
  const context = fixture(t);
  let revision = "before";
  context.revision = () => revision;
  const plan = createVaultPlan(context, { tool: "codex", enabled: false });
  assert.equal(parseVaultChoice({ tool: "codex", enabled: false, path: "/tmp/vault" }), undefined);
  assert.equal(parseVaultChoice({ tool: "kiro", enabled: false }), undefined);
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  revision = "after";
  await runVaultJob(context, job.id, async () => assert.fail("stale job ran"));
  assert.equal(readVaultJob(context, job.id)?.status, "failed");
});

test("installer plans are scoped to one enrolled tool and a fixed action allowlist", (t) => {
  const context = fixture(t);
  assert.deepEqual(parseControlChoice({ tool: "codex", action: "delivery", value: "links" }),
    { tool: "codex", action: "delivery", value: "links" });
  assert.equal(parseControlChoice({ tool: "codex", action: "remove", path: "/tmp" }), undefined);
  assert.equal(parseControlChoice({ tool: "codex", action: "delivery", value: "shell" }), undefined);
  assert.equal(createInstallerPlan(context, { tool: "codex", action: "repair" }).choice.action, "repair");
  assert.throws(() => createInstallerPlan(context, { tool: "claude", action: "remove" }), /no verified Agentkit enrollment/);
  assert.throws(() => createInstallerPlan(context, { tool: "codex", action: "install" }), /already enrolled/);
  writeFileSync(join(context.state, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "links", kilo: "links", "kiro-cli": "links" } }));
  assert.throws(() => createInstallerPlan(context, { tool: "kilo", action: "delivery", value: "native" }), /Native Agentkit delivery is not supported/);
  const kiro = createInstallerPlan(context, { tool: "kiro-cli", action: "repair" });
  assert.deepEqual(kiro.warnings, ["Kiro CLI and Kiro IDE discover Agentkit skills from the same directory. This change can affect both."]);
  assert.equal(kiro.sharedScope, "kiro");
  writeFileSync(join(context.state, "delivery.json"), JSON.stringify({ complete: true, resolved: { "kiro-cli": "links", "kiro-ide": "links" } }));
  assert.throws(() => createInstallerPlan(context, { tool: "kiro-cli", action: "repair" }), /share Agentkit's skill root/);
});

test("a Vault plan requires a dream choice before disabling the active runner", (t) => {
  const context = fixture(t);
  writeFileSync(join(context.state, "dream.json"), JSON.stringify({ runner: "codex" }));
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: false }), /nightly dream/);
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: false, dream: "claude" }), /Vault enabled/);
  assert.equal(createVaultPlan(context, { tool: "codex", enabled: false, dream: "none" }).choice.dream, "none");
});

test("an interrupted job is reported for review and cannot silently run again", async (t) => {
  const context = fixture(t);
  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  const queued = acceptVaultPlan(context, plan.id, plan.revision);
  writeFileSync(join(context.state, "control", `${queued.id}.job.json`), JSON.stringify({ status: "running" }));
  assert.deepEqual(readVaultJob(context, queued.id), { id: queued.id, status: "failed", outcome: "interrupted" });
  await runVaultJob(context, queued.id, () => assert.fail("interrupted job ran again"));
});

test("job planning checks active scheduler evidence when saved dream choices disagree", (t) => {
  const context = fixture(t);
  writeFileSync(join(context.state, "dream.json"), JSON.stringify({ runner: "none" }));
  writeFileSync(join(context.state, "dream-schedule.json"), JSON.stringify({ config: { runner: "codex" } }));
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: false }), /nightly dream/);
});

test("the last Vault integration cannot be disabled while a custom dream still runs", (t) => {
  const context = fixture(t);
  writeFileSync(join(context.state, "vault-profiles.json"), JSON.stringify({ tools: { codex: true } }));
  writeFileSync(join(context.state, "dream-schedule.json"), JSON.stringify({ config: { runner: "command" } }));
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: false }), /nightly dream/);
  assert.equal(createVaultPlan(context, { tool: "codex", enabled: false, dream: "none" }).choice.dream, "none");
});

test("a Vault plan is stale when an existing managed projection file changes", (t) => {
  const { state } = fixture(t);
  const repo = join(state, "agentkit");
  const codex = join(state, "codex");
  const vault = join(codex, "skills", "vault");
  mkdirSync(join(vault, "references"), { recursive: true });
  const file = join(vault, "references", "recall.md");
  writeFileSync(file, "before");
  const paths = installPaths(repo);
  const context = vaultJobContext(repo, state, { ...paths, tools: { ...paths.tools, codex } });
  const plan = createVaultPlan(context, { tool: "codex", enabled: false });
  writeFileSync(file, "edited");
  assert.throws(() => acceptVaultPlan(context, plan.id, plan.revision), /expired or the installation changed/);
});

test("Control rejects a second Vault owner while allowing the old owner to be turned off", (t) => {
  const context = fixture(t);
  writeFileSync(join(context.state, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "links", freehand: "links" } }));
  writeFileSync(join(context.state, "vault-profiles.json"), JSON.stringify({ tools: { codex: true, freehand: false } }));
  assert.throws(() => createVaultPlan(context, { tool: "freehand", enabled: true }), /Vault is already enabled in codex/);
  assert.equal(createVaultPlan(context, { tool: "codex", enabled: false }).choice.enabled, false);
});

test("setup reports a conflicting skill without exposing unexpected exception details", async (t) => {
  const context = fixture(t);
  for (const [failure, expected] of [
    [new ManagedTargetConflict("existing skill"), "Refusing to replace existing content: existing skill"],
    [new ReportableError("The selected Vault dream runner is unavailable."), "The selected Vault dream runner is unavailable."],
    [new Error("unexpected details"), undefined],
  ] as const) {
    const plan = createInstallerPlan(context, { tool: "codex", action: "repair" });
    const job = acceptVaultPlan(context, plan.id, plan.revision);
    await runVaultJob(context, job.id, () => { throw failure; });
    const result = readVaultJob(context, job.id);
    assert.equal(result?.status, "failed");
    assert.equal(result?.message, expected);
  }
});

test("saving a job result retries while a reader holds the file open, as Windows reports it", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit job file "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "job.json");
  const pending = join(root, "job.json.tmp");
  writeFileSync(path, "old");
  writeFileSync(pending, "new");
  let calls = 0;
  const heldOnce = (from: string, to: string) => {
    if (++calls < 3) throw Object.assign(new Error("held open"), { code: calls === 1 ? "EPERM" : "EBUSY" });
    renameSync(from, to);
  };
  replaceJobFile(pending, path, heldOnce);
  assert.equal(calls, 3);
  assert.equal(readFileSync(path, "utf8"), "new");

  writeFileSync(pending, "newer");
  const alwaysHeld = () => { throw Object.assign(new Error("held open"), { code: "EPERM" }); };
  assert.throws(() => replaceJobFile(pending, path, alwaysHeld, 30), /held open/);
  assert.equal(existsSync(pending), false, "the pending file is removed when the save gives up");
  writeFileSync(pending, "other");
  const broken = () => { throw Object.assign(new Error("gone"), { code: "ENOENT" }); };
  assert.throws(() => replaceJobFile(pending, path, broken), /gone/);
  assert.equal(readFileSync(path, "utf8"), "new");
});

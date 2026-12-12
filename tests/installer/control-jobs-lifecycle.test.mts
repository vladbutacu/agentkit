import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test, type TestContext } from "node:test";
import {
  acceptVaultPlan, createInstallerPlan, createVaultPlan, failQueuedVaultJob, parseControlChoice, parseInstallerChoice,
  parseVaultChoice, readVaultJob, runVaultJob, vaultJobContext, VaultJobError,
} from "../../hooks/runtime/control-jobs.mts";
import { installPaths } from "../../hooks/runtime/tool-paths.mts";
import { ReportableError } from "../../src/installer/files.mts";

function fixture(t: TestContext, resolved: Record<string, string> = { codex: "links", claude: "links" }) {
  const root = mkdtempSync(join(tmpdir(), "agentkit jobs lifecycle "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  mkdirSync(state);
  const write = (name: string, value: unknown) => writeFileSync(join(state, name), typeof value === "string" ? value : JSON.stringify(value));
  write("delivery.json", { complete: true, resolved });
  const context = { state, revision: (_choice: unknown) => "r1", removalSafe: undefined as undefined | ((tool: never) => void) };
  return { root, state, write, context: context as unknown as Parameters<typeof createVaultPlan>[0] & { revision: (choice: unknown) => string } };
}

const control = (state: string, name: string) => join(state, "control", name);

test("choices accept only the documented fields and values", () => {
  assert.deepEqual(parseVaultChoice({ tool: "codex", enabled: true, dream: "none" }), { tool: "codex", enabled: true, dream: "none" });
  assert.deepEqual(parseVaultChoice({ tool: "claude", enabled: false, dream: "claude" }), { tool: "claude", enabled: false, dream: "claude" });
  assert.deepEqual(parseVaultChoice({ tool: "claude", enabled: false }), { tool: "claude", enabled: false });
  for (const bad of [null, "text", [], { tool: "codex", enabled: "yes" }, { tool: "codex", enabled: true, dream: "pi" },
    { tool: "nope", enabled: true }, { tool: "codex", enabled: true, extra: 1 }]) {
    assert.equal(parseVaultChoice(bad), undefined);
  }
  assert.deepEqual(parseInstallerChoice({ tool: "cursor", action: "delivery", value: "native" }), { tool: "cursor", action: "delivery", value: "native" });
  assert.deepEqual(parseInstallerChoice({ tool: "cursor", action: "install" }), { tool: "cursor", action: "install" });
  for (const bad of [null, [], { tool: "cursor", action: "wipe" }, { tool: "nope", action: "install" }, { tool: "cursor", action: "delivery" },
    { tool: "cursor", action: "delivery", value: "copy" }, { tool: "cursor", action: "repair", value: "links" },
    { tool: "cursor", action: "repair", extra: 1 }]) {
    assert.equal(parseInstallerChoice(bad), undefined);
  }
  assert.equal(parseControlChoice({ tool: "codex", enabled: true })?.tool, "codex");
  assert.equal(parseControlChoice({}), undefined);
});

test("operation IDs, the state folder and stored records are validated", (t) => {
  const { context, state, write } = fixture(t);
  assert.equal(readVaultJob(context, "0123abcd-4567-89ab-cdef-0123456789ab"), undefined);
  assert.throws(() => readVaultJob(context, "../escape"), (error: unknown) => error instanceof VaultJobError && !error.dreamRequired);
  assert.throws(() => acceptVaultPlan(context, "nope", "r1"), /Invalid operation ID/);
  // Before any plan exists there is no Control folder to read.
  assert.throws(() => acceptVaultPlan(context, "0123abcd-4567-89ab-cdef-0123456789ab", "r1"), /expired or the installation changed/);

  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  const planFile = control(state, `${plan.id}.plan.json`);
  // Plans that are damaged, oversized or of the wrong shape can never be accepted.
  for (const text of ["[]", "{}", JSON.stringify({ choice: { tool: "codex", enabled: true }, revision: 1, expiresAt: 5 }),
    JSON.stringify({ choice: { tool: "codex", enabled: true }, revision: "r1", expiresAt: "soon" }),
    JSON.stringify({ choice: { tool: "bogus" }, revision: "r1", expiresAt: 5 }), JSON.stringify("x".repeat(70_000))]) {
    writeFileSync(planFile, text);
    assert.throws(() => acceptVaultPlan(context, plan.id, "r1"), /expired or the installation changed/);
  }
  rmSync(planFile);
  assert.throws(() => acceptVaultPlan(context, plan.id, "r1"), /expired or the installation changed/);
  write("unused.json", "{}");
});

test("the Control state folder must be a private folder", { skip: process.platform === "win32" }, (t) => {
  const { context, state } = fixture(t);
  mkdirSync(join(state, "control"), { mode: 0o755 });
  chmodSync(join(state, "control"), 0o755);
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: true }), /not private/);
  rmSync(join(state, "control"), { recursive: true });
  writeFileSync(join(state, "control"), "a file");
  assert.throws(() => readVaultJob(context, "0123abcd-4567-89ab-cdef-0123456789ab"), /not private/);
});

test("plans are refused for Kiro and for tools without a complete enrollment", (t) => {
  const { context, write } = fixture(t, { codex: "links", "kiro-cli": "links" });
  assert.throws(() => createVaultPlan(context, { tool: "kiro-cli", enabled: true }), /share Agentkit's skill root/);
  assert.throws(() => createVaultPlan(context, { tool: "kiro-ide", enabled: true }), /share Agentkit's skill root/);
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: true }), /no verified Agentkit enrollment/);
  write("delivery.json", { complete: false, resolved: { codex: "links" } });
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: true }), /no verified Agentkit enrollment/);
  write("delivery.json", { complete: true });
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: true }), /no verified Agentkit enrollment/);
  write("delivery.json", { complete: true, resolved: { codex: "plugin" } });
  assert.equal(createVaultPlan(context, { tool: "codex", enabled: true }).choice.tool, "codex");
  assert.throws(() => createInstallerPlan(context, { tool: "claude", action: "repair" }), /no verified Agentkit enrollment/);
  write("delivery.json", { complete: true, resolved: { "kiro-ide": "links", "kiro-cli": "links" } });
  assert.throws(() => createInstallerPlan(context, { tool: "kiro-ide", action: "repair" }), /share Agentkit's skill root/);
  write("delivery.json", "[]");
  assert.throws(() => createInstallerPlan(context, { tool: "codex", action: "repair" }), /no verified Agentkit enrollment/);
  assert.equal(createInstallerPlan(context, { tool: "codex", action: "install" }).choice.action, "install");
});

test("disabling Vault asks what happens to the dream only when this tool is the one that runs it", (t) => {
  const { context, write } = fixture(t, { codex: "links", claude: "links", freehand: "links" });
  write("plugins.json", { selected: ["obsidian", 7] });
  write("dream.json", { runner: "claude" });
  // With the legacy Obsidian selection every tool counts as a Vault owner, so turning one off needs no dream choice
  // unless it is the runner.
  assert.equal(createVaultPlan(context, { tool: "codex", enabled: false }).choice.enabled, false);
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: false }), (error: unknown) => error instanceof VaultJobError && error.dreamRequired);
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: false, dream: "claude" }), /nightly dream/);
  assert.equal(createVaultPlan(context, { tool: "claude", enabled: false, dream: "codex" }).choice.dream, "codex");
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: false, dream: "pi" as never }), /runner with Vault enabled/);
  write("vault-profiles.json", { tools: { codex: false, claude: true, freehand: false } });
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: false, dream: "codex" }), /runner with Vault enabled/);
  write("dream.json", { runner: "none" });
  assert.equal(createVaultPlan(context, { tool: "claude", enabled: false }).choice.enabled, false);
  write("dream.json", {});
  write("dream-schedule.json", { config: "text" });
  assert.equal(createVaultPlan(context, { tool: "claude", enabled: false }).choice.enabled, false);
  write("vault-profiles.json", "[]");
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: true }), /already enabled/);
});

test("a computed profile table decides which tools own Vault", (t) => {
  const { context, write } = fixture(t, { codex: "links", claude: "links" });
  const profiles = (tools: string[], legacy: string[]) => {
    assert.deepEqual(tools.sort(), ["claude", "codex"]);
    assert.deepEqual(legacy, []);
    return { codex: true, claude: undefined };
  };
  Object.assign(context, { profiles });
  assert.throws(() => createVaultPlan(context, { tool: "claude", enabled: true }), /Vault is already enabled in codex/);
  write("vault-profiles.json", { tools: { claude: true } });
  assert.throws(() => createVaultPlan(context, { tool: "codex", enabled: true }), /Vault is already enabled in claude/);
});

test("installer plans scope removal checks to the tools that keep Vault state", (t) => {
  const tools = ["codex", "claude", "cursor", "crew", "kilo", "opencode", "vibe", "freehand", "pi"] as const;
  const { context } = fixture(t, Object.fromEntries([...tools, "kiro-cli", "kiro-ide"].map((tool) => [tool, "links"])));
  const checked: string[] = [];
  Object.assign(context, { removalSafe: (tool: never) => { checked.push(tool); } });
  for (const tool of tools) createInstallerPlan(context, { tool, action: "remove" });
  assert.deepEqual(checked, [...tools]);
  Object.assign(context, { removalSafe: () => { throw new Error("The dream still runs here."); } });
  assert.throws(() => createInstallerPlan(context, { tool: "pi", action: "remove" }), /dream still runs/);
  checked.length = 0;
  Object.assign(context, { removalSafe: (tool: never) => { checked.push(tool); } });
  assert.throws(() => createInstallerPlan(context, { tool: "kiro-cli", action: "remove" }), /share Agentkit's skill root/);
  assert.equal(createInstallerPlan(context, { tool: "codex", action: "repair" }).choice.action, "repair");
  assert.equal(createInstallerPlan(context, { tool: "codex", action: "delivery", value: "native" }).choice.value, "native");
  assert.deepEqual(checked, []);
  Object.assign(context, { removalSafe: undefined });
  assert.equal(createInstallerPlan(context, { tool: "codex", action: "remove" }).choice.action, "remove");
});

test("accepting a plan refuses expired, changed and duplicate requests", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const { context, state } = fixture(t);
  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  assert.throws(() => acceptVaultPlan(context, plan.id, "other"), /expired or the installation changed/);
  const planFile = control(state, `${plan.id}.plan.json`);
  const stored = JSON.parse(readFileSync(planFile, "utf8"));
  writeFileSync(planFile, JSON.stringify({ ...stored, expiresAt: Date.now() - 1 }));
  assert.throws(() => acceptVaultPlan(context, plan.id, plan.revision), /expired or the installation changed/);
  writeFileSync(planFile, JSON.stringify(stored));
  // A folder the user cannot write to reports the real failure rather than "already accepted".
  chmodSync(join(state, "control"), 0o500);
  t.after(() => { try { chmodSync(join(state, "control"), 0o700); } catch { /* the folder is already gone */ } });
  assert.throws(() => acceptVaultPlan(context, plan.id, plan.revision), (error: NodeJS.ErrnoException) => error.code === "EACCES");
  chmodSync(join(state, "control"), 0o700);
  assert.equal(acceptVaultPlan(context, plan.id, plan.revision).status, "queued");
});

test("job status reflects whether the worker is alive and how old a queued job is", (t) => {
  const { context, state } = fixture(t);
  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  const jobFile = control(state, `${plan.id}.job.json`);
  const write = (value: unknown) => writeFileSync(jobFile, JSON.stringify(value));
  write({ status: "bogus" });
  assert.equal(readVaultJob(context, plan.id), undefined);
  write([]);
  assert.equal(readVaultJob(context, plan.id), undefined);
  const interrupted = { id: plan.id, status: "failed", outcome: "interrupted" };
  for (const pid of [undefined, "12", 0, -4, 1.5, 2 ** 60]) {
    write({ status: "running", pid });
    assert.deepEqual(readVaultJob(context, plan.id), interrupted);
  }
  // A process that already exited is not a live worker.
  const finished = spawnSync(process.execPath, ["-e", "0"]);
  assert.ok(finished.pid);
  write({ status: "running", pid: finished.pid });
  assert.deepEqual(readVaultJob(context, plan.id), interrupted);
  write({ status: "running", pid: process.pid });
  assert.deepEqual(readVaultJob(context, plan.id), { id: plan.id, status: "running" });
  if (process.platform !== "win32") {
    // Another user's process cannot be signalled but is alive.
    write({ status: "running", pid: 1 });
    assert.equal(readVaultJob(context, plan.id)?.status, "running");
  }
  write({ status: "queued", updatedAt: Date.now() - 11 * 60_000 });
  assert.deepEqual(readVaultJob(context, plan.id), interrupted);
  write({ status: "queued" });
  assert.deepEqual(readVaultJob(context, plan.id), { id: plan.id, status: "queued" });
  write({ status: "failed", message: "Why", outcome: "stale" });
  assert.deepEqual(readVaultJob(context, plan.id), { id: plan.id, status: "failed", message: "Why", outcome: "stale" });
  write({ status: "failed", message: 5, outcome: "unheard-of" });
  assert.deepEqual(readVaultJob(context, plan.id), { id: plan.id, status: "failed" });
  write({ status: "failed", outcome: "partial" });
  assert.equal(readVaultJob(context, plan.id)?.outcome, "partial");
});

test("a queued job that could not be started is marked interrupted and other jobs are left alone", (t) => {
  const { context } = fixture(t);
  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  failQueuedVaultJob(context, plan.id);
  assert.equal(readVaultJob(context, plan.id), undefined);
  acceptVaultPlan(context, plan.id, plan.revision);
  failQueuedVaultJob(context, plan.id);
  assert.deepEqual(readVaultJob(context, plan.id), { id: plan.id, status: "failed", outcome: "interrupted" });
  failQueuedVaultJob(context, plan.id);
  assert.equal(readVaultJob(context, plan.id)?.status, "failed");
});

test("a job reports success, partial results and only the messages that are safe to show", async (t) => {
  const { context } = fixture(t);
  const run = async (result: () => unknown) => {
    const plan = createVaultPlan(context, { tool: "codex", enabled: true });
    const job = acceptVaultPlan(context, plan.id, plan.revision);
    const outcome = await runVaultJob(context, job.id, result as never);
    assert.deepEqual(readVaultJob(context, job.id), outcome);
    return outcome;
  };
  assert.equal((await run(() => ({ verified: true, changed: true })))?.status, "succeeded");
  const partial = await run(() => ({ verified: false, changed: true }));
  assert.equal(partial?.status, "failed");
  assert.equal(partial?.outcome, "partial");
  assert.equal("message" in partial!, false);
  const reportable = await run(() => { throw new ReportableError("Refusing to replace existing content: /x"); });
  assert.equal((reportable as { message?: string })?.message, "Refusing to replace existing content: /x");
  const hidden = await run(() => { throw new Error("secret path /home/example"); });
  assert.equal("message" in hidden!, false);
  // A job that is not queued is returned as it is and never runs again.
  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  assert.equal(await runVaultJob(context, plan.id, () => assert.fail("ran")), undefined);
});

test("a failure to save the final result does not turn an applied change into a failure", async (t) => {
  const { context, state } = fixture(t);
  const plan = createVaultPlan(context, { tool: "codex", enabled: true });
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  await assert.rejects(runVaultJob(context, job.id, () => {
    // Block the final save by occupying the job file's temporary-file directory with a read-only folder.
    rmSync(control(state, `${job.id}.job.json`));
    mkdirSync(control(state, `${job.id}.job.json`));
    return { verified: true, changed: true };
  }));
});

test("revisions follow the files each tool keeps and Control contexts read real profiles", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit jobs context "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "agentkit");
  const state = join(root, "state");
  mkdirSync(state, { recursive: true });
  const base = installPaths(repo);
  const homes = Object.fromEntries(Object.keys(base.tools).map((tool) => [tool, join(root, "tools", tool)]));
  const paths = { ...base, state, tools: homes as typeof base.tools };
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "links", pi: "links" } }));
  const context = vaultJobContext(repo, undefined, paths);
  assert.equal(context.state, state);
  assert.equal(vaultJobContext(repo, join(root, "elsewhere"), paths).state, join(root, "elsewhere"));
  const tools = ["codex", "claude", "vibe", "freehand", "pi", "crew", "kilo"] as const;
  const seen = new Set<string>();
  for (const tool of tools) {
    mkdirSync(homes[tool]!, { recursive: true });
    const vault = context.revision({ tool, enabled: true });
    const same = context.revision({ tool, enabled: true });
    assert.equal(vault, same);
    seen.add(vault);
    const installer = context.revision({ tool, action: "repair" });
    assert.equal(installer, context.revision({ tool, action: "repair" }));
    seen.add(installer);
  }
  assert.equal(seen.size, tools.length * 2);
  // An existing Vault skill folder is part of the revision.
  const before = context.revision({ tool: "codex", enabled: true });
  mkdirSync(join(homes.codex!, "skills", "vault"), { recursive: true });
  writeFileSync(join(homes.codex!, "skills", "vault", "SKILL.md"), "x");
  assert.notEqual(context.revision({ tool: "codex", enabled: true }), before);
  assert.notEqual(context.revision({ tool: "codex", action: "repair" }), context.revision({ tool: "claude", action: "repair" }));
  // The profile reader keeps unknown keys out and answers from saved profiles and the legacy selection.
  writeFileSync(join(state, "vault-profiles.json"), JSON.stringify({ version: 1, tools: { codex: true } }));
  assert.equal(context.profiles?.(["codex", "nope"], [])?.codex, true);
  assert.equal(context.profiles?.(["pi"], ["obsidian"])?.pi, true);
  // Removal is refused while the dream would stop running.
  writeFileSync(join(state, "dream-schedule.json"), JSON.stringify({ config: { runner: "codex" } }));
  assert.throws(() => context.removalSafe?.("codex"), /active Vault dream/);
  rmSync(join(state, "dream-schedule.json"));
  context.removalSafe?.("codex");
  mock.restoreAll();
});

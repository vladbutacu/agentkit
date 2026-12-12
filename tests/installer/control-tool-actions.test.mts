import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { acceptVaultPlan, createInstallerPlan, vaultJobContext } from "../../hooks/runtime/control-jobs.mts";
import { installPaths } from "../../hooks/runtime/tool-paths.mts";
import { assertSuccess, installerFixture, put, putJson, skill, snapshot } from "./installer-fixture.mts";

function installerContext(kit: ReturnType<typeof installerFixture>) {
  const paths = installPaths(kit.repo);
  return vaultJobContext(kit.repo, kit.state, {
    ...paths, home: kit.home, state: kit.state,
    tools: { ...paths.tools, codex: kit.codex, claude: kit.claude,
      vibe: kit.env.VIBE_HOME!, freehand: kit.env.FREEHAND_HOME! },
  });
}

test("the first visual enrollment installs core and saves defaults for later updates", (t) => {
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  put(join(kit.codex, "AGENTS.md"), "# Personal Codex instructions\n");
  put(join(kit.claude, "CLAUDE.md"), "# Personal Claude instructions\n");
  put(join(kit.claude, "settings.json"), '{"hooks":{}}\n');
  const claudeBefore = snapshot(kit.claude);
  const context = installerContext(kit);
  const choice = { tool: "codex", action: "install" } as const;
  const plan = createInstallerPlan(context, choice);
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  const result = kit.invoke("--run-control-job", job.id);
  assertSuccess(result);
  assert.match(result.stdout, /"status":"succeeded"/);
  assert.equal(existsSync(join(kit.codex, "skills", "example")), true);
  assert.equal(existsSync(join(kit.codex, "skills", "vault")), false);
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "plugins.json"), "utf8")), { selected: [], offered: [] });
  assert.equal(readFileSync(join(kit.codex, "AGENTS.md"), "utf8"), "# Personal Codex instructions\n");
  assert.deepEqual(snapshot(kit.claude), claudeBefore);
});

test("visual setup leaves the shared Desloppify CLI alone when it is off PATH", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const vendor = join(kit.root, "desloppify");
  const repository = "https://agentkit.invalid/vendor/desloppify.git";
  kit.init(vendor);
  put(join(vendor, "LICENSE"), "Synthetic fixture\n");
  const ref = kit.commit(vendor, "Synthetic Desloppify");
  kit.mirror(vendor, repository);
  putJson(kit.manifest, { desloppify: { repository, ref, cli: true } });
  skill(join(kit.repo, "features", "obsidian", "vault"), "vault");
  putJson(join(kit.state, "plugins.json"), { selected: ["desloppify", "obsidian"], offered: ["desloppify", "obsidian"] });
  putJson(join(kit.state, "vault-profiles.json"), { version: 1, tools: { codex: true } });
  putJson(join(kit.state, "delivery.json"), { resolved: { codex: "links" }, complete: true });
  putJson(join(kit.state, "dream.json"), { runner: "none" });

  const localCli = join(kit.home, ".local", "bin", "desloppify");
  const script = "#!/bin/sh\nexit 0\n";
  put(localCli, script);
  chmodSync(localCli, 0o755);
  kit.env.PATH = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter);
  const context = installerContext(kit);
  for (const [tool, home] of [["vibe", kit.env.VIBE_HOME!], ["freehand", kit.env.FREEHAND_HOME!]] as const) {
    const plan = createInstallerPlan(context, { tool, action: "install" });
    const job = acceptVaultPlan(context, plan.id, plan.revision);
    const result = kit.invoke("--run-control-job", job.id);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /"status":"succeeded"/);
    assert.equal(existsSync(join(home, "skills", "example")), true);
    assert.equal(existsSync(join(home, "skills", "vault")), false);
  }
  assert.equal(readFileSync(localCli, "utf8"), script);
  assert.equal(existsSync(join(kit.data, "plugins", "desloppify")), false);
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "delivery.json"), "utf8")).resolved,
    { codex: "links", freehand: "links", vibe: "links" });
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "vault-profiles.json"), "utf8")).tools,
    { codex: true, freehand: false, vibe: false });
});

test("a conflicting Vibe skill preserves other tools' delivery and allows a retry after removal", (t) => {
  const kit = installerFixture(t);
  const delivery = join(kit.state, "delivery.json");
  const saved = { resolved: { codex: "links" }, complete: true };
  putJson(delivery, saved);
  const personal = join(kit.home, "development", "example");
  const skills = join(kit.env.VIBE_HOME!, "skills");
  put(join(personal, "SKILL.md"), "Personal skill\n");
  put(join(skills, "keep"), "Personal settings\n");
  const target = join(skills, "example");
  symlinkSync(personal, target, "junction");
  const context = installerContext(kit);
  const plan = createInstallerPlan(context, { tool: "vibe", action: "install" });
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  const result = kit.invoke("--run-control-job", job.id);
  assert.equal(result.status, 1, result.stderr + result.stdout);
  assert.match(result.stdout, /"status":"failed","outcome":"partial"/);
  assert.equal(realpathSync(target), realpathSync(personal));
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "Personal skill\n");
  assert.deepEqual(JSON.parse(readFileSync(delivery, "utf8")), saved);
  rmSync(target, { recursive: true, force: true });
  const retry = createInstallerPlan(context, { tool: "vibe", action: "install" });
  const accepted = acceptVaultPlan(context, retry.id, retry.revision);
  const recovered = kit.invoke("--run-control-job", accepted.id);
  assertSuccess(recovered);
  assert.match(recovered.stdout, /"status":"succeeded"/);
  assert.equal(readFileSync(join(personal, "SKILL.md"), "utf8"), "Personal skill\n");
  assert.equal(realpathSync(target), realpathSync(join(kit.repo, "skills", "example")));
  const receipt = JSON.parse(readFileSync(delivery, "utf8"));
  assert.equal(receipt.complete, true);
  assert.deepEqual(receipt.resolved, { codex: "links", vibe: "links" });
});

test("visual repair preserves a damaged plugin receipt and leaves the tool alone", (t) => {
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none", "--delivery", "links", "--instructions", "keep", "--no-auto-update"));
  const pluginReceipt = join(kit.state, "plugins.json");
  const context = installerContext(kit);
  for (const damaged of ["{damaged", '{"selected":"obsidian"}']) {
    put(pluginReceipt, damaged);
    const before = snapshot(kit.codex);
    const plan = createInstallerPlan(context, { tool: "codex", action: "repair" });
    const job = acceptVaultPlan(context, plan.id, plan.revision);
    const result = kit.invoke("--run-control-job", job.id);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(readFileSync(pluginReceipt, "utf8"), damaged);
    assert.deepEqual(snapshot(kit.codex), before);
  }
});

test("dashboard core install, repair and removal stay scoped to the chosen tool", { timeout: 15_000 }, async (t) => {
  let server: ReturnType<typeof spawn> | undefined;
  let stopped: Promise<unknown> | undefined;
  t.after(async () => {
    if (!server || !stopped) return;
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await stopped;
  });
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  put(join(kit.claude, "CLAUDE.md"), "My own Claude notes.\n");
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none", "--delivery", "links", "--instructions", "keep", "--no-auto-update"));
  const before = snapshot(kit.codex);
  const freehand = join(kit.home, "Custom Freehand profile");
  kit.env.FREEHAND_HOME = freehand;
  put(join(freehand, "AGENTS.md"), "My own Freehand notes.\n");

  const dashboard = spawn(process.execPath, ["--input-type=module", "-e", `
    import { startDashboard } from ${JSON.stringify(new URL("../../hooks/telemetry/dashboard.mts", import.meta.url).href)};
    console.log((await startDashboard()).url);
  `], { env: kit.env, stdio: ["ignore", "pipe", "pipe"] });
  server = dashboard;
  stopped = once(dashboard, "close");
  const reader = createInterface({ input: dashboard.stdout });
  const url = new URL(String((await once(reader, "line"))[0]));
  const authorization = `Bearer ${url.hash.slice(1)}`;
  const post = (path: string, value: unknown) => fetch(new URL(path, url), {
    method: "POST", headers: { authorization, origin: url.origin, "content-type": "application/json" }, body: JSON.stringify(value),
  });
  async function apply(action: "install" | "repair" | "remove", tool = "claude", expected = "succeeded") {
    const plan = await post("/api/plan", { tool, action });
    assert.equal(plan.status, 200, await plan.clone().text());
    const { id, revision } = await plan.json() as { id: string; revision: string };
    const accepted = await post("/api/apply", { id, revision });
    assert.equal(accepted.status, 202, await accepted.clone().text());
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const response = await fetch(new URL(`/api/jobs/${id}`, url), { headers: { authorization } });
      assert.equal(response.status, 200);
      const job = await response.json() as { status: string };
      if (job.status === "succeeded" || job.status === "failed") {
        assert.equal(job.status, expected, JSON.stringify(job));
        return;
      }
      await delay(50);
    }
    assert.fail("The accepted operation did not complete");
  }

  const managed = join(kit.claude, "skills", "example");
  await apply("install");
  assert.equal(existsSync(managed), true);
  rmSync(managed, { recursive: true, force: true });
  await apply("repair");
  assert.equal(existsSync(managed), true);
  await apply("remove");
  assert.equal(existsSync(managed), false);
  assert.equal(readFileSync(join(kit.claude, "CLAUDE.md"), "utf8"), "My own Claude notes.\n");
  assert.deepEqual(snapshot(kit.codex), before);

  await apply("install", "freehand");
  const freehandSkill = join(freehand, "skills", "example");
  assert.equal(existsSync(freehandSkill), true);
  assertSuccess(kit.invoke("--tools", "freehand", "--plugins", "none", "--delivery", "links", "--instructions", "append", "--no-auto-update"));
  assert.match(readFileSync(join(freehand, "AGENTS.md"), "utf8"), /Shared instructions/);
  await apply("remove", "freehand");
  assert.equal(existsSync(freehandSkill), false);
  assert.equal(readFileSync(join(freehand, "AGENTS.md"), "utf8"), "My own Freehand notes.\n");
  assert.deepEqual(snapshot(kit.codex), before);

  const deliveryPath = join(kit.state, "delivery.json");
  const delivery = JSON.parse(readFileSync(deliveryPath, "utf8"));
  putJson(deliveryPath, {
    ...delivery, resolved: { ...delivery.resolved, cursor: "plugin" },
    preferences: { ...delivery.preferences, cursor: "native" },
  });
  const priorReceipt = readFileSync(deliveryPath, "utf8");
  assert.equal(existsSync(join(kit.home, ".cursor", "plugins", "local", "agentkit")), false);
  await apply("repair", "cursor", "failed");
  assert.equal(readFileSync(deliveryPath, "utf8"), priorReceipt);
  assert.deepEqual(snapshot(kit.codex), before);
});

test("a Control job waits for a change that is still releasing the writer lock", async (t) => {
  // Back-to-back changes: the first job saves its result just before it releases the lock, so the next job's
  // worker can start while the lock is still held. It must wait, not fail as interrupted.
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  const { acquireWriterLock } = await import("../../src/installer/updates/writer-lock.mts");
  const lock = acquireWriterLock(kit.state);
  assert.ok(lock);
  const context = installerContext(kit);
  const plan = createInstallerPlan(context, { tool: "codex", action: "install" });
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  const worker = spawn(process.execPath, [join(kit.repo, "hooks", "runtime", "install.mjs"), "--run-control-job", job.id],
    { env: kit.env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  worker.stdout.on("data", (chunk) => { output += chunk; });
  worker.stderr.on("data", (chunk) => { output += chunk; });
  const exited = once(worker, "exit") as Promise<[number]>;
  // While it waits, the worker briefly creates its own lock candidate in the state folder on every attempt.
  const waiting = () => readdirSync(kit.state).some((name) => name.startsWith(".update-lock-"));
  const waitDeadline = Date.now() + 15_000;
  let seen = false;
  while (!seen && Date.now() < waitDeadline) {
    seen = waiting();
    if (!seen) await delay(1);
  }
  assert.ok(seen, `The worker never started waiting for the lock. ${output}`);
  lock.release();
  const [code] = await exited;
  assert.equal(code, 0, output);
  assert.match(output, /"status":"succeeded"/);
});

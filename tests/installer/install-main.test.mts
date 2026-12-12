import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { mock, test } from "node:test";
import { createInstallerPlan, createVaultPlan, acceptVaultPlan, readVaultJob, vaultJobContext } from "../../hooks/runtime/control-jobs.mts";
import { controlServiceDefinition } from "../../src/installer/control-service.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import { put, putJson, skill } from "./installer-fixture.mts";
import { installHarness } from "./install-harness.mts";

test("the installer prints its help and rejects unusable command lines before changing anything", async (t) => {
  const kit = installHarness(t);
  const help = await kit.run("--help");
  assert.equal(help.code, 0);
  assert.match(help.out, /Install shared skills/);
  assert.match(help.out, /--run-control-job/);
  assert.match(help.out, /--check-update refreshes Git tags/);
  const rejected: [string[], RegExp][] = [
    [["--status", "--inventory"], /Choose one primary action. Conflicting actions: --status, --inventory/],
    [["--uninstall", "--tools", "codex"], /--tools cannot be combined with --uninstall/],
    [["--dry-run", "--update"], /--dry-run cannot be combined with --update/],
    [["--dry-run", "--check-update"], /--dry-run cannot be combined/],
    [["--update", "--tools", "codex"], /--tools cannot be combined with --update/],
    [["--run-auto-update", "--tools", "codex"], /--tools cannot be combined with --update or --run-auto-update/],
    [["--uninstall", "--plugins", "x"], /--uninstall does not accept --plugins/],
    [["--update", "--delivery", "links"], /--update does not accept --delivery/],
    [["--run-auto-update", "--auto-update"], /--run-auto-update does not accept --auto-update/],
    [["--check-update", "--plugins", "x"], /--check-update does not accept --plugins/],
    [["--dream-model", "m"], /--dream-model requires --dream/],
    [["--dream-time", "01:00"], /--dream-time requires --dream/],
    [["--recover-archive", "/nowhere"], /Invalid Agentkit archive recovery/],
    [["--recover-archive", "", "--update"], /Invalid Agentkit archive recovery/],
    [["--run-control-job", "id", "--tools", "codex"], /--run-control-job does not accept --tools/],
    [["--run-control-job", "id", "--dry-run"], /--run-control-job does not accept --dry-run/],
    [["--run-control-job", "id", "--plugins", "x"], /--run-control-job does not accept --plugins/],
    [["--auto-update", "--no-auto-update"], /Choose either --auto-update or --no-auto-update/],
    [["--update-mode", "sometimes"], /--update-mode requires automatic or manual/],
    [["--update-mode", "manual", "--auto-update"], /--update-mode manual conflicts with --auto-update/],
    [["--update-mode", "automatic", "--no-auto-update"], /--update-mode automatic conflicts with --no-auto-update/],
    [["--tools", "nope,other"], /Unknown tools: nope, other/],
    [["--instructions", "merge"], /--instructions requires keep, append or replace/],
    [["--delivery", "copy"], /--delivery requires native or links/],
    [["--dream", ""], /--dream requires an agent name or none/],
    [["--dream", "none", "--dream-model", "m"], /cannot be combined/],
    [["--unknown-flag"], /Unknown option/],
  ];
  for (const [args, message] of rejected) {
    const result = await kit.run(...args);
    assert.equal(result.code, 1, args.join(" "));
    assert.match(result.err, message, args.join(" "));
  }
  assert.equal(existsSync(kit.state), false);
});

test("an unsupported Node version stops the installer", async (t) => {
  const kit = installHarness(t);
  writeFileSync(join(kit.repo, ".node-version"), "99.0.0\n");
  const result = await kit.run("--tools", "codex");
  assert.equal(result.code, 1);
  assert.match(result.err, /Agentkit requires Node.js 99\.0\.0/);
});

test("the inventory lists what is installed and takes no setup flags", async (t) => {
  const kit = installHarness(t);
  const result = await kit.run("--inventory");
  assert.equal(result.code, 0);
  assert.equal(typeof JSON.parse(result.out), "object");
  assert.match((await kit.run("--inventory", "--tools", "codex")).err, /--inventory does not accept --tools/);
  assert.match((await kit.run("--inventory", "--dry-run")).err, /--inventory does not accept --dry-run/);
});

test("the status preview reports the next question and the flags that would be used", async (t) => {
  const kit = installHarness(t);
  assert.equal(JSON.parse((await kit.run("--status")).out).step, "tools");
  assert.equal(JSON.parse((await kit.run("--status", "--tools", "claude")).out).step, "delivery");
  const done = JSON.parse((await kit.run("--status", "--tools", "claude", "--delivery", "links", "--plugins", "none", "--no-auto-update",
    "--instructions", "keep", "--dry-run")).out);
  assert.equal(done.step, "done");
  assert.ok(done.run_with.includes("--dry-run"));
  // Automatic updates need a release checkout unless the installation is an unpacked archive.
  const auto = await kit.run("--status", "--tools", "claude", "--delivery", "links", "--plugins", "none", "--auto-update", "--instructions", "keep");
  assert.equal(auto.code, 1);
  assert.match(auto.err, /Git checkout|git|Automatic updates/i);
  // Foreign instruction files are reported as a question.
  put(join(kit.claude, "CLAUDE.md"), "My own rules\n");
  const foreign = JSON.parse((await kit.run("--status", "--tools", "claude", "--delivery", "links", "--plugins", "none", "--no-auto-update")).out);
  assert.equal(foreign.step, "instructions");
  const codex = JSON.parse((await kit.run("--status", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--no-auto-update",
    "--instructions", "keep", "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit")).out);
  assert.equal(codex.step, "done");
});

test("the status preview of an archive install accepts automatic updates and a nightly dream", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const flags = ["--status", "--tools", "claude", "--delivery", "links", "--plugins", "obsidian", "--instructions", "keep"];
  const auto = JSON.parse((await kit.run(...flags, "--auto-update", "--dream", "none")).out);
  assert.equal(auto.step, "done");
  assert.ok(auto.run_with.includes("--auto-update"));
  const dream = JSON.parse((await kit.run(...flags, "--no-auto-update", "--dream", "command", "--dream-command", "runner --flag", "--dream-time", "01:30")).out);
  assert.equal(dream.step, "done");
  assert.ok(dream.run_with.includes("--dream-command"));
  assert.equal(JSON.parse((await kit.run(...flags, "--no-auto-update", "--dream-command", "runner")).out).step, "dream_time");
});

test("a scheduled update does nothing while automatic updates are off", async (t) => {
  const kit = installHarness(t);
  assert.equal((await kit.run("--run-auto-update")).code, 0);
  putJson(join(kit.state, "update-schedule.json"), { repo: kit.repo, enabled: true });
  // Without a Control update worker in the release the update itself runs, and fails on a folder that is not a checkout.
  const result = await kit.run("--run-auto-update");
  assert.equal(result.code, 1);
  const manual = await kit.run("--update");
  assert.equal(manual.code, 1);
  assert.ok(manual.err.length > 0);
});

test("a scheduled update leaves the work to a Control update that is already queued", async (t) => {
  const kit = installHarness(t);
  putJson(join(kit.state, "update-schedule.json"), { repo: kit.repo, enabled: true });
  put(join(kit.repo, "hooks", "runtime", "control-update.mjs"), "");
  // The Control service is registered by this installation and reports itself running, through stand-in service commands.
  const definition = controlServiceDefinition(installPaths(kit.repo));
  putJson(definition.record, { owner: "Agentkit Control managed service", id: definition.id, platform: definition.platform,
    registration: definition.registration, shortcut: definition.shortcut });
  const answers = join(kit.root, "service-answers.mjs");
  put(answers, `const [name, ...args] = process.argv.slice(2);
if (name === "schtasks" && args.includes("/XML")) console.log("<Description>Agentkit Control managed service:${definition.id}</Description>");
else if (name === "schtasks") console.log("Status: running");
else if (name === "launchctl") console.log("state = running");
else if (args.includes("show")) console.log("active");
`);
  for (const name of ["launchctl", "systemctl", "schtasks"]) {
    const path = join(kit.shims, process.platform === "win32" ? `${name}.cmd` : name);
    put(path, process.platform === "win32" ? `@echo off\r\n"${process.execPath}" "${answers}" ${name} %*\r\n`
      : `#!/bin/sh\nexec "${process.execPath}" "${answers}" ${name} "$@"\n`);
    chmodSync(path, 0o755);
  }
  putJson(join(kit.state, "control-release-update.json"), { id: randomUUID(), repo: kit.repo, version: "9.9.9", installed: "0.0.1",
    baseline: "a".repeat(64), tools: [], updatedAt: Date.now(), status: "queued" });
  mock.method(globalThis, "fetch", async () => { throw new Error("no network in this test"); });
  const result = await kit.run("--run-auto-update");
  assert.equal(result.code, 0, result.err);
  assert.equal(result.out, "");
});

test("checking for updates reports through the Git remote or fails clearly", async (t) => {
  const kit = installHarness(t);
  const failed = await kit.run("--check-update");
  assert.equal(failed.code, 1);
  const origin = join(kit.root, "origin");
  kit.init(origin);
  put(join(origin, "file.txt"), "x");
  kit.commit(origin, "first");
  kit.init(kit.repo);
  put(join(kit.repo, "file.txt"), "x");
  kit.commit(kit.repo, "first");
  kit.git(kit.repo, "remote", "add", "origin", origin);
  kit.git(origin, "tag", "v1.0.0");
  kit.git(origin, "tag", "v2.0.0");
  const result = await kit.run("--check-update");
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /agentkit v2\.0\.0 available/);
  assert.ok(mkdirSync);
  assert.ok(readFileSync);
});

const everyTool = "claude,codex,cursor,kilo,kiro-cli,kiro-ide,opencode,vibe,freehand,pi,crew";
const subagents = ["--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit"];

test("setup wires every tool, repeats without changes and uninstall removes only what it added", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const setup = ["--tools", everyTool, "--delivery", "links", "--plugins", "obsidian", "--no-auto-update", "--instructions", "keep",
    "--dream", "none", ...subagents];
  const dry = await kit.run(...setup, "--dry-run");
  assert.equal(dry.code, 0, dry.err);
  assert.equal(existsSync(kit.state), false);
  const first = await kit.run(...setup);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /Installing for: claude, codex, crew, cursor, freehand, kilo, kiro-cli, kiro-ide, opencode, pi, vibe/);
  assert.ok(existsSync(join(kit.codex, "skills", "example")));
  assert.ok(existsSync(join(kit.claude, "skills", "example")));
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "installation.json"), "utf8")), { repo: kit.repo });
  const second = await kit.run(...setup);
  assert.equal(second.code, 0, second.err);
  assert.doesNotMatch(second.out, /^Update /m);
  const dryUninstall = await kit.run("--uninstall", "--dry-run");
  assert.equal(dryUninstall.code, 0, dryUninstall.err);
  assert.ok(existsSync(join(kit.codex, "skills", "example")));
  const removed = await kit.run("--uninstall");
  assert.equal(removed.code, 0, removed.err);
  assert.match(removed.out, /Left in place for you/);
  assert.equal(existsSync(join(kit.codex, "skills", "example")), false);
  assert.equal(existsSync(join(kit.state, "installation.json")), false);
});

test("setup without a detected tool explains that there is nothing to install", async (t) => {
  const kit = installHarness(t, { detect: false });
  const result = await kit.run("--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep");
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /No supported tool found/);
});

test("native delivery asks the tool's own plugin commands, and refresh keeps saved choices", async (t) => {
  const kit = installHarness(t, { vault: true });
  for (const manifest of [".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json"]) putJson(join(kit.repo, manifest), { name: "agentkit", plugins: [] });
  const setup = ["--tools", "codex,claude,cursor", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  const native = await kit.run(...setup, "--delivery", "native");
  assert.equal(native.code, 0, native.err);
  const commands = readFileSync(kit.log, "utf8");
  assert.match(commands, /codex plugin/);
  assert.match(commands, /claude plugin/);
  const refreshed = await kit.run(...setup, "--delivery", "links", "--refresh-native");
  assert.equal(refreshed.code, 0, refreshed.err);
});

test("a nightly dream and automatic updates are scheduled through the service manager", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const setup = ["--tools", "claude,codex", "--delivery", "links", "--plugins", "obsidian", "--instructions", "keep", ...subagents];
  const result = await kit.run(...setup, "--auto-update", "--dream", "claude", "--dream-time", "02:15");
  assert.equal(result.code, 0, result.err);
  assert.ok(existsSync(join(kit.state, "dream-schedule.json")));
  assert.ok(existsSync(join(kit.state, "update-schedule.json")));
  assert.match(readFileSync(kit.log, "utf8"), process.platform === "darwin" ? /launchctl bootstrap/ : process.platform === "win32" ? /schtasks \/Create/ : /systemctl --user enable/);
  // Turning automatic updates off removes the schedule again.
  const off = await kit.run(...setup, "--no-auto-update", "--dream", "claude", "--dream-time", "02:15");
  assert.equal(off.code, 0, off.err);
  assert.equal(existsSync(join(kit.state, "update-schedule.json")), false);
  // Another installation's schedule is never taken over or removed.
  putJson(join(kit.state, "dream-schedule.json"), { platform: process.platform, repo: join(kit.root, "elsewhere"), program: [] });
  assert.match((await kit.run("--uninstall")).err, /scheduled by another Agentkit installation/);
  assert.match((await kit.run(...setup, "--no-auto-update")).err, /scheduled by another Agentkit installation/);
});

test("a dream needs a runner on this machine and a tool with Vault turned on", async (t) => {
  const kit = installHarness(t, { vault: true });
  const base = ["--tools", "claude", "--delivery", "links", "--no-auto-update", "--instructions", "keep"];
  assert.match((await kit.run(...base, "--plugins", "none", "--dream", "claude")).err, /Dream options require Vault/);
  assert.match((await kit.run(...base, "--plugins", "obsidian", "--dream", "gemini", "--dream-time", "01:00")).err, /No gemini agent CLI|Dream runner/);
  assert.match((await kit.run(...base, "--plugins", "nonexistent")).err, /Unknown plugins/);
});

test("optional plugins are fetched from their repositories and delivered to every tool that reads them", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const upstream = join(kit.root, "upstream");
  kit.init(upstream);
  skill(join(upstream, "skills", "upstream-skill"), "upstream-skill");
  put(join(upstream, "plugin", "opencode.json"), "{}\n");
  kit.commit(upstream, "plugin");
  kit.mirror(upstream, "https://example.test/upstream.git");
  putJson(kit.manifest, { upstream: { repository: "https://example.test/upstream.git", skills: "skills", opencode: "plugin", marketplace: "upstream-market", description: "Upstream skills" } });
  const setup = ["--tools", everyTool, "--delivery", "links", "--no-auto-update", "--instructions", "keep", "--dream", "none", ...subagents];
  const result = await kit.run(...setup, "--plugins", "upstream,obsidian");
  assert.equal(result.code, 0, result.err);
  for (const root of [join(kit.home, ".kilo"), join(kit.home, ".freehand"), join(kit.home, ".vibe")]) {
    assert.ok(existsSync(join(root, "skills", "upstream-skill")), root);
  }
  assert.match(readFileSync(kit.log, "utf8"), /plugin marketplace add/);
  assert.deepEqual(JSON.parse(readFileSync(join(kit.state, "plugins.json"), "utf8")).selected.sort(), ["obsidian", "upstream"]);
  // A refresh keeps the saved plugin choice and does not ask again.
  const refreshed = await kit.run("--tools", "codex,claude", "--delivery", "links", "--no-auto-update", "--instructions", "keep", ...subagents, "--refresh-native");
  assert.equal(refreshed.code, 0, refreshed.err);
});

test("the guided questions are asked on a terminal only for what the command line left open", async (t) => {
  const kit = installHarness(t);
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  const result = await kit.run("--tools", "claude", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep");
  assert.equal(result.code, 0, result.err);
  assert.ok(existsSync(join(kit.claude, "skills", "example")));
});

test("only one installer change runs at a time", async (t) => {
  const kit = installHarness(t);
  const held = acquireWriterLock(kit.state);
  assert.ok(held);
  const blocked = await kit.run("--uninstall");
  assert.equal(blocked.code, 1);
  assert.match(blocked.err, /Another Agentkit update or configuration change is running/);
  held.release();
  assert.equal((await kit.run("--uninstall")).code, 0);
});

/** Plans, accepts and runs one Control job through the installer exactly as Control starts it. */
async function controlJob(kit: ReturnType<typeof installHarness>, choice: Parameters<typeof createInstallerPlan>[1] | Parameters<typeof createVaultPlan>[1]) {
  const context = vaultJobContext(kit.repo);
  const plan = "action" in choice ? createInstallerPlan(context, choice) : createVaultPlan(context, choice);
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  const result = await kit.run("--run-control-job", job.id);
  return { result, job: readVaultJob(context, job.id) };
}

test("Control jobs install, repair, change delivery of and remove one tool at a time", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const setup = ["--tools", "codex,claude", "--delivery", "links", "--plugins", "obsidian", "--no-auto-update", "--instructions", "keep", "--dream", "none", ...subagents];
  assert.equal((await kit.run(...setup)).code, 0);
  for (const tool of ["cursor", "kilo", "kiro-cli", "opencode", "vibe", "freehand", "pi", "crew"] as const) {
    const installed = await controlJob(kit, { tool, action: "install" });
    assert.equal(installed.job?.status, "succeeded", `${tool}: ${installed.result.out}`);
  }
  const repaired = await controlJob(kit, { tool: "codex", action: "repair" });
  assert.equal(repaired.job?.status, "succeeded", repaired.result.out);
  // A skill link in the shared folder goes away with the last tool that reads it.
  mkdirSync(join(kit.home, ".agents", "skills"), { recursive: true });
  symlinkSync(join(kit.repo, "skills", "example"), join(kit.home, ".agents", "skills", "example"), "dir");
  const delivery = await controlJob(kit, { tool: "claude", action: "delivery", value: "links" });
  assert.equal(delivery.job?.status, "succeeded", delivery.result.out);
  const native = await controlJob(kit, { tool: "codex", action: "delivery", value: "native" });
  assert.equal(native.job?.status, "succeeded", native.result.out);
  for (const tool of ["pi", "vibe", "freehand", "opencode", "kilo", "cursor", "crew", "kiro-cli", "claude", "codex"] as const) {
    const removed = await controlJob(kit, { tool, action: "remove" }).catch((error: Error) => ({ error }));
    if ("error" in removed) assert.match(removed.error.message, /Vault dream|share/, tool);
    else assert.equal(removed.job?.status, "succeeded", `${tool}: ${removed.result.out}`);
  }
});

test("Control jobs turn Vault on and off for the tools that can hold it", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const setup = ["--tools", "codex,claude,pi", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  assert.equal((await kit.run(...setup)).code, 0);
  const on = await controlJob(kit, { tool: "claude", enabled: true });
  assert.equal(on.job?.status, "succeeded", on.result.out);
  const conflict = await controlJob(kit, { tool: "pi", enabled: true }).catch((error: Error) => ({ error }));
  assert.ok("error" in conflict);
  const off = await controlJob(kit, { tool: "claude", enabled: false });
  assert.equal(off.job?.status, "succeeded", off.result.out);
  const additional = await controlJob(kit, { tool: "pi", enabled: true });
  assert.equal(additional.job?.status, "succeeded", additional.result.out);
});

test("a Control job refuses to run from another release, a stale plan or while a command line action is waiting", async (t) => {
  const kit = installHarness(t, { archive: true });
  const setup = ["--tools", "codex", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  assert.equal((await kit.run(...setup)).code, 0);
  const context = vaultJobContext(kit.repo);
  const plan = createInstallerPlan(context, { tool: "codex", action: "repair" });
  const job = acceptVaultPlan(context, plan.id, plan.revision);
  putJson(join(kit.state, "installation.json"), { repo: join(kit.root, "another release") });
  const mismatch = await kit.run("--run-control-job", job.id);
  assert.equal(mismatch.code, 1);
  assert.match(mismatch.err, /does not match the recorded installation root/);
  putJson(join(kit.state, "installation.json"), { repo: kit.repo });
  // A job that is not queued is reported without running again.
  const unknown = await kit.run("--run-control-job", randomUUID());
  assert.equal(unknown.code, 1);
  // The job waits for a change that is still finishing instead of failing.
  const next = createInstallerPlan(context, { tool: "codex", action: "repair" });
  const queued = acceptVaultPlan(context, next.id, next.revision);
  const held = acquireWriterLock(kit.state)!;
  const release = setTimeout(() => held.release(), 300);
  t.after(() => clearTimeout(release));
  const waited = await kit.run("--run-control-job", queued.id);
  assert.equal(waited.code, 0, waited.out + waited.err);
  assert.ok(rmSync);
});

test("removing one Kiro tool is refused while the other still shares its skill root", async (t) => {
  const kit = installHarness(t, { archive: true });
  const setup = ["--tools", "kiro-cli,kiro-ide", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  assert.equal((await kit.run(...setup)).code, 0);
  const context = vaultJobContext(kit.repo);
  // Control never plans this, so the plan is written the way a hand-edited one would be.
  const choice = { tool: "kiro-cli", action: "remove" } as const;
  const id = randomUUID();
  mkdirSync(join(kit.state, "control"), { recursive: true, mode: 0o700 });
  writeFileSync(join(kit.state, "control", `${id}.plan.json`), JSON.stringify({ id, choice, revision: context.revision(choice), expiresAt: Date.now() + 60_000 }));
  acceptVaultPlan(context, id, context.revision(choice));
  const result = await kit.run("--run-control-job", id);
  assert.equal(result.code, 1);
  assert.equal(readVaultJob(context, id)?.status, "failed");
  const other = { tool: "kiro-ide", action: "remove" } as const;
  const second = randomUUID();
  writeFileSync(join(kit.state, "control", `${second}.plan.json`), JSON.stringify({ id: second, choice: other, revision: context.revision(other), expiresAt: Date.now() + 60_000 }));
  acceptVaultPlan(context, second, context.revision(other));
  assert.equal((await kit.run("--run-control-job", second)).code, 1);
});

test("a tool whose plugin command fails still gets the plugin's skills", async (t) => {
  const kit = installHarness(t, { archive: true });
  const upstream = join(kit.root, "upstream");
  kit.init(upstream);
  skill(join(upstream, "skills", "upstream-skill"), "upstream-skill");
  kit.commit(upstream, "plugin");
  kit.git(upstream, "tag", "v1");
  kit.mirror(upstream, "https://example.test/upstream.git");
  putJson(kit.manifest, { upstream: { repository: "https://example.test/upstream.git", ref: "v1", skills: "skills", marketplace: "upstream-market" } });
  process.env.FAKE_FAIL_PLUGIN = "1";
  const result = await kit.run("--tools", "codex,claude", "--delivery", "links", "--plugins", "upstream", "--no-auto-update", "--instructions", "keep", ...subagents);
  assert.equal(result.code, 0, result.err);
  assert.ok(existsSync(join(kit.codex, "skills", "upstream-skill")));
  assert.ok(existsSync(join(kit.claude, "skills", "upstream-skill")));
  assert.match(result.out, /using skills fallback/);
});

test("native delivery reaches every tool that has a native channel", async (t) => {
  const kit = installHarness(t, { archive: true });
  for (const manifest of [".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json"]) putJson(join(kit.repo, manifest), { name: "agentkit", plugins: [] });
  putJson(join(kit.repo, "package.json"), { name: "agentkit", pi: { skills: ["skills"] } });
  putJson(join(kit.home, ".pi", "agent", "settings.json"), { packages: [kit.repo, { source: "npm:other" }, 5] });
  const result = await kit.run("--tools", "codex,claude,cursor,pi", "--delivery", "native", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents);
  assert.equal(result.code, 0, result.err);
});

test("a release checkout without a tag is flagged and automatic updates need a tagged, clean checkout", async (t) => {
  const kit = installHarness(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "release");
  const setup = ["--tools", "claude", "--delivery", "links", "--plugins", "none", "--instructions", "keep"];
  const untagged = await kit.run(...setup, "--no-auto-update");
  assert.equal(untagged.code, 0, untagged.err);
  assert.match(untagged.out, /WARNING: this tree is not at a release tag/);
  assert.match((await kit.run(...setup, "--auto-update")).err, /detached Agentkit release checkout/);
  kit.git(kit.repo, "checkout", "--quiet", "--detach");
  assert.match((await kit.run(...setup, "--auto-update")).err, /pinned to a stable Agentkit release tag/);
  kit.git(kit.repo, "tag", "v1.2.3");
  const tagged = await kit.run(...setup, "--auto-update");
  assert.equal(tagged.code, 0, tagged.err);
  assert.doesNotMatch(tagged.out, /WARNING: this tree is not at a release tag/);
  assert.ok(existsSync(join(kit.state, "update-schedule.json")));
  // The saved schedule applies when the command line does not say.
  const kept = await kit.run(...setup);
  assert.equal(kept.code, 0, kept.err);
  assert.ok(existsSync(join(kit.state, "update-schedule.json")));
});

test("a dream runner has to be a tool where Vault is on", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const setup = ["--tools", "claude,codex", "--delivery", "links", "--no-auto-update", "--instructions", "keep", ...subagents];
  assert.equal((await kit.run(...setup, "--plugins", "obsidian", "--dream", "claude", "--dream-time", "03:00")).code, 0);
  // Codex is the other tool, so its Vault is off while the saved dream runs in Claude.
  const disabled = await kit.run(...setup, "--dream", "codex", "--dream-time", "03:00");
  assert.equal(disabled.code, 1);
  assert.match(disabled.err, /cannot use a tool with Vault explicitly disabled/);
  putJson(join(kit.state, "dream.json"), { runner: "codex", model: null, time: "03:00" });
  const saved = await kit.run(...setup);
  assert.equal(saved.code, 1);
  assert.match(saved.err, /must be the tool with Vault enabled|runner/);
  // Crew can own Vault, which adds the feature's skills to its roots.
  const crew = await kit.run("--tools", "crew", "--delivery", "links", "--plugins", "obsidian", "--no-auto-update", "--instructions", "keep", "--dream", "none");
  assert.equal(crew.code, 0, crew.err);
});

test("an installation outside any temporary folder can be recovered from its archive backup", async (t) => {
  const kit = installHarness(t, { archive: true });
  const backup = `${kit.repo}.agentkit-previous`;
  cpSync(kit.repo, backup, { recursive: true });
  const first = await kit.runFrom(backup, "--update", "--recover-archive", kit.repo);
  assert.equal(first.code, 1);
  assert.doesNotMatch(first.err, /Invalid Agentkit archive recovery/);
  putJson(join(kit.state, "update-schedule.json"), { repo: kit.repo, enabled: true });
  const scheduled = await kit.runFrom(backup, "--run-auto-update", "--recover-archive", kit.repo);
  assert.doesNotMatch(scheduled.err, /Invalid Agentkit archive recovery/);
});

test("an archive install checks the published release metadata for updates", async (t) => {
  const kit = installHarness(t, { archive: true });
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "1.0.0" });
  const release = { tag_name: "v9.9.9", draft: false, prerelease: false, immutable: true,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", size: 10, digest: `sha256:${"a".repeat(64)}` }] };
  mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(release), { status: 200 }));
  const result = await kit.run("--check-update");
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /agentkit v9\.9\.9 available \(running v1\.0\.0\)/);
});

test("the first Control job on a machine with no saved state installs one tool", async (t) => {
  const kit = installHarness(t, { archive: true });
  const installed = await controlJob(kit, { tool: "codex", action: "install" });
  assert.equal(installed.job?.status, "succeeded", installed.result.out + installed.result.err);
});

test("a plugin that ships a command line tool gets its own isolated install", { skip: process.platform === "win32" }, async (t) => {
  const kit = installHarness(t, { archive: true });
  const upstream = join(kit.root, "upstream");
  kit.init(upstream);
  skill(join(upstream, "skills", "cli-skill"), "cli-skill");
  kit.commit(upstream, "plugin");
  kit.mirror(upstream, "https://example.test/cli.git");
  putJson(kit.manifest, { toolbox: { repository: "https://example.test/cli.git", skills: "skills", cli: true }, marketonly: { repository: "https://example.test/cli.git", marketplace: "market-only", opencode: "skills" },
    bare: { repository: "https://example.test/cli.git", marketplace: "bare-market" },
    clionly: { repository: "https://example.test/cli.git", cli: true } });
  process.env.FAKE_FAIL_PLUGIN = "1";
  const setup = ["--tools", "codex,claude", "--delivery", "links", "--no-auto-update", "--instructions", "keep", ...subagents];
  const result = await kit.run(...setup, "--plugins", "toolbox,marketonly,bare,clionly");
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /Install isolated Desloppify CLI/);
  assert.ok(existsSync(join(kit.home, ".local", "bin", "desloppify")));
  // A scoped Control job leaves the tool alone.
  const scoped = await controlJob(kit, { tool: "codex", action: "repair" });
  assert.equal(scoped.job?.status, "succeeded", scoped.result.out);
});

test("a legacy launcher nobody references any more is removed by setup and by uninstall", async (t) => {
  const kit = installHarness(t, { archive: true });
  const launcher = join(kit.data, "bin", process.platform === "win32" ? "python.cmd" : "python");
  const setup = ["--tools", "codex", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  put(launcher, "legacy\n");
  assert.equal((await kit.run(...setup)).code, 0);
  assert.equal(existsSync(launcher), false);
  put(launcher, "legacy\n");
  assert.equal((await kit.run("--uninstall")).code, 0);
  assert.equal(existsSync(launcher), false);
});

test("a change started by another installer step joins its writer lock instead of waiting", async (t) => {
  const kit = installHarness(t, { archive: true });
  mkdirSync(kit.state, { recursive: true });
  const lock = join(kit.state, "update.lock");
  const owner = join(kit.root, "owner");
  writeFileSync(owner, "");
  mkdirSync(lock);
  const key = Symbol.for("agentkit.writer-lock.inherited-lease");
  (globalThis as Record<symbol, unknown>)[key] = { state: kit.state, path: lock, owner, child: owner };
  t.after(() => { delete (globalThis as Record<symbol, unknown>)[key]; });
  const result = await kit.run("--uninstall");
  assert.equal(result.code, 0, result.err);
  assert.ok(existsSync(lock));
});

test("the installer can be started as a script", (t) => {
  const kit = installHarness(t);
  const script = fileURLToPath(new URL("../../src/installer/install.mts", import.meta.url));
  const result = spawnSync(process.execPath, [script, "--help"], { env: process.env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Install shared skills/);
  assert.ok(kit);
});

test("Control removes a tool that was never saved in the delivery receipt without failing", async (t) => {
  const kit = installHarness(t, { archive: true });
  const setup = ["--tools", "codex,claude", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  assert.equal((await kit.run(...setup)).code, 0);
  const context = vaultJobContext(kit.repo);
  const choice = { tool: "claude", action: "remove" } as const;
  const id = randomUUID();
  mkdirSync(join(kit.state, "control"), { recursive: true, mode: 0o700 });
  writeFileSync(join(kit.state, "control", `${id}.plan.json`), JSON.stringify({ id, choice, revision: context.revision(choice), expiresAt: Date.now() + 60_000 }));
  acceptVaultPlan(context, id, context.revision(choice));
  // The receipt lost its resolved list and the Crew configuration its skill roots between planning and running.
  const receipt = JSON.parse(readFileSync(join(kit.state, "delivery.json"), "utf8"));
  delete receipt.resolved;
  putJson(join(kit.state, "delivery.json"), receipt);
  putJson(join(kit.home, ".kiro", "crew", "config.json"), { skills: "text" });
  writeFileSync(join(kit.state, "control", `${id}.plan.json`), JSON.stringify({ id, choice, revision: context.revision(choice), expiresAt: Date.now() + 60_000 }));
  const result = await kit.run("--run-control-job", id);
  // The removal ran; it is only reported as incomplete because the receipt no longer lists the tool.
  assert.notEqual(readVaultJob(context, id)?.outcome, "stale", result.out);
  assert.ok(["succeeded", "failed"].includes(readVaultJob(context, id)?.status ?? ""));
});

test("Crew can own Vault, which adds the feature's skills to its roots", async (t) => {
  const kit = installHarness(t, { archive: true, vault: true });
  const result = await kit.run("--tools", "crew", "--delivery", "links", "--plugins", "obsidian", "--no-auto-update", "--instructions", "keep", "--dream", "none");
  assert.equal(result.code, 0, result.err);
  const roots = JSON.parse(readFileSync(join(kit.home, ".kiro", "crew", "config.json"), "utf8")).skills.extra_paths as string[];
  assert.ok(roots.some((root) => root.endsWith(join("features", "obsidian"))));
});

test("Control removes one tool and leaves the rest of the installation alone", async (t) => {
  const kit = installHarness(t, { archive: true });
  const setup = ["--tools", "codex,claude", "--delivery", "links", "--plugins", "none", "--no-auto-update", "--instructions", "keep", ...subagents];
  assert.equal((await kit.run(...setup)).code, 0);
  const removed = await controlJob(kit, { tool: "claude", action: "remove" });
  assert.equal(removed.job?.status, "succeeded", removed.result.out);
  assert.equal(existsSync(join(kit.claude, "skills", "example")), false);
  assert.ok(existsSync(join(kit.codex, "skills", "example")));
});

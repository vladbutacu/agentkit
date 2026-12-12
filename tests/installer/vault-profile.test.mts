import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { applyVaultChoice, readVaultProfiles, registerScheduleRecovery, saveVaultProfiles, vaultEvidence } from "../../src/installer/vault-profile.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { withVaultRollback } from "../../src/installer/vault-rollback.mts";

test("vault profile migration preserves legacy selection and records explicit per-tool disables", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit vault profile "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const profiles = readVaultProfiles(state, ["codex", "claude"], ["obsidian"]);
  assert.deepEqual(profiles, { codex: true, claude: true });
  const writer = new InstallerFiles(root, root, state, join(root, "data"));
  saveVaultProfiles(writer, state, { ...profiles, claude: false });
  assert.deepEqual(readVaultProfiles(state, ["codex", "claude"], ["obsidian"]), { codex: true, claude: false });
});

test("Claude Vault override is read from valid settings larger than 64 KiB", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit vault settings "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = { ...installPaths(root), state: join(root, "state") };
  const claude = join(root, "claude");
  mkdirSync(claude);
  writeFileSync(join(claude, "settings.json"), JSON.stringify({ filler: "x".repeat(70_000), skillOverrides: { vault: "off" } }));
  const evidence = vaultEvidence({ ...paths, tools: { ...paths.tools, claude } }, ["claude"]);
  assert.equal(evidence.claude, false);
});

test("Cursor Vault changes stay scoped to Cursor's owned skill projection", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit cursor vault "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const repo = join(root, "release");
  const cursor = join(root, "cursor");
  mkdirSync(join(repo, "features", "obsidian", "vault"), { recursive: true });
  mkdirSync(join(cursor, "skills"), { recursive: true });
  mkdirSync(state, { recursive: true });
  writeFileSync(join(repo, "features", "obsidian", "vault", "SKILL.md"), "vault");
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ complete: true, resolved: { cursor: "links", codex: "links" } }));
  writeFileSync(join(state, "vault-profiles.json"), JSON.stringify({ version: 1, tools: { codex: true } }));
  const paths = { ...installPaths(repo), state, tools: { ...installPaths(repo).tools, cursor } };
  assert.throws(() => applyVaultChoice(paths, { tool: "cursor", enabled: true }), /Vault is already enabled in codex/);
  writeFileSync(join(state, "vault-profiles.json"), JSON.stringify({ version: 1, tools: { codex: false } }));
  applyVaultChoice(paths, { tool: "cursor", enabled: true });
  assert.equal(vaultEvidence(paths, ["cursor"]).cursor, true);
  assert.equal(readVaultProfiles(state, ["cursor"], []).cursor, true);
  applyVaultChoice(paths, { tool: "cursor", enabled: false });
  assert.equal(vaultEvidence(paths, ["cursor"]).cursor, undefined);
  assert.deepEqual(readVaultProfiles(state, ["cursor"], []), { cursor: false, codex: false });
  assert.deepEqual(JSON.parse(readFileSync(join(state, "delivery.json"), "utf8")).resolved, { cursor: "links", codex: "links" });
});

test("Crew Vault changes only its configured feature root", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit crew vault "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const repo = join(root, "release");
  const crew = join(root, "crew");
  mkdirSync(join(repo, "features", "obsidian", "vault"), { recursive: true });
  mkdirSync(crew, { recursive: true });
  mkdirSync(state, { recursive: true });
  writeFileSync(join(repo, "features", "obsidian", "vault", "SKILL.md"), "vault");
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ complete: true, resolved: { crew: "links" } }));
  const extra = [join(repo, "skills"), join(root, "personal-skills")];
  writeFileSync(join(crew, "config.json"), JSON.stringify({ skills: { extra_paths: extra } }));
  const paths = { ...installPaths(repo), state, tools: { ...installPaths(repo).tools, crew } };
  applyVaultChoice(paths, { tool: "crew", enabled: true });
  assert.equal(vaultEvidence(paths, ["crew"]).crew, true);
  assert.deepEqual(JSON.parse(readFileSync(join(crew, "config.json"), "utf8")).skills.extra_paths,
    [...extra, join(repo, "features/obsidian")]);
  applyVaultChoice(paths, { tool: "crew", enabled: false });
  assert.equal(vaultEvidence(paths, ["crew"]).crew, undefined);
  assert.deepEqual(JSON.parse(readFileSync(join(crew, "config.json"), "utf8")).skills.extra_paths, extra);
});

test("Kilo, OpenCode, Vibe and Freehand Vault choices verify their separate skill projections", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit other host vault "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "release");
  const state = join(root, "state");
  mkdirSync(join(repo, "features", "obsidian", "vault"), { recursive: true });
  mkdirSync(join(repo, "instructions"), { recursive: true });
  mkdirSync(state, { recursive: true });
  writeFileSync(join(repo, "features", "obsidian", "vault", "SKILL.md"), "vault");
  writeFileSync(join(repo, "instructions", "global.md"), "shared rules\n");
  const selected = ["kilo", "opencode", "vibe", "freehand"] as const;
  writeFileSync(join(state, "delivery.json"), JSON.stringify({
    complete: true, resolved: Object.fromEntries(selected.map(tool => [tool, "links"])),
  }));
  const base = installPaths(repo);
  const tools = {
    ...base.tools,
    kilo: join(root, "kilo"), opencode: join(root, "opencode"), vibe: join(root, "vibe"), freehand: join(root, "freehand"),
  };
  for (const tool of selected) mkdirSync(tools[tool], { recursive: true });
  for (const tool of ["vibe", "freehand"] as const) writeFileSync(join(tools[tool], "AGENTS.md"), "Personal notes\n");
  const paths = { ...base, state, tools };
  for (const tool of selected) {
    applyVaultChoice(paths, { tool, enabled: true });
    assert.equal(vaultEvidence(paths, [tool])[tool], true);
    assert.equal(readVaultProfiles(state, [tool], [])[tool], true);
    if (tool === "vibe" || tool === "freehand") assert.match(readFileSync(join(tools[tool], "AGENTS.md"), "utf8"), /vault-recall/);
    applyVaultChoice(paths, { tool, enabled: false });
    assert.equal(vaultEvidence(paths, [tool])[tool], undefined);
  }
  for (const tool of ["vibe", "freehand"] as const) {
    const instructions = readFileSync(join(tools[tool], "AGENTS.md"), "utf8");
    assert.match(instructions, /Personal notes/);
    assert.match(instructions, /shared rules/);
    assert.doesNotMatch(instructions, /vault-recall/);
  }
});

test("schedule recovery restores a completed transition after a later local write fails", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit schedule recovery "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = { ...installPaths(root), state: join(root, "state") };
  mkdirSync(paths.state, { recursive: true });
  const receipt = join(paths.state, "dream-schedule.json");
  const runner = join(paths.state, "dream-runner.json");
  const previous = JSON.stringify({ platform: "linux", time: "03:00", config: { runner: "command", command: "dream" } });
  writeFileSync(receipt, previous);
  writeFileSync(runner, JSON.stringify({ runner: "command", command: "dream" }));
  const setting = join(paths.state, "vault-profiles.json");
  assert.throws(() => withVaultRollback((rollback) => {
    writeFileSync(receipt, "{}");
    rmSync(runner);
    registerScheduleRecovery(paths, rollback, { record: {}, runner: null }, () => {
      writeFileSync(receipt, previous);
      writeFileSync(runner, JSON.stringify({ runner: "command", command: "dream" }));
    });
    rollback.write(setting, "after", () => writeFileSync(setting, "after"));
    throw new Error("later local write failed");
  }), /later local write failed/);
  assert.equal(readFileSync(receipt, "utf8"), previous);
});

test("schedule recovery preserves an external scheduler edit", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit schedule conflict "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = { ...installPaths(root), state: join(root, "state") };
  mkdirSync(paths.state, { recursive: true });
  const receipt = join(paths.state, "dream-schedule.json");
  writeFileSync(receipt, "{}");
  assert.throws(() => withVaultRollback((rollback) => {
    writeFileSync(receipt, JSON.stringify({ external: true }));
    registerScheduleRecovery(paths, rollback, { record: {}, runner: null }, () => assert.fail("must preserve external schedule edit"));
    throw new Error("later local write failed");
  }), /rollback was incomplete/);
  assert.deepEqual(JSON.parse(readFileSync(receipt, "utf8")), { external: true });
});

test("schedule recovery distinguishes missing state from an externally written null", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit schedule null "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const paths = { ...installPaths(root), state: join(root, "state") };
  mkdirSync(paths.state);
  const runner = join(paths.state, "dream-runner.json");
  assert.throws(() => withVaultRollback((rollback) => {
    registerScheduleRecovery(paths, rollback, { record: null, runner: null }, () => assert.fail("must preserve external file"));
    writeFileSync(runner, "null");
    throw new Error("later local write failed");
  }), /rollback was incomplete/);
  assert.equal(readFileSync(runner, "utf8"), "null");
});

test("Codex Vault turns on when the dream schedule record is gone but dream.json still names the runner", { skip: process.platform === "win32" }, (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit codex vault ")));
  const bin = join(root, "bin");
  const prior = process.env.PATH;
  t.after(() => { process.env.PATH = prior; rmSync(root, { recursive: true, force: true }); });
  const state = join(root, "state");
  const repo = join(root, "release");
  const codex = join(root, "codex");
  for (const folder of [join(repo, "features", "obsidian", "vault"), join(repo, "instructions"), join(codex, "skills"), state, bin]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(repo, "features", "obsidian", "vault", "SKILL.md"), "vault");
  writeFileSync(join(repo, "instructions", "global.md"), "Shared instructions\n");
  mkdirSync(join(repo, "features", "obsidian", "scripts"), { recursive: true });
  writeFileSync(join(repo, "features", "obsidian", "scripts", "runner-binaries.json"), JSON.stringify({ codex: "codex" }));
  // A Codex CLI on PATH so the saved runner is available.
  writeFileSync(join(bin, "codex"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  process.env.PATH = `${bin}:${prior ?? ""}`;
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "plugin" } }));
  writeFileSync(join(state, "vault-profiles.json"), JSON.stringify({ version: 1, tools: { codex: false } }));
  // An interrupted reschedule removes dream-schedule.json and leaves the saved choice.
  writeFileSync(join(state, "dream.json"), JSON.stringify({ runner: "codex", model: "example-model", time: "03:00" }));
  const paths = { ...installPaths(repo), state, tools: { ...installPaths(repo).tools, codex } };
  const result = applyVaultChoice(paths, { tool: "codex", enabled: true });
  assert.equal(result.verified, true);
  assert.equal(readVaultProfiles(state, ["codex"], []).codex, true);
  assert.match(readFileSync(join(codex, "AGENTS.md"), "utf8"), /vault-recall/);
  assert.deepEqual(JSON.parse(readFileSync(join(state, "dream.json"), "utf8")), { runner: "codex", model: "example-model", time: "03:00" });
});

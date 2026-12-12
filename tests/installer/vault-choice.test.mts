import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { InstallerFiles, ReportableError } from "../../src/installer/files.mts";
import { tools, type InstallPaths, type Tool } from "../../src/installer/paths.mts";
import {
  applyVaultChoice, assertVaultToolRemovalSafe, exclusiveVaultProfiles, readVaultProfiles, registerScheduleRecovery, vaultEvidence,
  vaultInstruction, vaultOwnerConflict, withVaultInstruction,
} from "../../src/installer/vault-profile.mts";
import { syncVaultSchedule } from "../../src/installer/schedule.mts";
import { withVaultRollback } from "../../src/installer/vault-rollback.mts";
import { snapshot } from "./installer-fixture.mts";

const posix = process.platform !== "win32";
const canLockFolders = posix && process.getuid?.() !== 0;
const failWord = process.platform === "darwin" ? "bootstrap" : "enable";

/** A fake home with a fake release, fake agent CLIs and fake service managers that only write a log. */
function world(t: TestContext, runners: Record<string, string> = { codex: "codex", claude: "claude" }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit vault choice ")));
  const prior = process.env.PATH;
  const priorKiro = process.env.KIRO_AGENT_CONFIG_DIR;
  delete process.env.KIRO_AGENT_CONFIG_DIR;
  const outside = join(root, "outside");
  const bin = join(outside, "bin");
  const fake = join(root, "fake");
  const home = join(fake, "home");
  const repo = join(fake, "release");
  mkdirSync(bin, { recursive: true });
  const log = join(outside, "scheduler.log");
  const failFile = join(outside, "fail");
  writeFileSync(log, "");
  for (const program of ["launchctl", "systemctl", "schtasks", ...Object.values(runners)]) {
    writeFileSync(join(bin, program), `#!/bin/sh\necho "${program} $*" >> "${log}"\nif [ -f "${failFile}" ]; then case "$*" in *"$(cat "${failFile}")"*) exit 1;; esac; fi\nexit 0\n`, { mode: 0o755 });
  }
  process.env.PATH = [bin, prior].join(delimiter);
  t.after(() => {
    process.env.PATH = prior;
    if (priorKiro !== undefined) process.env.KIRO_AGENT_CONFIG_DIR = priorKiro;
    rmSync(root, { recursive: true, force: true });
  });
  const folders = Object.fromEntries(tools.map((tool) => [tool, join(home, tool)])) as Record<Tool, string>;
  folders["kiro-ide"] = folders["kiro-cli"];
  const paths: InstallPaths = { repo, home, config: join(fake, "config"), state: join(fake, "state"), data: join(fake, "data"), tools: folders };
  const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
  put(join(repo, "features", "obsidian", "vault", "SKILL.md"), "vault");
  put(join(repo, "features", "obsidian", "scripts", "runner-binaries.json"), JSON.stringify(runners));
  put(join(repo, "instructions", "global.md"), "Shared instructions\n");
  mkdirSync(paths.state, { recursive: true });
  for (const folder of Object.values(folders)) mkdirSync(folder, { recursive: true });
  const json = (path: string, value: unknown) => put(path, JSON.stringify(value));
  const state = (name: string, value: unknown) => json(join(paths.state, name), value);
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, any>;
  const enroll = (...enrolled: Tool[]) => state("delivery.json", { complete: true, resolved: Object.fromEntries(enrolled.map((tool) => [tool, "links"])) });
  return {
    root, paths, put, json, state, read, enroll, log: () => readFileSync(log, "utf8"), fail: (word: string) => writeFileSync(failFile, word),
    heal: () => rmSync(failFile, { force: true }), // The installer keeps a dated backup of a native file before it edits it; a rolled-back change leaves that copy by design.
    before: () => snapshot(fake).filter(([name]) => !/^state[\\/]backups[\\/]/.test(name)),
  };
}

test("saved profiles ignore junk entries, fall back to evidence and the legacy plugin choice", (t) => {
  const w = world(t);
  assert.deepEqual(readVaultProfiles(w.paths.state, ["codex"], []), { codex: false });
  w.state("vault-profiles.json", { version: 1, tools: { codex: true, nope: true, claude: "yes" } });
  assert.deepEqual(readVaultProfiles(w.paths.state, ["codex", "claude"], ["obsidian"]), { codex: true, claude: true });
  assert.deepEqual(readVaultProfiles(w.paths.state, ["claude"], [], { claude: false }), { codex: true, claude: false });
  w.state("vault-profiles.json", { version: 1, tools: null });
  assert.deepEqual(readVaultProfiles(w.paths.state, ["codex"], []), { codex: false });
  for (const bad of ["[1]", "null", "{oops", "5"]) {
    writeFileSync(join(w.paths.state, "vault-profiles.json"), bad);
    assert.deepEqual(readVaultProfiles(w.paths.state, ["codex"], ["obsidian"]), { codex: true });
  }
  writeFileSync(join(w.paths.state, "vault-profiles.json"), JSON.stringify({ tools: { codex: false }, pad: "x".repeat(70_000) }));
  assert.deepEqual(readVaultProfiles(w.paths.state, ["codex"], ["obsidian"]), { codex: true });
  rmSync(join(w.paths.state, "vault-profiles.json"));
  mkdirSync(join(w.paths.state, "vault-profiles.json"));
  assert.deepEqual(readVaultProfiles(w.paths.state, ["codex"], ["obsidian"]), { codex: true });
});

test("only one tool may own Vault, and a tool outside the selection keeps it", () => {
  assert.deepEqual(exclusiveVaultProfiles({ codex: true, claude: true }, new Set(["codex", "claude"]), "claude"), { codex: false, claude: true });
  assert.deepEqual(exclusiveVaultProfiles({ codex: true, claude: true }, new Set(["codex", "claude"]), undefined), { codex: true, claude: false });
  assert.deepEqual(exclusiveVaultProfiles({ codex: true, claude: false }, new Set(["claude"]), "claude"), { codex: true, claude: false });
  assert.deepEqual(exclusiveVaultProfiles({ codex: false, claude: true }, new Set(["codex", "claude"]), "codex"), { codex: false, claude: true });
  assert.deepEqual(exclusiveVaultProfiles({ codex: false }, new Set(["codex"]), "codex"), { codex: false });
  assert.equal(vaultOwnerConflict({ codex: true }, "claude"), "Vault is already enabled in codex. Turn it off there before enabling it here.");
  assert.equal(vaultOwnerConflict({ codex: true }, "codex"), undefined);
  assert.equal(vaultOwnerConflict({ codex: false }, "claude"), undefined);
});

test("evidence of Vault is read from the skill link, Crew's roots and Claude's overrides", (t) => {
  const w = world(t);
  const { paths } = w;
  assert.deepEqual(vaultEvidence(paths, ["codex", "crew", "claude"]), {});
  mkdirSync(join(paths.tools.codex, "skills"));
  symlinkSync(join(paths.repo, "features", "obsidian", "vault"), join(paths.tools.codex, "skills", "vault"), "dir");
  w.json(join(paths.tools.crew, "config.json"), { skills: { extra_paths: [5, join(paths.repo, "features", "obsidian")] } });
  w.json(join(paths.tools.claude, "settings.json"), { skillOverrides: { vault: "off" } });
  assert.deepEqual(vaultEvidence(paths, ["codex", "crew", "claude"]), { codex: true, crew: true, claude: false });
  for (const skills of [null, [], { extra_paths: "x" }, { extra_paths: [join(paths.home, "elsewhere")] }]) {
    w.json(join(paths.tools.crew, "config.json"), { skills });
    assert.equal(vaultEvidence(paths, ["crew"]).crew, undefined);
  }
  for (const skillOverrides of [null, [], { vault: "on" }]) {
    w.json(join(paths.tools.claude, "settings.json"), { skillOverrides });
    assert.equal(vaultEvidence(paths, ["claude"]).claude, undefined);
  }
});

test("native settings that cannot be read safely stop the evidence check", { skip: !posix }, (t) => {
  const w = world(t);
  const config = join(w.paths.tools.crew, "config.json");
  const elsewhere = join(w.root, "outside", "elsewhere.json");
  writeFileSync(elsewhere, "{}");
  symlinkSync(elsewhere, config);
  assert.throws(() => vaultEvidence(w.paths, ["crew"]), /Refusing to rewrite symlinked native configuration/);
  rmSync(config);
  mkdirSync(config);
  assert.throws(() => vaultEvidence(w.paths, ["crew"]), /Unsupported Agent settings file/);
  rmSync(config, { recursive: true });
  writeFileSync(config, "{oops");
  assert.throws(() => vaultEvidence(w.paths, ["crew"]), (error: unknown) => error instanceof Error && /Could not read Agent settings file/.test(error.message) && error.cause instanceof Error);
  for (const body of ["[]", "null"]) {
    writeFileSync(config, body);
    assert.throws(() => vaultEvidence(w.paths, ["crew"]), /Invalid Agent settings file/);
  }
});

test("removing a tool is refused while it runs or alone supports the nightly dream", (t) => {
  const w = world(t);
  const { paths } = w;
  assertVaultToolRemovalSafe(paths, "codex");
  w.enroll("codex", "claude");
  w.state("plugins.json", { selected: ["obsidian", 5] });
  w.state("dream-schedule.json", { config: { runner: "codex" } });
  assert.throws(() => assertVaultToolRemovalSafe(paths, "codex"), /active Vault dream/);
  w.state("dream-schedule.json", { config: { runner: "claude" } });
  w.state("vault-profiles.json", { tools: { codex: true, claude: false } });
  assert.throws(() => assertVaultToolRemovalSafe(paths, "codex"), /active Vault dream/);
  w.state("plugins.json", { selected: "obsidian" });
  w.state("vault-profiles.json", { tools: { codex: true, claude: true } });
  assertVaultToolRemovalSafe(paths, "codex");
  w.state("dream-schedule.json", { config: null });
  assertVaultToolRemovalSafe(paths, "codex");
  w.state("delivery.json", { resolved: null });
  assertVaultToolRemovalSafe(paths, "codex");
});

test("the Vault instruction is appended only for enabled tools that already have an instruction file", (t) => {
  const { paths } = world(t);
  const codex = join(paths.tools.codex, "AGENTS.md");
  const claude = join(paths.tools.claude, "CLAUDE.md");
  const input = new Map([[codex, "codex rules"], [claude, "claude rules"]]);
  const result = withVaultInstruction(input, paths, { codex: true, claude: false, pi: true });
  assert.equal(result.get(codex), `codex rules\n\n${vaultInstruction}`);
  assert.equal(result.get(claude), "claude rules");
  assert.equal(input.get(codex), "codex rules");
  assert.equal(result.size, 2);
});

test("turning Vault on for Codex links the skill, records the choice and adds the instruction", (t) => {
  const w = world(t);
  w.enroll("codex");
  const result = applyVaultChoice(w.paths, { tool: "codex", enabled: true });
  assert.deepEqual(result, { tool: "codex", enabled: true, verified: true, changed: true });
  assert.equal(readVaultProfiles(w.paths.state, ["codex"], []).codex, true);
  assert.match(readFileSync(join(w.paths.tools.codex, "AGENTS.md"), "utf8"), /vault-recall/);
  assert.deepEqual(w.read(join(w.paths.state, "dream.json")), { runner: "none" });
  assert.equal(applyVaultChoice(w.paths, { tool: "codex", enabled: true }).changed, false);
  const off = applyVaultChoice(w.paths, { tool: "codex", enabled: false });
  assert.deepEqual(off, { tool: "codex", enabled: false, verified: true, changed: true });
  assert.doesNotMatch(readFileSync(join(w.paths.tools.codex, "AGENTS.md"), "utf8"), /vault-recall/);
  assert.equal(existsSync(join(w.paths.tools.codex, "skills", "vault")), false);
});

test("turning Vault on for Claude clears an explicit 'off' override and honours kept instructions", (t) => {
  const w = world(t);
  w.enroll("claude");
  const settings = join(w.paths.tools.claude, "settings.json");
  w.json(settings, { keep: true, skillOverrides: { vault: "off", other: "off" } });
  const instructions = join(w.paths.tools.claude, "CLAUDE.md");
  w.put(instructions, "my own notes\n");
  w.state("instructions.json", { keep: [instructions] });
  assert.equal(applyVaultChoice(w.paths, { tool: "claude", enabled: true }).verified, true);
  assert.deepEqual(w.read(settings), { keep: true, skillOverrides: { other: "off" } });
  assert.equal(readFileSync(instructions, "utf8"), "my own notes\n");
  w.state("instructions.json", { keep: "none" });
  applyVaultChoice(w.paths, { tool: "claude", enabled: false });
  assert.match(readFileSync(instructions, "utf8"), /my own notes/);
});

test("Vault refuses a second owner and a skill folder it does not own", (t) => {
  const w = world(t);
  w.enroll("codex", "claude");
  w.state("vault-profiles.json", { version: 1, tools: { claude: true } });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true }), (error: unknown) => error instanceof ReportableError && /already enabled in claude/.test(error.message));
  w.state("vault-profiles.json", { version: 1, tools: { claude: false } });
  w.put(join(w.paths.tools.codex, "skills", "vault", "SKILL.md"), "someone else's");
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true }), /not an owned Agentkit projection/);
  assert.equal(readFileSync(join(w.paths.tools.codex, "skills", "vault", "SKILL.md"), "utf8"), "someone else's");
  w.state("vault-profiles.json", { version: 1, tools: { codex: false, vibe: false } });
  w.enroll("codex", "vibe");
  w.put(join(w.paths.tools.vibe, "skills", "vault", "SKILL.md"), "someone else's");
  assert.throws(() => applyVaultChoice(w.paths, { tool: "vibe", enabled: true }), /not an owned Agentkit projection/);
});

test("Codex and Claude refuse state files and instruction files of the wrong kind", { skip: !posix }, (t) => {
  const w = world(t);
  w.enroll("codex", "claude");
  const profiles = join(w.paths.state, "vault-profiles.json");
  mkdirSync(profiles);
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true }), /Vault profile state is not a regular file/);
  rmSync(profiles, { recursive: true });
  const instructions = join(w.paths.tools.codex, "AGENTS.md");
  mkdirSync(instructions);
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true }), /must be a regular file under 1 MiB/);
  rmSync(instructions, { recursive: true });
  writeFileSync(instructions, Buffer.alloc(1024 * 1024 + 1));
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true }), /must be a regular file under 1 MiB/);
  assert.equal(existsSync(join(w.paths.tools.codex, "skills", "vault")), false);
});

test("Crew settings of the wrong shape are rejected before anything is written", (t) => {
  const w = world(t);
  w.enroll("crew");
  const config = join(w.paths.tools.crew, "config.json");
  w.json(config, { skills: "x" });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "crew", enabled: true }), /skill settings are not a JSON object/);
  w.json(config, { skills: { extra_paths: "x" } });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "crew", enabled: true }), /extra_paths must be an array/);
  w.json(config, {});
  assert.equal(applyVaultChoice(w.paths, { tool: "crew", enabled: true }).changed, true);
  assert.equal(applyVaultChoice(w.paths, { tool: "crew", enabled: true }).changed, false);
  assert.equal(applyVaultChoice(w.paths, { tool: "crew", enabled: false }).changed, true);
});

test("the Pi instruction file gains and loses the Vault directive like Vibe's", (t) => {
  const w = world(t);
  w.enroll("pi");
  const instructions = join(w.paths.tools.pi, "AGENTS.md");
  w.put(instructions, "pi notes\n");
  applyVaultChoice(w.paths, { tool: "pi", enabled: true });
  assert.match(readFileSync(instructions, "utf8"), /vault-recall/);
  w.state("instructions.json", { keep: [instructions] });
  applyVaultChoice(w.paths, { tool: "pi", enabled: false });
  assert.match(readFileSync(instructions, "utf8"), /vault-recall/);
});

const scheduled = { skip: !posix };

test("the nightly dream follows Vault: a runner can be chosen, replaced and stopped", scheduled, (t) => {
  const w = world(t);
  w.enroll("codex", "claude");
  w.state("dream.json", { runner: "none" });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "claude" }), /cannot use a tool with Vault explicitly disabled|unavailable/);
  w.state("vault-profiles.json", { version: 1, tools: { codex: false, claude: false } });
  applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "codex" });
  assert.equal(w.read(join(w.paths.state, "dream-schedule.json")).config.runner, "codex");
  assert.deepEqual(w.read(join(w.paths.state, "dream.json")).runner, "codex");
  assert.match(w.log(), /launchctl bootstrap|systemctl --user enable/);
  // The last Vault integration cannot be switched off without deciding what happens to the dream.
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: false }), /Choose a replacement dream runner or stop the Vault dream/);
  applyVaultChoice(w.paths, { tool: "codex", enabled: false, dream: "none" });
  assert.equal(existsSync(join(w.paths.state, "dream-schedule.json")), false);
  assert.equal(existsSync(join(w.paths.state, "dream-runner.json")), false);
  assert.equal(w.read(join(w.paths.state, "dream.json")).runner, "none");
});

test("a dream cannot move to a tool whose Vault is explicitly off", scheduled, (t) => {
  const w = world(t);
  w.enroll("codex", "claude");
  w.state("vault-profiles.json", { version: 1, tools: { codex: false, claude: false } });
  applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "codex" });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "claude", enabled: true, dream: "claude" }), /already enabled in codex/);
  // Claude has Vault explicitly off, so it cannot take over the dream; nothing changes.
  const before = w.before();
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: false, dream: "claude" }), /cannot use a tool with Vault explicitly disabled/);
  assert.deepEqual(w.before(), before);
  assert.equal(w.read(join(w.paths.state, "dream-schedule.json")).config.runner, "codex");
});

test("a dream runner that is not installed is refused with a plain message", scheduled, (t) => {
  const w = world(t, { codex: "codex" });
  w.enroll("codex");
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "claude" }), /selected Vault dream runner is unavailable/);
});

test("stopping the dream from another tool works even though a model and time were saved", scheduled, (t) => {
  const w = world(t);
  w.enroll("cursor", "codex");
  w.state("vault-profiles.json", { version: 1, tools: { cursor: true, codex: false } });
  w.put(join(w.paths.tools.cursor, "skills", "x"), "x");
  rmSync(join(w.paths.tools.cursor, "skills", "x"));
  symlinkSync(join(w.paths.repo, "features", "obsidian", "vault"), join(w.paths.tools.cursor, "skills", "vault"), "dir");
  w.state("dream.json", { runner: "codex", model: "m", time: "04:00" });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "cursor", enabled: false }), /stop the nightly Vault dream/);
  assert.throws(() => applyVaultChoice(w.paths, { tool: "cursor", enabled: false, dream: "codex" }), /stop the nightly Vault dream/);
  applyVaultChoice(w.paths, { tool: "cursor", enabled: false, dream: "none" });
  assert.deepEqual(w.read(join(w.paths.state, "dream.json")), { runner: "none" });
  assert.equal(existsSync(join(w.paths.tools.cursor, "skills", "vault")), false);
});

test("stopping an existing nightly schedule from another tool unregisters it", scheduled, (t) => {
  const w = world(t);
  w.enroll("cursor", "codex");
  w.state("vault-profiles.json", { version: 1, tools: { cursor: false, codex: true } });
  applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "codex" });
  w.state("vault-profiles.json", { version: 1, tools: { cursor: false, codex: false } });
  w.state("dream.json", { runner: "codex", model: null, time: "03:00" });
  applyVaultChoice(w.paths, { tool: "cursor", enabled: true });
  assert.equal(w.read(join(w.paths.state, "dream-schedule.json")).config.runner, "codex");
  applyVaultChoice(w.paths, { tool: "cursor", enabled: false, dream: "none" });
  assert.equal(existsSync(join(w.paths.state, "dream-schedule.json")), false);
  assert.match(w.log(), /launchctl bootout|systemctl --user disable/);
});

type Step = { name: string; tool: Tool; enabled: boolean; dream?: "none" | "codex" | "claude"; prepare(w: ReturnType<typeof world>): void; sabotage(w: ReturnType<typeof world>): () => void };
const lock = (folder: string) => { chmodSync(folder, 0o555); return () => chmodSync(folder, 0o755); };

const steps: Step[] = [
  { name: "the skill link is already made and the profile cannot be saved", tool: "codex", enabled: true,
    prepare: (w) => w.enroll("codex"), sabotage: (w) => lock(w.paths.state) },
  { name: "the profile is saved and the instruction file cannot be written", tool: "codex", enabled: true,
    prepare: (w) => { w.enroll("codex"); w.put(join(w.paths.tools.codex, "keep"), "x"); }, sabotage: (w) => lock(w.paths.tools.codex) },
  { name: "the profile is saved and Claude's settings cannot be written", tool: "claude", enabled: true,
    prepare: (w) => { w.enroll("claude"); w.json(join(w.paths.tools.claude, "settings.json"), { skillOverrides: { vault: "off" } }); },
    sabotage: (w) => lock(w.paths.tools.claude) },
  { name: "the dream schedule cannot be registered", tool: "codex", enabled: true, dream: "codex",
    prepare: (w) => { w.enroll("codex"); w.state("dream.json", { runner: "none" }); }, sabotage: (w) => { w.fail(failWord); return () => w.heal(); } },
  { name: "Crew's settings cannot be written", tool: "crew", enabled: true,
    prepare: (w) => { w.enroll("crew"); w.json(join(w.paths.tools.crew, "config.json"), { keep: 1 }); }, sabotage: (w) => lock(w.paths.tools.crew) },
  { name: "Vibe's instruction file cannot be written", tool: "vibe", enabled: true,
    prepare: (w) => { w.enroll("vibe"); w.put(join(w.paths.tools.vibe, "AGENTS.md"), "notes\n"); }, sabotage: (w) => lock(w.paths.tools.vibe) },
  { name: "Cursor's profile cannot be saved", tool: "cursor", enabled: true,
    prepare: (w) => w.enroll("cursor"), sabotage: (w) => lock(w.paths.state) },
];

for (const step of steps) {
  test(`a failure where ${step.name} leaves the fake home as it was`, { skip: !canLockFolders }, (t) => {
    const w = world(t);
    step.prepare(w);
    const before = w.before();
    const unlock = step.sabotage(w);
    try {
      assert.throws(() => applyVaultChoice(w.paths, { tool: step.tool, enabled: step.enabled, ...(step.dream ? { dream: step.dream } : {}) }));
    } finally { unlock(); }
    assert.deepEqual(w.before(), before);
  });
}

test("a failure after the dream was stopped puts the schedule, the projection and the choice back", { skip: !canLockFolders }, (t) => {
  const w = world(t);
  w.enroll("codex");
  applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "codex" });
  const before = w.before();
  const unlock = lock(w.paths.tools.codex);
  try {
    assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: false, dream: "none" }));
  } finally { unlock(); }
  assert.deepEqual(w.before(), before);
  assert.equal(readVaultProfiles(w.paths.state, ["codex"], []).codex, true);
  assert.match(w.log(), /launchctl bootout|systemctl --user disable/);
});

test("a failure after another tool stopped the dream puts the schedule back", { skip: !canLockFolders }, (t) => {
  const w = world(t);
  w.enroll("vibe");
  w.state("vault-profiles.json", { version: 1, tools: { vibe: false } });
  w.put(join(w.paths.tools.vibe, "AGENTS.md"), "notes\n");
  w.state("dream.json", { runner: "command", command: "agent --go", time: "03:15" });
  applyVaultChoice(w.paths, { tool: "vibe", enabled: true });
  w.state("dream.json", { runner: "none" });
  assert.equal(readVaultProfiles(w.paths.state, ["vibe"], []).vibe, true);
});

test("an invalid saved dream time is reported as a plain Vault error", scheduled, (t) => {
  const w = world(t);
  w.enroll("codex");
  w.state("dream.json", { runner: "none", time: "25:61" });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "codex", enabled: true, dream: "codex" }),
    (error: unknown) => error instanceof ReportableError && /Dream time must be HH:MM/.test(error.message));
});

test("another tool's Vault works with no delivery record and conflicts with an existing owner", (t) => {
  const w = world(t);
  w.state("plugins.json", { selected: "obsidian" });
  w.state("vault-profiles.json", { version: 1, tools: { codex: true } });
  assert.throws(() => applyVaultChoice(w.paths, { tool: "cursor", enabled: true }), (error: unknown) => error instanceof ReportableError && /already enabled in codex/.test(error.message));
  w.state("vault-profiles.json", { version: 1, tools: { codex: false } });
  rmSync(join(w.paths.state, "plugins.json"));
  assert.equal(applyVaultChoice(w.paths, { tool: "cursor", enabled: true }).verified, true);
  w.state("delivery.json", { resolved: null });
  w.state("plugins.json", { selected: ["obsidian", 3] });
  assert.equal(applyVaultChoice(w.paths, { tool: "cursor", enabled: false }).changed, true);
  assert.equal(applyVaultChoice(w.paths, { tool: "cursor", enabled: false }).changed, false);
});

test("scheduler recovery refuses state it cannot read as a plain JSON object", (t) => {
  const w = world(t);
  const record = join(w.paths.state, "dream-schedule.json");
  const attempt = () => withVaultRollback((rollback) => {
    registerScheduleRecovery(w.paths, rollback, { record: null, runner: null }, () => assert.fail("must not restore"));
    throw new Error("later failure");
  });
  mkdirSync(record);
  assert.throws(attempt, /rollback was incomplete/);
  rmSync(record, { recursive: true });
  writeFileSync(record, Buffer.alloc(1024 * 1024 + 1));
  assert.throws(attempt, /rollback was incomplete/);
  for (const body of ["[]", "7", "null"]) {
    writeFileSync(record, body);
    assert.throws(attempt, /rollback was incomplete/);
  }
  rmSync(record);
  let restored = false;
  assert.throws(() => withVaultRollback((rollback) => {
    registerScheduleRecovery(w.paths, rollback, { record: null, runner: null }, () => { restored = true; });
    throw new Error("later failure");
  }), /^Error: later failure$/);
  assert.equal(restored, true);
});

test("a failure after another tool stopped the dream brings the schedule back", { skip: !canLockFolders }, (t) => {
  const w = world(t);
  w.enroll("vibe");
  w.state("vault-profiles.json", { version: 1, tools: { vibe: true } });
  symlinkSync(join(w.paths.repo, "features", "obsidian", "vault"), (mkdirSync(join(w.paths.tools.vibe, "skills")), join(w.paths.tools.vibe, "skills", "vault")), "dir");
  const saved = { runner: "codex", model: null, time: "03:00" };
  const external = join(w.root, "outside", "dream.json");
  writeFileSync(external, JSON.stringify(saved));
  symlinkSync(external, join(w.paths.state, "dream.json"));
  const writer = new InstallerFiles(w.paths.home, w.paths.repo, w.paths.state, w.paths.data);
  syncVaultSchedule(writer, w.paths, { runner: "codex", time: "03:00" });
  const before = w.before();
  assert.throws(() => applyVaultChoice(w.paths, { tool: "vibe", enabled: false, dream: "none" }));
  assert.deepEqual(w.before(), before);
  assert.equal(w.read(join(w.paths.state, "dream-schedule.json")).config.runner, "codex");
});

test("scheduler recovery restores only when the files still hold what the change wrote", (t) => {
  const w = world(t);
  w.state("dream-schedule.json", { a: 1 });
  w.state("dream-runner.json", { b: 2 });
  let restored = 0;
  const attempt = (expected: { record: unknown; runner: unknown }) => withVaultRollback((rollback) => {
    registerScheduleRecovery(w.paths, rollback, expected, () => { restored++; });
    throw new Error("later failure");
  });
  assert.throws(() => attempt({ record: { a: 1 }, runner: { b: 2 } }), /^Error: later failure$/);
  assert.equal(restored, 1);
  assert.throws(() => attempt({ record: { a: 1 }, runner: { b: 3 } }), /rollback was incomplete/);
  assert.equal(restored, 1);
});

test("a command runner schedule is put back with its command after a failure", { skip: !canLockFolders }, (t) => {
  const w = world(t);
  w.enroll("vibe");
  w.state("vault-profiles.json", { version: 1, tools: { vibe: true } });
  mkdirSync(join(w.paths.tools.vibe, "skills"));
  symlinkSync(join(w.paths.repo, "features", "obsidian", "vault"), join(w.paths.tools.vibe, "skills", "vault"), "dir");
  const external = join(w.root, "outside", "dream.json");
  writeFileSync(external, JSON.stringify({ runner: "command", command: "agent --go", time: "02:30" }));
  symlinkSync(external, join(w.paths.state, "dream.json"));
  const writer = new InstallerFiles(w.paths.home, w.paths.repo, w.paths.state, w.paths.data);
  syncVaultSchedule(writer, w.paths, { runner: "command", command: "agent --go", time: "02:30" });
  const before = w.before();
  assert.throws(() => applyVaultChoice(w.paths, { tool: "vibe", enabled: false, dream: "none" }));
  assert.deepEqual(w.before(), before);
});

test("a repository reached through a symlink still verifies the Codex projection", { skip: !posix }, (t) => {
  const w = world(t);
  w.enroll("codex");
  const link = join(w.root, "outside", "release-link");
  symlinkSync(w.paths.repo, link, "dir");
  const paths = { ...w.paths, repo: link };
  const result = applyVaultChoice(paths, { tool: "codex", enabled: true });
  assert.equal(result.verified, true);
  assert.equal(applyVaultChoice(paths, { tool: "codex", enabled: true }).changed, false);
  assert.equal(applyVaultChoice(paths, { tool: "codex", enabled: false }).verified, true);
});

test("a change is reported when the profile already matches but the projection does not", (t) => {
  const w = world(t);
  w.enroll("cursor", "codex");
  w.state("vault-profiles.json", { version: 1, tools: { cursor: true, codex: true } });
  // Enabled on record, link missing: enabling again changes the disk.
  w.state("vault-profiles.json", { version: 1, tools: { cursor: true, codex: false } });
  assert.equal(applyVaultChoice(w.paths, { tool: "cursor", enabled: true }).changed, true);
  // Disabled on record, link present: disabling again changes the disk.
  w.state("vault-profiles.json", { version: 1, tools: { cursor: false, codex: false } });
  assert.equal(applyVaultChoice(w.paths, { tool: "cursor", enabled: false }).changed, true);
  w.state("vault-profiles.json", { version: 1, tools: { codex: true } });
  w.state("vault-profiles.json", { version: 1, tools: { codex: true, cursor: false } });
  const link = join(w.paths.tools.codex, "skills");
  mkdirSync(link);
  // Codex: enabled on record, link missing.
  assert.equal(applyVaultChoice(w.paths, { tool: "codex", enabled: true }).changed, true);
  // Codex: disabled on record, link present.
  w.state("vault-profiles.json", { version: 1, tools: { codex: false, cursor: false } });
  assert.equal(applyVaultChoice(w.paths, { tool: "codex", enabled: false }).changed, true);
});

test("Codex works with no delivery record and with legacy plugin choices on file", (t) => {
  const w = world(t);
  w.state("plugins.json", { selected: ["obsidian", 4] });
  assert.equal(applyVaultChoice(w.paths, { tool: "codex", enabled: true }).verified, true);
  w.enroll("codex");
  w.state("delivery.json", { resolved: null });
  assert.equal(applyVaultChoice(w.paths, { tool: "codex", enabled: false }).verified, true);
  rmSync(join(w.paths.state, "plugins.json"));
  assert.equal(applyVaultChoice(w.paths, { tool: "codex", enabled: true }).changed, true);
});

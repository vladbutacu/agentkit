import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { installerFixture, putJson } from "./installer-fixture.mts";

const entry = fileURLToPath(new URL("../../dist/hooks/runtime/install.mjs", import.meta.url));

test("the Node installer drives its status wizard, installs skill links and preserves foreign instructions", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit node installer "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const codex = join(home, ".codex");
  const instructions = join(codex, "AGENTS.md");
  const skill = join(codex, "skills", "design", "SKILL.md");
  mkdirSync(codex);
  mkdirSync(join(home, "tmp"));
  writeFileSync(instructions, "My instructions\n");
  const env = {
    ...process.env, HOME: home, USERPROFILE: home,
    // The checkout may itself live under the ambient temp dir (sandboxes); the installer rejects temp-dir sources.
    TMPDIR: join(home, "tmp"), TMP: join(home, "tmp"), TEMP: join(home, "tmp"),
    CODEX_HOME: codex, CLAUDE_CONFIG_DIR: join(home, ".claude"),
    FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"), VIBE_HOME: join(home, ".vibe"), KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents"),
    XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data"),
    XDG_STATE_HOME: join(home, "state"),
  };
  const invoke = (...flags: string[]) => spawnSync(process.execPath, [entry, ...flags], { env, encoding: "utf8" });
  const answer = invoke("--status", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--no-auto-update");
  assert.equal(answer.status, 0, answer.stderr);
  assert.equal(JSON.parse(answer.stdout).step, "instructions");
  assert.equal(existsSync(skill), false);

  for (const extra of [["--dry-run"], []]) {
    const flags = ["--tools", "codex", "--plugins", "none", "--delivery", "links", "--no-auto-update", "--instructions", "keep",
      "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit", ...extra];
    const completed = invoke("--status", ...flags);
    assert.equal(completed.status, 0, completed.stderr);
    const replay = JSON.parse(completed.stdout) as { step: string; run_with: string[] };
    assert.equal(replay.step, "done");
    assert.deepEqual(replay.run_with.toSorted(), flags.toSorted());
    const install = invoke(...replay.run_with);
    assert.equal(install.status, 0, install.stdout + install.stderr);
    assert.equal(existsSync(skill), !extra.length);
  }
  assert.equal(readFileSync(instructions, "utf8"), "My instructions\n");
  const uninstall = invoke("--uninstall");
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.equal(existsSync(skill), false);
  assert.equal(readFileSync(instructions, "utf8"), "My instructions\n");
});

test("foreign vault schedule ownership blocks install and uninstall before host changes", (t) => {
  const kit = installerFixture(t);
  putJson(join(kit.state, "dream-schedule.json"), { repo: join(kit.root, "other-checkout"), platform: "linux" });
  const instructions = join(kit.codex, "AGENTS.md");
  mkdirSync(kit.codex, { recursive: true });
  writeFileSync(instructions, "Keep these instructions.\n");
  const flags = ["--tools", "codex", "--plugins", "none", "--delivery", "links", "--instructions", "keep", "--no-auto-update"];
  const install = kit.invoke(...flags);
  assert.equal(install.status, 1);
  assert.match(install.stderr, /scheduled by another Agentkit installation/);
  assert.equal(readFileSync(instructions, "utf8"), "Keep these instructions.\n");
  assert.equal(existsSync(join(kit.codex, "skills", "example")), false);

  const uninstall = kit.invoke("--uninstall");
  assert.equal(uninstall.status, 1);
  assert.match(uninstall.stderr, /scheduled by another Agentkit installation/);
  assert.equal(readFileSync(instructions, "utf8"), "Keep these instructions.\n");
});

test("uninstall rejects a host filter before removing installer-managed integrations", (t) => {
  const kit = installerFixture(t);
  const result = kit.invoke("--uninstall", "--tools", "codex");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--tools cannot be combined with --uninstall/);
  assert.equal(existsSync(join(kit.codex, "skills")), false);
});

test("dream options are rejected before persisting a plugin selection without Obsidian", (t) => {
  const kit = installerFixture(t);
  const args = ["--tools", "codex", "--plugins", "none", "--delivery", "links", "--no-auto-update",
    "--instructions", "keep", "--dream-command", "echo dream"];
  for (const result of [kit.invoke(...args), kit.invoke("--status", ...args)]) {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /Dream options require Vault in at least one selected tool/);
  }
  assert.equal(existsSync(join(kit.state, "plugins.json")), false);
  assert.equal(existsSync(join(kit.state, "delivery.json")), false);

  const valid = kit.invoke("--status", "--tools", "codex", "--plugins", "obsidian", "--delivery", "links",
    "--no-auto-update", "--instructions", "keep", "--dream-command", "echo dream", "--dream-time", "03:00",
    "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit");
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  const replay = JSON.parse(valid.stdout) as { step: string; run_with: string[] };
  assert.equal(replay.step, "done", valid.stdout);
  assert.ok(replay.run_with.includes("--dream-command"));
});

test("guided setup detects the active Freehand profile without the CLI on PATH", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  delete kit.env.FREEHAND_HOME;
  const detected = () => {
    const result = kit.invoke("--status");
    assert.equal(result.status, 0, result.stderr);
    const { options } = JSON.parse(result.stdout) as { options: { value: string; label: string }[] };
    return options.find(({ value }) => value === "freehand")?.label;
  };
  mkdirSync(join(kit.home, ".freehand"));
  assert.equal(detected(), "freehand (detected)");
  kit.env.FREEHAND_HOME = join(kit.root, "custom profile");
  assert.equal(detected(), "freehand");
  mkdirSync(kit.env.FREEHAND_HOME);
  assert.equal(detected(), "freehand (detected)");
});

test("guided setup detects the active Pi profile, including a tilde path, without the CLI on PATH", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  delete kit.env.PI_CODING_AGENT_DIR;
  const detected = () => {
    const result = kit.invoke("--status");
    assert.equal(result.status, 0, result.stderr);
    const { options } = JSON.parse(result.stdout) as { options: { value: string; label: string }[] };
    return options.find(({ value }) => value === "pi")?.label;
  };
  assert.equal(detected(), "pi");
  mkdirSync(join(kit.home, ".pi", "agent"), { recursive: true });
  assert.equal(detected(), "pi (detected)");
  kit.env.PI_CODING_AGENT_DIR = "~/other pi";
  assert.equal(detected(), "pi");
  mkdirSync(join(kit.home, "other pi"));
  assert.equal(detected(), "pi (detected)");
});

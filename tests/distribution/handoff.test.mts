import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const stager = join(checkout, ".typescript-build", "src", "distribution", "stage-plugin.mjs");

test("replacing the package at its installed path preserves skill links and saved choices", (t) => {
  const workspace = mkdtempSync(join(tmpdir(), "agentkit package handoff "));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const candidate = join(workspace, "operational release");
  const installation = join(workspace, "installed Agentkit");
  const legacy = join(workspace, "legacy backup");
  const home = join(workspace, "home");
  const codex = join(home, ".codex");
  const instructions = join(codex, "AGENTS.md");
  mkdirSync(codex, { recursive: true });
  writeFileSync(instructions, "Personal instructions\n");

  const staged = spawnSync(process.execPath, [stager, candidate], { cwd: checkout, encoding: "utf8" });
  assert.equal(staged.status, 0, staged.stderr || staged.error?.message);
  cpSync(candidate, installation, { recursive: true });
  mkdirSync(join(installation, "src"));
  writeFileSync(join(installation, "src", "local.txt"), "Development file\n");
  const skillFile = join("skills", "writing", "SKILL.md");
  const stagedSkill = readFileSync(join(candidate, skillFile), "utf8");
  writeFileSync(join(installation, skillFile), "Legacy skill\n");

  const state = join(home, "state");
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: codex,
    CLAUDE_CONFIG_DIR: join(home, ".claude"),
    KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents"),
    XDG_CONFIG_HOME: join(home, "config"),
    XDG_DATA_HOME: join(home, "data"),
    XDG_STATE_HOME: state,
  };
  const install = (cwd: string, ...args: string[]) => spawnSync(
    process.execPath, ["hooks/runtime/install.mjs", "--tools", "codex", ...args],
    { cwd, env, encoding: "utf8" },
  );
  const first = install(installation, "--delivery", "links", "--plugins", "none", "--instructions", "keep");
  assert.equal(first.status, 0, first.stderr || first.error?.message);
  const link = join(home, ".agents", "skills", "writing");
  const originalTarget = readlinkSync(link);
  assert.equal(readFileSync(join(link, "SKILL.md"), "utf8"), "Legacy skill\n");
  const savedOptions = ["delivery.json", "plugins.json", "instructions.json"].map((filename) => {
    const path = join(state, "agentkit", filename);
    return { path, contents: readFileSync(path) };
  });

  const separateRoot = install(candidate, "--dry-run");
  assert.equal(separateRoot.status, 1, separateRoot.stderr || separateRoot.error?.message);
  assert.match(separateRoot.stdout + separateRoot.stderr, /Refusing to replace existing content/);
  assert.equal(readlinkSync(link), originalTarget);

  renameSync(installation, legacy);
  renameSync(candidate, installation);
  const replaced = install(installation);
  assert.equal(replaced.status, 0, replaced.stderr || replaced.error?.message);
  assert.equal(readlinkSync(link), originalTarget);
  assert.equal(readFileSync(join(link, "SKILL.md"), "utf8"), stagedSkill);
  for (const { path, contents } of savedOptions) {
    assert.deepEqual(readFileSync(path), contents);
  }
  assert.equal(readFileSync(instructions, "utf8"), "Personal instructions\n");
  assert.ok(existsSync(join(legacy, "src", "local.txt")));
  assert.ok(!existsSync(join(installation, "src")));
});

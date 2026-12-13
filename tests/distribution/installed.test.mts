import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const stager = join(checkout, "src", "distribution", "stage-plugin.mts");

test("a release extracted directly into .agentkit supplies skill links without the development checkout", (t) => {
  const workspace = mkdtempSync(join(tmpdir(), "agentkit package install "));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const packageRoot = join(workspace, "agentkit");
  const userDir = join(workspace, "home");
  const payload = join(userDir, ".agentkit");
  const codexDir = join(userDir, ".codex");
  const rules = join(codexDir, "AGENTS.md");
  mkdirSync(codexDir, { recursive: true });
  writeFileSync(rules, "Personal instructions\n");

  const staged = spawnSync(process.execPath, [stager, packageRoot], { cwd: checkout, encoding: "utf8" });
  assert.equal(staged.status, 0, staged.stderr || staged.error?.message);
  // A relative archive name: GNU tar reads "C:\..." as a remote host.
  const tar = process.platform === "win32" ? "tar.exe" : "tar";
  const packed = spawnSync(tar, ["-czf", "agentkit.tar.gz", "agentkit"], { cwd: workspace, encoding: "utf8" });
  assert.equal(packed.status, 0, packed.stderr || packed.error?.message);
  rmSync(packageRoot, { recursive: true });
  mkdirSync(payload);
  const extracted = spawnSync(tar, ["-xzf", "agentkit.tar.gz", "--strip-components", "1", "-C", payload], { cwd: workspace, encoding: "utf8" });
  assert.equal(extracted.status, 0, extracted.stderr || extracted.error?.message);
  const env = {
    ...process.env,
    HOME: userDir,
    USERPROFILE: userDir,
    CODEX_HOME: codexDir,
    CLAUDE_CONFIG_DIR: join(userDir, ".claude"),
    FREEHAND_HOME: join(userDir, ".freehand"), PI_CODING_AGENT_DIR: join(userDir, ".pi", "agent"), VIBE_HOME: join(userDir, ".vibe"),
    KIRO_AGENT_CONFIG_DIR: join(userDir, ".kiro", "agents"),
    XDG_CONFIG_HOME: join(userDir, "config"),
    XDG_DATA_HOME: join(userDir, "data"),
    XDG_STATE_HOME: join(userDir, "state"),
  };
  const preview = spawnSync(process.execPath, [
    "hooks/runtime/install.mjs",
    "--status", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--instructions", "keep",
    "--no-auto-update", "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit",
  ], { cwd: payload, env: { ...env, PATH: "" }, encoding: "utf8" });
  assert.equal(preview.status, 0, preview.stderr || preview.error?.message);
  const { step, run_with: flags } = JSON.parse(preview.stdout);
  assert.equal(step, "done");
  assert.ok(!existsSync(join(codexDir, "skills")));
  const result = spawnSync(process.execPath, ["hooks/runtime/install.mjs", ...flags], {
    cwd: payload, env, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.doesNotMatch(result.stdout, /make update/);

  const copied = join(codexDir, "skills", "writing");
  assert.equal(readFileSync(join(copied, "SKILL.md"), "utf8"), readFileSync(join(payload, "skills", "writing", "SKILL.md"), "utf8"));
  assert.ok(existsSync(join(copied, "scripts", "prose", "unslop_lint.mjs")));
  assert.ok(!existsSync(join(copied, "scripts", "prose", "test_unslop_lint.mjs")));
  const generators = join(codexDir, "skills", "repo-ops", "scripts");
  assert.ok(existsSync(join(generators, "render-template.mjs")));
  assert.ok(!existsSync(join(generators, "render-template.mts")));
  assert.equal(readFileSync(rules, "utf8"), "Personal instructions\n");

  const uninstall = spawnSync(process.execPath, ["hooks/runtime/install.mjs", "--uninstall"], {
    cwd: payload, env, encoding: "utf8",
  });
  assert.equal(uninstall.status, 0, uninstall.stderr || uninstall.error?.message);
  assert.ok(!existsSync(copied));
  assert.equal(readFileSync(rules, "utf8"), "Personal instructions\n");
});

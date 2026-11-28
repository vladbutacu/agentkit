import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const stager = join(checkout, ".typescript-build", "src", "distribution", "stage-plugin.mjs");

test("the installed package supplies skill links without the development checkout", (t) => {
  const workspace = mkdtempSync(join(tmpdir(), "agentkit package install "));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const payload = join(workspace, "payload");
  const userDir = join(workspace, "home");
  const codexDir = join(userDir, ".codex");
  const rules = join(codexDir, "AGENTS.md");
  mkdirSync(codexDir, { recursive: true });
  writeFileSync(rules, "Personal instructions\n");

  const staged = spawnSync(process.execPath, [stager, payload], { cwd: checkout, encoding: "utf8" });
  assert.equal(staged.status, 0, staged.stderr || staged.error?.message);
  const env = {
    ...process.env,
    HOME: userDir,
    USERPROFILE: userDir,
    CODEX_HOME: codexDir,
    CLAUDE_CONFIG_DIR: join(userDir, ".claude"),
    KIRO_AGENT_CONFIG_DIR: join(userDir, ".kiro", "agents"),
    XDG_CONFIG_HOME: join(userDir, "config"),
    XDG_DATA_HOME: join(userDir, "data"),
    XDG_STATE_HOME: join(userDir, "state"),
  };
  const result = spawnSync(process.execPath, [
    "hooks/runtime/install.mjs",
    "--tools", "codex", "--delivery", "links", "--plugins", "none", "--instructions", "keep",
  ], { cwd: payload, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.doesNotMatch(result.stdout, /make update/);

  const copied = join(userDir, ".agents", "skills", "writing");
  assert.equal(readFileSync(join(copied, "SKILL.md"), "utf8"), readFileSync(join(payload, "skills", "writing", "SKILL.md"), "utf8"));
  assert.ok(existsSync(join(copied, "scripts", "prose", "unslop_lint.mjs")));
  assert.ok(!existsSync(join(copied, "scripts", "prose", "test_unslop_lint.mjs")));
  const generators = join(userDir, ".agents", "skills", "repo-ops", "scripts");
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

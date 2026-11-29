import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../hooks/runtime/install.mjs", import.meta.url));

test("the Node installer drives its status wizard, installs skill links and preserves foreign instructions", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit node installer "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const codex = join(home, ".codex");
  const instructions = join(codex, "AGENTS.md");
  const skill = join(codex, "skills", "design", "SKILL.md");
  mkdirSync(codex);
  writeFileSync(instructions, "My instructions\n");
  const env = {
    ...process.env, HOME: home, USERPROFILE: home,
    CODEX_HOME: codex, CLAUDE_CONFIG_DIR: join(home, ".claude"),
    KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents"),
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

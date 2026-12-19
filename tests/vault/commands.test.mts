import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The authored source counts toward coverage; the generated bundle is what an installation runs.
for (const extension of ["mts", "mjs"]) test(`installed prune and dream commands (${extension}) read the configured vault and preserve the state contract`, (t) => {
  const scripts = fileURLToPath(new URL(extension === "mts" ? "../../features/obsidian/scripts/" : "../../dist/features/obsidian/scripts/", import.meta.url));
  const home = mkdtempSync(join(tmpdir(), "agentkit vault "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const vault = join(home, "knowledge");
  mkdirSync(join(vault, ".obsidian"), { recursive: true });
  mkdirSync(join(vault, "10 Notes"));
  writeFileSync(join(vault, "AGENTS.md"), "# Rules\n");
  writeFileSync(join(vault, "10 Notes", "Old.md"), "---\nupdated: 2000-01-01\n---\nOld\n");
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: join(home, "state"), XDG_CONFIG_HOME: join(home, "config"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex") };
  const init = spawnSync("git", ["init", "-q", vault], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  const invoke = (file: string, ...args: string[]) => spawnSync(process.execPath, [join(scripts, file), ...args], { env, encoding: "utf8" });
  const scan = invoke(`vault-prune.${extension}`, "candidates");
  assert.equal(scan.status, 0, scan.stderr);
  assert.deepEqual(JSON.parse(scan.stdout).map((note: { note: string }) => note.note), ["Old"]);
  assert.equal(invoke(`vault-prune.${extension}`, "--unknown-option").status, 2);
  symlinkSync("Home.md", join(vault, "Home.md"));
  const failedScan = invoke(`vault-prune.${extension}`, "candidates");
  assert.equal(failedScan.status, 1);
  assert.match(failedScan.stderr, /too many levels of symbolic links|ELOOP/i);
  const prepared = invoke(`vault-dream.${extension}`, "prepare");
  assert.equal(prepared.status, 0, prepared.stderr);
  const worktree = JSON.parse(prepared.stdout).vault;
  assert.notEqual(worktree, vault);
  assert.equal(readFileSync(join(worktree, "AGENTS.md"), "utf8"), "# Rules\n");
  assert.equal(JSON.parse(prepared.stdout).digest, null);
  const finish = invoke(`vault-dream.${extension}`, "finish");
  assert.equal(finish.status, 0, finish.stderr);
  const state = JSON.parse(readFileSync(join(home, "state", "agentkit", "vault", "dream-state.json"), "utf8"));
  assert.equal(typeof state.last_run, "number");
  assert.ok(!("dirty" in state));
});

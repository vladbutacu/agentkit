import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { InstallerFiles } from "../../src/installer/files.mts";
import { syncKiroAgent } from "../../src/installer/hosts/kiro/settings.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { removeVaultHooks } from "../../src/installer/vault-wiring.mts";

function fixture(root: string) {
  const home = join(root, "home");
  const repo = join(root, "repo");
  const state = join(root, "state");
  const data = join(root, "data");
  const paths = {
    ...installPaths(repo), home, state, data,
    tools: { ...installPaths(repo).tools, cursor: join(home, ".cursor"), "kiro-cli": join(home, ".kiro") },
  };
  const files = new InstallerFiles(home, repo, state, data);
  mkdirSync(paths.tools.cursor, { recursive: true });
  mkdirSync(paths.tools["kiro-cli"], { recursive: true });
  return { files, paths, repo };
}

test("vault cleanup refuses a symlinked Cursor hook file before reading its target", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit cursor vault cleanup "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { files, paths, repo } = fixture(root);
  const target = join(root, "personal-hooks.json");
  const original = JSON.stringify({ hooks: { SessionStart: [{ command: `python ${join(repo, "features/obsidian/scripts/vault_hook.py")}` }] } });
  writeFileSync(target, original);
  symlinkSync(target, join(paths.tools.cursor, "hooks.json"));

  assert.throws(() => removeVaultHooks(files, paths), /symlinked native configuration/);
  assert.equal(readFileSync(target, "utf8"), original);
});

test("Kiro agent cleanup rejects a default agents directory that escapes the host root", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit kiro agent cleanup "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { files, paths, repo } = fixture(root);
  const previous = process.env.KIRO_AGENT_CONFIG_DIR;
  delete process.env.KIRO_AGENT_CONFIG_DIR;
  t.after(() => { if (previous === undefined) delete process.env.KIRO_AGENT_CONFIG_DIR; else process.env.KIRO_AGENT_CONFIG_DIR = previous; });
  const outside = join(root, "outside-agents");
  mkdirSync(outside);
  writeFileSync(join(outside, "agentkit.json"), JSON.stringify({
    name: "agentkit", resources: [`file://${repo}/AGENTS.md`],
  }));
  symlinkSync(outside, join(paths.tools["kiro-cli"], "agents"), "dir");

  assert.throws(() => syncKiroAgent(files, paths, true), /escapes its configured root/);
  assert.equal(readFileSync(join(outside, "agentkit.json"), "utf8"), JSON.stringify({
    name: "agentkit", resources: [`file://${repo}/AGENTS.md`],
  }));
});

test("vault cleanup rejects a legacy hook path reached through a directory symlink", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit vault nested link "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { files, paths } = fixture(root);
  const legacy = join(paths.data, "hooks");
  const outside = join(root, "outside");
  mkdirSync(legacy, { recursive: true });
  mkdirSync(outside);
  const externalHook = join(outside, "vault-remove.sh");
  writeFileSync(externalHook, "keep me\n");
  symlinkSync(outside, join(legacy, "nested"), "dir");
  const config = join(paths.tools.cursor, "hooks.json");
  const original = JSON.stringify({ hooks: { SessionStart: [{ command: `"${join(legacy, "nested", "vault-remove.sh")}"` }] } });
  writeFileSync(config, original);

  assert.throws(() => removeVaultHooks(files, paths), /escapes its configured root/);
  assert.equal(readFileSync(config, "utf8"), original);
  assert.equal(existsSync(externalHook), true);
});

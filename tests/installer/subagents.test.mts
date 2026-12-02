import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parseAgent, renderAgent, syncAgents } from "../../src/installer/subagents.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import { installPaths } from "../../src/installer/paths.mts";

const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");

test("agent sync rejects a host agents directory symlink before scanning outside the host root", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit subagents "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const home = join(root, "home");
  const host = join(home, ".codex");
  const external = join(root, "external");
  mkdirSync(join(repo, "agents"), { recursive: true });
  mkdirSync(host, { recursive: true });
  mkdirSync(external);
  writeFileSync(join(repo, "agents", "reviewer.md"), "---\nname: reviewer\ndescription: Review code\n---\nInspect changes.\n");
  const outsideAgent = join(external, "orphan.toml");
  writeFileSync(outsideAgent, "# agentkit: generated from agents/orphan.md; install replaces this file\n");
  symlinkSync(external, join(host, "agents"), process.platform === "win32" ? "junction" : "dir");
  const paths = installPaths(repo);
  paths.home = home;
  paths.config = join(home, "config");
  paths.tools.codex = host;
  const writer = new InstallerFiles(home, repo, join(home, "state"), join(home, "data"));
  const originalReaddir = fs.readdirSync;
  const callReaddir = originalReaddir as unknown as (...args: unknown[]) => unknown;
  let scannedOutside = false;
  fs.readdirSync = function (...args: unknown[]) {
    if (String(args[0]) === join(host, "agents")) {
      scannedOutside = true;
      throw new Error("read outside host root");
    }
    return Reflect.apply(callReaddir, fs, args);
  } as unknown as typeof fs.readdirSync;
  syncBuiltinESMExports();
  t.after(() => {
    fs.readdirSync = originalReaddir;
    syncBuiltinESMExports();
  });

  assert.throws(() => syncAgents(writer, paths, new Set(["codex"]), {}),
    /outside its configured root|escapes its configured root|Refusing to rewrite symlinked native configuration/);
  assert.equal(scannedOutside, false);
  assert.equal(existsSync(outsideAgent), true);
});

test("the scout receives host web tools and retains its read-only permissions", () => {
  const agent = parseAgent(fileURLToPath(new URL("../../agents/scout.md", import.meta.url)));
  assert.match(renderAgent("claude", agent), /tools: Read, Glob, Grep, WebSearch, WebFetch/);
  assert.match(renderAgent("kiro-cli", agent), /"web_search","web_fetch"/);
  assert.match(renderAgent("cursor", agent), /readonly: true/);
  assert.match(renderAgent("codex", agent), /shell_tool = false/);
  for (const host of ["opencode", "kilo"] as const) {
    assert.match(renderAgent(host, agent), /edit: deny\n  bash: deny/);
  }
});

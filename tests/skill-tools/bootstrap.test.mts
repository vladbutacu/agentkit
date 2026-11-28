import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../skills/repo-ops/scripts/repo-bootstrap/bootstrap.mjs", import.meta.url));

test("check and apply preserve project content and create the configured skill link", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit bootstrap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (command: string, ...args: string[]) => spawnSync(process.execPath,
    [entry, command, "--root", root, ...args], { encoding: "utf8" });
  const withLink = ["--link", ".claude/skills"];
  assert.match(run("check", ...withLink).stdout, /AGENTS\.md is missing/);
  assert.equal(run("check", ...withLink).status, 1);

  writeFileSync(join(root, ".gitignore"), "node_modules/");
  assert.match(run("apply", ...withLink).stdout, /fixed: \.claude\/skills is missing/);
  assert.equal(readFileSync(join(root, "CLAUDE.md"), "utf8").trim(), "@AGENTS.md");
  assert.ok(!existsSync(join(root, "AGENTS.md")));
  assert.equal(realpathSync(join(root, ".claude/skills")), realpathSync(join(root, ".agents/skills")));
  writeFileSync(join(root, "AGENTS.md"), "See AGENTS.local.md");
  assert.equal(run("check", ...withLink).status, 0);
  assert.match(run("apply", ...withLink).stdout, /^layout OK/);
  assert.deepEqual(readFileSync(join(root, ".gitignore"), "utf8").trim().split(/\r?\n/),
    ["node_modules/", "AGENTS.local.md", ".claude/skills"]);
});

test("apply reports foreign content, missing local overrides, and a missing worktree include", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit bootstrap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".claude/skills"), { recursive: true });
  writeFileSync(join(root, "AGENTS.md"), "Project rules");
  writeFileSync(join(root, "CLAUDE.md"), "Project notes");
  writeFileSync(join(root, ".env.local"), "EXAMPLE=unused");
  const output = spawnSync(process.execPath, [entry, "apply", "--root", root, "--link", ".claude/skills"],
    { encoding: "utf8" });
  assert.equal(output.status, 1);
  assert.match(output.stdout, /AGENTS\.md does not mention AGENTS\.local\.md/);
  assert.match(output.stdout, /CLAUDE\.md must contain only/);
  assert.match(output.stdout, /does not point to \.agents\/skills/);
  assert.match(output.stdout, /\.worktreeinclude does not name/);
  assert.equal(readFileSync(join(root, "CLAUDE.md"), "utf8"), "Project notes");
  assert.ok(!existsSync(join(root, ".worktreeinclude")));
  assert.equal(realpathSync(join(root, ".claude/skills")), join(realpathSync(root), ".claude", "skills"));
});

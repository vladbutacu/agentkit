import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../skills/repo-ops/scripts/repo-bootstrap/bootstrap.mts", import.meta.url));

test("layout inspection errors are reported without a stack trace", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit bootstrap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".gitignore"));
  const result = spawnSync(process.execPath, [entry, "check", "--root", root], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^error: /);
  assert.doesNotMatch(result.stderr, /at main|file:/);
});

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

const sources = await import("../../skills/repo-ops/scripts/repo-bootstrap/bootstrap.mts") as
  typeof import("../../skills/repo-ops/scripts/repo-bootstrap/bootstrap.mts");

test("an error prints its message and any other thrown value prints as text", () => {
  assert.equal(sources.messageOf(new Error("boom")), "boom");
  assert.equal(sources.messageOf(7), "7");
});

test("a Windows link is an absolute junction and any other system gets a relative folder link", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit bootstrap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "shared"));
  sources.makeLink(join(root, "shared"), join(root, "a-link"), "win32");
  assert.equal(readlinkSync(join(root, "a-link")), join(root, "shared"));
  mkdirSync(join(root, "deep"));
  sources.makeLink(join(root, "shared"), join(root, "deep", "b-link"), "linux");
  assert.equal(readlinkSync(join(root, "deep", "b-link")), join("..", "shared"));
});

test("the command line explains itself and rejects what it cannot do", () => {
  const usage = "usage: bootstrap.mjs {check,apply} [--root PATH] [--link PATH ...]";
  for (const args of [["-h"], ["--help"], ["check", "-h"], ["apply", "--help"]]) {
    const result = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8" });
    assert.deepEqual([result.status, result.stdout.trim()], [0, usage], args.join(" "));
  }
  for (const args of [[], ["other"], ["--root", "x"]]) {
    const result = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8" });
    assert.deepEqual([result.status, result.stderr.trim()], [2, usage], args.join(" "));
  }
  const unknown = spawnSync(process.execPath, [entry, "check", "--bogus"], { encoding: "utf8" });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option '--bogus'/);
});

test("a check defaults to the current folder and names each layout problem", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit bootstrap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const check = (...args: string[]) => spawnSync(process.execPath, [entry, "check", ...args, "--link", "skills-link"], { cwd: root, encoding: "utf8" });
  writeFileSync(join(root, "AGENTS.md"), "Use AGENTS.local.md");
  writeFileSync(join(root, "CLAUDE.md"), "@AGENTS.md\n");
  mkdirSync(join(root, ".agents/skills"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), "AGENTS.local.md\nskills-link\n");
  writeFileSync(join(root, ".env.local"), "X=1");
  const noInclude = check();
  assert.match(noInclude.stdout, /skills-link is missing/);
  assert.match(noInclude.stdout, /\.env\.local exists but \.worktreeinclude does not name it/);
  writeFileSync(join(root, ".worktreeinclude"), "other\n");
  assert.match(check().stdout, /\.worktreeinclude does not name it/);
  writeFileSync(join(root, ".worktreeinclude"), "other\r\n .env.local \n");
  assert.doesNotMatch(check().stdout, /worktreeinclude/);
  if (process.platform !== "win32") {
    symlinkSync(join(root, "missing-target"), join(root, "skills-link"));
    assert.match(check().stdout, /skills-link exists but does not point to \.agents\/skills/);
    rmSync(join(root, "skills-link"));
    symlinkSync(join(root, "CLAUDE.md"), join(root, "skills-link"));
    assert.match(check().stdout, /skills-link exists but does not point to \.agents\/skills/);
    rmSync(join(root, "skills-link"));
    symlinkSync(join(root, ".agents/skills"), join(root, "skills-link"));
    rmSync(join(root, ".agents"), { recursive: true });
    assert.match(check().stdout, /\.agents\/skills is missing/);
    assert.match(check().stdout, /skills-link exists but does not point to \.agents\/skills/);
  }
});

test("apply appends ignore entries on their own lines and leaves nothing else changed", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit bootstrap "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "AGENTS.md"), "AGENTS.local.md");
  writeFileSync(join(root, ".gitignore"), "dist/\n");
  const result = spawnSync(process.execPath, [entry, "apply", "--root", root], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /fixed: \.gitignore does not list AGENTS\.local\.md/);
  assert.equal(readFileSync(join(root, ".gitignore"), "utf8").replace(/\r/g, ""), "dist/\nAGENTS.local.md\n");
});

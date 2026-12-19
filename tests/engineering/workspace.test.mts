import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";

function fixture(t: TestContext) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "workspace-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (file: string, value: string) => writeFileSync(join(cwd, file), value);
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const run = (script: string, ...args: string[]) => spawnSync(process.execPath, [resolve(script), ...args], { cwd, encoding: "utf8" });
  const check = (...args: string[]) => run("src/engineering/workspace.mts", ...args);
  return { cwd, git, write, run, check };
}

test("activation returns only bounded known markers for relevant skills", t => {
  const { cwd, write, run } = fixture(t);
  const activate = (skill: string) => run("hooks/telemetry/record.mts", "--activate", "a".repeat(64), skill).stdout;
  assert.doesNotMatch(activate("engineering"), /Workspace markers/);
  write("Makefile", "secret");
  write("pnpm-lock.yaml", "secret");
  mkdirSync(join(cwd, "package.json"));
  const text = activate("engineering");
  assert.match(text, /Workspace markers.*Makefile.*pnpm-lock.yaml/);
  assert.doesNotMatch(text.split("Workspace markers")[1]!, /secret|package.json/);
  assert.doesNotMatch(activate("writing"), /Workspace markers/);
});

test("shipping requires a matching checked tree and rejects dirty or detached checkouts", t => {
  const { git, write, check } = fixture(t);
  assert.equal(check("review").status, 1);
  git("init", "-q", "-b", "topic");
  write("a.test.ts", "start");
  git("add", ".");
  const before = check("ship", "main");
  assert.equal(before.status, 0, before.stderr);
  const tree = JSON.parse(before.stdout).tree;
  assert.equal(tree, git("write-tree"));
  assert.equal(check("ship", "topic").status, 1);
  assert.equal(check("ship", "main", tree).status, 1);
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "start");
  assert.equal(check("ship", "main", tree).status, 0);
  assert.equal(check("ship", "main", "bad").status, 1);
  write("untracked", "a");
  write("a.test.ts", "changed");
  assert.equal(check("ship", "main").status, 1);
  assert.deepEqual(JSON.parse(check("review").stdout), { branch: "topic", staged: 0, unstaged: 1, untracked: 1, tests: 1 });
  git("add", ".");
  assert.equal(check("ship", "main", tree).status, 1);
  git("switch", "--detach", "-q");
  assert.equal(check("ship", "main").status, 1);
});

test("verification fingerprints bind the checkout, inputs, files and index", t => {
  const { cwd, write, git, check } = fixture(t);
  git("init", "-q");
  write("a", "initial");
  const evidence = (key: string, context = "make test exit 0") => check("evidence", key, context, "a");
  const key = evidence("record").stdout.trim();
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(evidence(key).status, 0);
  assert.equal(evidence(key, "different").status, 1);
  git("add", "a");
  assert.equal(evidence(key).status, 1);
  const staged = evidence("record").stdout.trim();
  write("a", "different");
  assert.equal(evidence(staged).status, 1);
  assert.equal(check("evidence", "record", "context", "../a").status, 1);
  assert.equal(check("ship").status, 1);
  mkdirSync(join(cwd, "sub"));
  const nested = spawnSync(process.execPath, [resolve("src/engineering/workspace.mts"), "evidence", "record", "context", "a"],
    { cwd: join(cwd, "sub"), encoding: "utf8" });
  assert.match(nested.stderr, /checkout root/);
});

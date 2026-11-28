import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../skills/capabilities/scripts/registry/capability.mjs", import.meta.url));

function fixture(t: { after(callback: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), "agentkit capabilities "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (...args: string[]) => spawnSync(process.execPath, [entry, "--root", root, ...args], { encoding: "utf8" });
  function add(name: string, { status = "candidate", effects = "read-only", command = "", body = "" } = {}) {
    const folder = join(root, ".agents", "skills", name);
    mkdirSync(folder, { recursive: true });
    const file = join(folder, "SKILL.md");
    writeFileSync(file, `---\nname: ${name}\ndescription: >-\n  Fixture description\n  with folded lines\nstatus: ${status}\nside-effects: ${effects}\n${command ? `test-command: ${command}\n` : ""}---\n${body}`);
    return { file, folder };
  }
  return { root, run, add };
}

test("lists, finds and inspects capabilities while hiding deprecated entries", (t) => {
  const { run, add } = fixture(t);
  add("current", { status: "verified" });
  add("old", { status: "deprecated" });
  const { file } = add("mismatch");
  writeFileSync(file, readFileSync(file, "utf8").replace("name: mismatch", "name: other"));
  assert.match(run("list").stdout, /current/);
  assert.doesNotMatch(run("list").stdout, /\bold\b/);
  assert.match(run("list", "--all").stdout, /\bold\b/);
  assert.match(run("find", "FOLDED").stdout, /current/);
  assert.doesNotMatch(run("find", "FOLDED").stdout, /\bold\b/);
  assert.equal(run("inspect", "mismatch").status, 1);
  assert.match(run("inspect", "mismatch").stdout, /does not match folder/);
  assert.match(run("report").stdout, /candidate: 1  verified: 1  deprecated: 1/);
});

test("promotion requires review, rejects secret-looking content, and preserves other bytes", (t) => {
  const { run, add } = fixture(t);
  const command = `"${process.execPath}" -e "process.exit(0)"`;
  const fixed = add("deploy", { effects: "beyond-repo", command, body: "body\r\n" });
  const before = readFileSync(fixed.file, "utf8");
  assert.match(run("promote", "deploy").stdout, /needs the user's --reviewed/);
  assert.equal(run("promote", "deploy", "--reviewed").status, 0);
  assert.equal(readFileSync(fixed.file, "utf8"), before.replace("status: candidate", "status: verified"));
  assert.equal(run("promote", "deploy", "--reviewed").status, 1);
  assert.equal(run("disable", "deploy").status, 0);
  assert.doesNotMatch(run("find", "deploy").stdout, /deploy/);

  add("secret", { command, body: ["AKIA", "IOSFODNN7EXAMPLE"].join("") });
  assert.match(run("promote", "secret").stdout, /secret-looking material/);
});

test("test commands do not invoke a shell and failed or absent tests block promotion", (t) => {
  const { run, add } = fixture(t);
  add("missing");
  assert.match(run("test", "missing").stdout, /no tests under tests\//);
  assert.equal(run("promote", "missing").status, 1);
  const bad = add("broken", { command: `"${process.execPath}" -e "process.exit(3)"` });
  assert.match(run("promote", "broken").stdout, /promotion blocked, exit 3/);
  assert.match(readFileSync(bad.file, "utf8"), /status: candidate/);
  add("quoted", { command: `"${process.execPath}" -e "if (process.argv[1] !== 'quoted value') process.exit(1)" "quoted value"` });
  assert.equal(run("test", "quoted").status, 0);
});

test("the default invokes unittest for a project's Python suite", (t) => {
  const { root, add } = fixture(t);
  const { folder } = add("legacy");
  const tests = join(folder, "tests");
  mkdirSync(tests);
  writeFileSync(join(tests, "test_legacy.py"), "# The fixture verifies the external invocation.\n");
  const preload = `data:text/javascript,${encodeURIComponent(`
    import assert from "node:assert/strict";
    import childProcess from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    childProcess.spawnSync = (program, args) => {
      assert.equal(program, process.platform === "win32" ? "python" : "python3");
      assert.deepEqual(args, ["-m", "unittest", "discover", "-s", ${JSON.stringify(tests)}, "-p", "test_*.py"]);
      return { status: 0, stdout: "OK\\n", stderr: "" };
    };
    syncBuiltinESMExports();
  `)}`;
  const env = { ...process.env };
  delete env.PYTHON;
  const result = spawnSync(process.execPath, ["--import", preload, entry, "--root", root, "promote", "legacy"],
    { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /legacy: verified \(OK\)/);
});

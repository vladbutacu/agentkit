import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { splitCommand } from "../../hooks/runtime/process.mts";

const entry = fileURLToPath(new URL("../../skills/capabilities/scripts/registry/capability.mts", import.meta.url));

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

test("registry parser failures use usage status while runtime failures remain errors", (t) => {
  const { run } = fixture(t);
  const parsed = run("list", "--unknown");
  assert.equal(parsed.status, 2);
  assert.match(parsed.stderr, /unknown option/i);
  assert.match(parsed.stderr, /--unknown/);
  const invalidCombination = run("list", "--reviewed");
  assert.equal(invalidCombination.status, 2);
  assert.match(invalidCombination.stderr, /usage:/i);
  assert.equal(run("unknown").status, 2);
  assert.equal(run("inspect", "missing").status, 1);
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
  const secretOutput = run("promote", "secret").stdout;
  assert.match(secretOutput, /remove the detected material from candidate files before promoting/);
  assert.doesNotMatch(secretOutput, /secret:/i);
});

test("promotion fails before changing status when a selected file cannot be decoded", (t) => {
  const { run, add } = fixture(t);
  const candidate = add("unreadable", { command: `"${process.execPath}" -e "process.exit(0)"` });
  const before = readFileSync(candidate.file);
  const selectedFile = join(candidate.folder, "notes.txt");
  writeFileSync(selectedFile, Buffer.from([0xc3, 0x28]));

  const result = run("promote", "unreadable");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Could not scan capability file/);
  assert.ok(result.stderr.includes(selectedFile), result.stderr);
  assert.deepEqual(readFileSync(candidate.file), before);
});

test("test commands do not invoke a shell and failed or absent tests block promotion", (t) => {
  const { run, add } = fixture(t);
  add("missing");
  assert.match(run("test", "missing").stdout, /no tests under tests\//);
  assert.equal(run("promote", "missing").status, 1);
  const bad = add("broken", { command: `"${process.execPath}" -e "process.exit(3)"` });
  assert.match(run("promote", "broken").stdout, /promotion blocked, failed \(exit 3\)/);
  assert.match(readFileSync(bad.file, "utf8"), /status: candidate/);
  add("quoted", { command: `"${process.execPath}" -e "if (process.argv[1] !== 'quoted value') process.exit(1)" "quoted value"` });
  assert.equal(run("test", "quoted").status, 0);
});

test("capability test output never reaches the CLI when test commands print secrets", (t) => {
  const { run, add } = fixture(t);
  const command = `"${process.execPath}" -e "console.log(process.env.AGENTKIT_TEST_SENTINEL)"`;
  const { file } = add("quiet-output", { effects: "beyond-repo", command });
  const sentinel = "synthetic-output-secret-93d0f4";
  const previous = process.env.AGENTKIT_TEST_SENTINEL;
  process.env.AGENTKIT_TEST_SENTINEL = sentinel;
  try {
    const tested = run("test", "quiet-output");
    assert.equal(tested.status, 0);
    assert.doesNotMatch(tested.stdout + tested.stderr, new RegExp(sentinel));
    const promoted = run("promote", "quiet-output", "--reviewed");
    assert.equal(promoted.status, 0);
    assert.doesNotMatch(promoted.stdout + promoted.stderr, new RegExp(sentinel));
    assert.match(readFileSync(file, "utf8"), /status: verified/);
  } finally {
    if (previous === undefined) delete process.env.AGENTKIT_TEST_SENTINEL;
    else process.env.AGENTKIT_TEST_SENTINEL = previous;
  }
});

test("capability and runtime commands share quote concatenation on each platform", () => {
  for (const windows of [false, true]) {
    assert.deepEqual(splitCommand('"ab"cd "two words"', windows), ["abcd", "two words"]);
    assert.deepEqual(splitCommand('runner --label="two words"', windows), ["runner", "--label=two words"]);
    assert.deepEqual(splitCommand('runner "--label=two words"', windows), ["runner", "--label=two words"]);
  }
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
  assert.match(result.stdout, /legacy: verified \(passed\)/);
});

const sources = await import("../../skills/capabilities/scripts/registry/capability.mts") as
  typeof import("../../skills/capabilities/scripts/registry/capability.mts");

test("an error prints its message and any other thrown value prints as text", () => {
  assert.equal(sources.messageOf(new Error("boom")), "boom");
  assert.equal(sources.messageOf(7), "7");
});

test("the Python program comes from PYTHON, or from the platform's usual name", () => {
  assert.equal(sources.pythonProgram({ PYTHON: "py311" }, "linux"), "py311");
  assert.equal(sources.pythonProgram({}, "win32"), "python");
  assert.equal(sources.pythonProgram({}, "linux"), "python3");
  assert.equal(sources.pythonProgram(), process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3"));
});

test("a folder without SKILL.md or with bad frontmatter is listed with its problems", (t) => {
  const { root, run, add } = fixture(t);
  mkdirSync(join(root, ".agents", "skills", "bare"), { recursive: true });
  writeFileSync(join(root, ".agents", "skills", "stray-file"), "not a folder");
  const bad = add("sloppy", { status: "wrong", effects: "everywhere" });
  writeFileSync(bad.file, readFileSync(bad.file, "utf8").replace(/^name: .*\n/m, "").replace(/^description:[\s\S]*?(?=status:)/m, ""));
  assert.match(run("list").stdout, /^! /m);
  const bare = run("inspect", "bare");
  assert.equal(bare.status, 1);
  assert.match(bare.stdout, /problem:\s+no SKILL\.md/);
  const sloppy = run("inspect", "sloppy");
  assert.equal(sloppy.status, 1);
  for (const problem of ["frontmatter has no name", "frontmatter has no description",
    "status 'wrong' is not one of ('candidate', 'verified', 'deprecated')",
    "side-effects 'everywhere' is not one of ('read-only', 'repo-write', 'beyond-repo')"]) {
    assert.ok(sloppy.stdout.includes(problem), problem);
  }
  const none = add("blank", { effects: "" });
  writeFileSync(none.file, readFileSync(none.file, "utf8").replace(/^side-effects:.*\n/m, ""));
  assert.match(run("inspect", "blank").stdout, /frontmatter has no side-effects/);
  assert.match(run("report").stdout, /with problems: 3/);
});

test("frontmatter without a closing line or without colons is read as far as it goes", (t) => {
  const { run, add } = fixture(t);
  const open = add("open");
  writeFileSync(open.file, "---\nname: open\nno colon here\ndescription: d\n  extra words\nstatus: candidate\nside-effects: read-only\n");
  assert.equal(run("inspect", "open").status, 0);
  const plain = add("plain");
  writeFileSync(plain.file, "No frontmatter at all\n");
  assert.match(run("inspect", "plain").stdout, /frontmatter has no name/);
});

test("a name outside the registry or a command without its name is a usage error", (t) => {
  const { run } = fixture(t);
  const usage = "usage: capability.mjs [--root PATH] {list,find,inspect,test,promote,disable,report}";
  assert.deepEqual([run("--help").status, run("--help").stdout.trim()], [0, usage]);
  for (const args of [[], ["list", "extra"], ["find"], ["report", "name"], ["inspect"], ["test"], ["--all", "find", "x"],
    ["list", "a", "b"], ["promote", "--reviewed", "a", "b"], ["inspect", "x", "y"], ["--all", "report"], ["--reviewed", "test", "x"]]) {
    const result = run(...args);
    assert.deepEqual([result.status, result.stderr.trim()], [2, usage], args.join(" "));
  }
  for (const name of [".", "..", "a/b", "a\\b", "absent"]) {
    const result = run("inspect", name);
    assert.deepEqual([result.status, result.stderr.trim()], [1, `no capability named ${name}`], name);
  }
});

test("find matches names and descriptions, and report names capabilities without tests", (t) => {
  const { run, add } = fixture(t);
  add("alpha", { status: "verified" });
  add("beta", { status: "verified", command: `"${process.execPath}" -e "0"` });
  add("old", { status: "deprecated" });
  assert.match(run("find", "ALP").stdout, /^ {1}\s*alpha\s+verified\s+read-only\s+>- Fixture description with folded lines/m);
  assert.doesNotMatch(run("find", "alp").stdout, /beta/);
  assert.match(run("find", "folded").stdout, /beta/);
  assert.equal(run("find", "no-such-thing").stdout, "");
  assert.match(run("find", "old", "--all").stderr, /usage/);
  assert.match(run("report").stdout, /capabilities: 3 {2}candidate: 0 {2}verified: 2 {2}deprecated: 1\nwithout tests: alpha\n/);
});

test("an empty registry lists nothing and reports zero", (t) => {
  const { run } = fixture(t);
  assert.equal(run("list").stdout, "");
  assert.match(run("report").stdout, /capabilities: 0/);
});

test("disable keeps a deprecated capability as it is, and refuses one without a status line", (t) => {
  const { run, add } = fixture(t);
  const old = add("old", { status: "deprecated" });
  const before = readFileSync(old.file, "utf8");
  assert.equal(run("disable", "old").status, 0);
  assert.equal(readFileSync(old.file, "utf8"), before);
  const nostatus = add("nostatus");
  writeFileSync(nostatus.file, readFileSync(nostatus.file, "utf8").replace(/^status:.*\n/m, ""));
  const refused = run("disable", "nostatus");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /no status field in .*SKILL\.md/);
});

test("promotion refuses non-candidates and candidates with problems, and a failing suite is explained", (t) => {
  const { root, run, add } = fixture(t);
  add("done", { status: "verified" });
  assert.match(run("promote", "done").stdout, /done: only candidates promote, this one is verified/);
  const flawed = add("flawed", { effects: "everywhere" });
  assert.match(run("promote", "flawed").stdout, /flawed: side-effects 'everywhere' is not one of/);
  assert.match(readFileSync(flawed.file, "utf8"), /status: candidate/);
  add("ghost", { command: "no-such-program-for-agentkit-tests" });
  assert.match(run("test", "ghost").stdout, /ghost: could not start test command \(ENOENT\)/);
  assert.equal(run("test", "ghost").status, 1);
  add("empty", { command: '""' });
  assert.match(run("test", "empty").stdout, /empty: empty test-command/);
  if (process.platform !== "win32") {
    add("killed", { command: `"${process.execPath}" -e "process.kill(process.pid, 'SIGTERM')"` });
    assert.match(run("test", "killed").stdout, /killed: failed \(signal SIGTERM\)/);
  }
  const python = add("pytests");
  mkdirSync(join(python.folder, "tests"));
  writeFileSync(join(python.folder, "tests", "test_x.py"), "");
  const env = { ...process.env, PYTHON: process.execPath };
  const result = spawnSync(process.execPath, [entry, "--root", root, "test", "pytests"], { encoding: "utf8", env });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /pytests: failed \(exit \d+\)/);
});

test("binary files are not scanned for secrets, and directories inside a candidate are walked", (t) => {
  const { run, add } = fixture(t);
  const candidate = add("assets", { command: `"${process.execPath}" -e "0"` });
  writeFileSync(join(candidate.folder, "logo.PNG"), Buffer.from([0xff, 0xfe, 0xfd]));
  mkdirSync(join(candidate.folder, "nested"));
  writeFileSync(join(candidate.folder, "nested", "notes.txt"), "harmless\n");
  const promoted = run("promote", "assets");
  assert.equal(promoted.status, 0, promoted.stderr);
  assert.match(promoted.stdout, /assets: verified \(passed\)/);
});

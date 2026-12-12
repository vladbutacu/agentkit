import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULT_RUNS, failingFiles, main, parseRuns, repeatTests } from "../../src/distribution/test-repeat.mts";

const repo = new URL("../../", import.meta.url);

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit-repeat-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

// A test file that counts its own runs in a file next to it and fails on the run named by FAIL_ON.
function fixture(root: string, name: string): string {
  const path = join(root, name);
  writeFileSync(path, `import { test } from "node:test";
import { appendFileSync, readFileSync } from "node:fs";
const counter = ${JSON.stringify(join(root, `${name}.count`))};
test("counts runs", () => {
  appendFileSync(counter, "x");
  if (readFileSync(counter, "utf8").length === Number(process.env.FAIL_ON)) throw new Error("fixture failed on purpose");
});
`);
  return path;
}

const count = (root: string, name: string): number => readFileSync(join(root, `${name}.count`), "utf8").length;

test("a test that fails on run 3 is reported as run 3 and stops the repeat", (t) => {
  const root = tempRoot(t);
  const file = fixture(root, "third.test.mjs");
  const failure = repeatTests([file], { runs: 5, env: { ...process.env, FAIL_ON: "3" } });
  assert.equal(failure?.file, file);
  assert.equal(failure?.run, 3);
  assert.equal(failure?.runs, 5);
  assert.match(failure?.output ?? "", /fixture failed on purpose/);
  assert.equal(count(root, "third.test.mjs"), 3);
});

test("a passing file runs every time and reports no failure", (t) => {
  const root = tempRoot(t);
  const file = fixture(root, "steady.test.mjs");
  assert.equal(repeatTests([file], { runs: 4, env: { ...process.env, FAIL_ON: "0" } }), undefined);
  assert.equal(count(root, "steady.test.mjs"), 4);
});

test("files repeat together and a failure names only the file that failed", (t) => {
  const root = tempRoot(t);
  const steady = fixture(root, "together-steady.test.mjs");
  const flaky = join(root, "together-flaky.test.mjs");
  writeFileSync(flaky, `import { test } from "node:test";
import { appendFileSync, readFileSync } from "node:fs";
const counter = ${JSON.stringify(`${flaky}.count`)};
test("fails on run 2", () => { appendFileSync(counter, "x"); if (readFileSync(counter, "utf8").length === 2) throw new Error("second run"); });
`);
  const failure = repeatTests([steady, flaky], { runs: 5, env: { ...process.env, FAIL_ON: "0" } });
  assert.equal(failure?.run, 2);
  assert.equal(failure?.file, flaky);
  assert.equal(count(root, "together-steady.test.mjs"), 2, "both files ran in each round");
  assert.deepEqual(failingFiles("test at tests/a.test.mts:3:1\n", ["tests/a.test.mts", "tests/b.test.mts"], "/repo"), ["tests/a.test.mts"]);
  assert.deepEqual(failingFiles("no runner listing\n", ["./tests/a.test.mts"]), []);
});

test("a command that cannot start is a failure on run 1", () => {
  const failure = repeatTests(["x.test.mjs"], { runs: 2, command: ["agentkit-no-such-command"] });
  assert.equal(failure?.run, 1);
  assert.match(failure?.output ?? "", /ENOENT/);
});

test("the run count defaults to twenty and rejects anything but a positive whole number", () => {
  assert.equal(DEFAULT_RUNS, 20);
  assert.equal(parseRuns(undefined), 20);
  assert.equal(parseRuns("7"), 7);
  for (const bad of ["0", "-1", "2.5", "many", ""]) assert.throws(() => parseRuns(bad), /positive whole number/);
});

test("the command line passes with no files, fails by name, and rejects unknown options", (t) => {
  const root = tempRoot(t);
  const quiet = (run: () => number): number => {
    const log = console.log, error = console.error;
    console.log = () => undefined; console.error = () => undefined;
    try { return run(); } finally { console.log = log; console.error = error; }
  };
  assert.equal(quiet(() => main([], root)), 0);
  const file = fixture(root, "cli.test.mjs");
  process.env.FAIL_ON = "2";
  t.after(() => { delete process.env.FAIL_ON; });
  assert.equal(quiet(() => main(["--runs", "3", file], root)), 1);
  assert.equal(count(root, "cli.test.mjs"), 2);
  assert.throws(() => main(["--nope"], root), /unknown option/);
  process.env.FAIL_ON = "0";
  assert.equal(quiet(() => main(["--runs", "2", fixture(root, "green.test.mjs")], root)), 0);
  assert.equal(count(root, "green.test.mjs"), 2);
});

test("the script prints the file and run number when it fails", (t) => {
  const root = tempRoot(t);
  const file = fixture(root, "named.test.mjs");
  const script = fileURLToPath(new URL("src/distribution/test-repeat.mts", repo));
  const result = spawnSync(process.execPath, [script, "--runs", "3", file], {
    encoding: "utf8", env: { ...process.env, FAIL_ON: "3", NODE_TEST_CONTEXT: "" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FLAKY: .*named\.test\.mjs failed on run 3 of 3/);
});

test("the run count defaults to twenty when a caller gives none", (t) => {
  // Failing on the first run keeps this to one child process; the report still names the default.
  const root = tempRoot(t);
  const file = fixture(root, "default.test.mjs");
  const failure = repeatTests([file], { env: { ...process.env, FAIL_ON: "1" } });
  assert.equal(failure?.run, 1);
  assert.equal(failure?.runs, DEFAULT_RUNS);
  assert.equal(count(root, "default.test.mjs"), 1);
});

test("make test-repeat exists and CI repeats only added or changed test files on every OS", () => {
  const makefile = readFileSync(new URL("Makefile", repo), "utf8").replaceAll("\r\n", "\n");
  assert.match(makefile, /^test-repeat:.*\n\tnpm run prepare:runtime\n\tnode src\/distribution\/test-repeat\.mts /m);
  const ci = readFileSync(new URL(".github/workflows/ci.yml", repo), "utf8").replaceAll("\r\n", "\n");
  const job = /^  test-repeat:\n([\s\S]*?)(?=^  \S|(?![\s\S]))/m.exec(ci)?.[1] ?? "";
  assert.match(job, /if: github\.event_name == 'pull_request'/);
  assert.match(job, /os: \[ubuntu-latest, macos-latest, windows-latest\]/);
  assert.match(job, /git fetch --no-tags --depth=1 origin "\$GITHUB_BASE_REF"/);
  assert.match(job, /git diff --name-only --diff-filter=AM "origin\/\$\{?GITHUB_BASE_REF\}?"/);
  assert.match(job, /make test-repeat/);
});

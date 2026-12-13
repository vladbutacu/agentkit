import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isolatedGitEnvironment } from "../git-fixture.mts";
import {
  checkRatchet,
  coverageArgs,
  loweredThresholds,
  readThresholds,
  runCoverage,
} from "../../src/distribution/test-coverage.mts";

const repo = new URL("../../", import.meta.url);

function tempRoot(t: { after: (fn: () => void) => void }): string {
  // Node matches coverage patterns against real paths, so resolve symlinked temp folders.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit-coverage-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("the committed thresholds are whole percentages", () => {
  const thresholds = readThresholds(readFileSync(new URL("coverage-thresholds.json", repo), "utf8"));
  for (const figure of Object.values(thresholds)) assert.ok(Number.isInteger(figure) && figure > 0 && figure <= 100);
});

test("thresholds reject missing, fractional and out-of-range figures", () => {
  assert.throws(() => readThresholds("[]"), /lines must be a whole number/);
  assert.throws(() => readThresholds("null"), /must hold an object/);
  assert.throws(() => readThresholds('{"lines":70.5,"branches":1,"functions":1}'), /lines must be/);
  assert.throws(() => readThresholds('{"lines":70,"branches":101,"functions":1}'), /branches must be/);
  assert.throws(() => readThresholds('{"lines":70,"branches":1}'), /functions must be/);
});

test("make test runs the coverage gate, and CI checks the ratchet", () => {
  const manifest = JSON.parse(readFileSync(new URL("package.json", repo), "utf8")) as { scripts: Record<string, string> };
  assert.match(manifest.scripts.test ?? "", /node src\/distribution\/test-coverage\.mts$/);
  const workflow = readFileSync(new URL(".github/workflows/ci.yml", repo), "utf8");
  assert.match(workflow, /node src\/distribution\/test-coverage\.mts --ratchet "origin\/\$\{GITHUB_BASE_REF\}"/);
  // Every runner and the browser tests save coverage, and one job judges the merge.
  assert.match(workflow, /AGENTKIT_COVERAGE_OUT: \$\{\{ runner\.temp \}\}\/coverage/);
  assert.match(workflow, /AGENTKIT_BROWSER_COVERAGE: \$\{\{ runner\.temp \}\}\/coverage/);
  assert.match(workflow, /needs: \[test, e2e\]/);
  assert.match(workflow, /node src\/distribution\/test-coverage\.mts --merge "\$RUNNER_TEMP\/coverage"/);
  assert.doesNotMatch(workflow, /repeat/, "tests run once");
  assert.match(readFileSync(new URL(".gitattributes", repo), "utf8"), /^\* text=auto eol=lf$/m,
    "Windows checkouts keep LF, so byte offsets match across runners");
});

test("coverage counts authored source and leaves out tests and bundles", () => {
  const args = coverageArgs({ lines: 1, branches: 2, functions: 3 }, ["a.test.mts"]);
  assert.deepEqual(args.slice(0, 2), ["--test", "--experimental-test-coverage"]);
  assert.ok(args.includes("--test-coverage-include=src/**/*.mts"));
  assert.ok(!args.some((arg) => arg.startsWith("--test-coverage-include=") && arg.includes(".typescript-build")),
    "compiled copies are not counted");
  assert.ok(args.includes("--test-coverage-exclude=tests/**"));
  assert.ok(args.includes("--test-coverage-exclude=.typescript-build/**"));
  assert.ok(!args.some((arg) => arg.startsWith("--test-coverage-include=") && /\.mjs$/.test(arg)),
    "generated hook bundles are not counted");
  assert.deepEqual(args.slice(-4), ["--test-coverage-lines=1", "--test-coverage-branches=2", "--test-coverage-functions=3", "a.test.mts"]);
  assert.ok(!coverageArgs(undefined).some((arg) => arg.startsWith("--test-coverage-lines")));
});

test("the gate fails when a function loses its test, and passes at the measured floor", (t) => {
  const root = tempRoot(t);
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "tests"));
  writeFileSync(join(root, "src", "math.mts"), "export function add(a: number, b: number) {\n  return a + b;\n}\n\nexport function sub(a: number, b: number) {\n  return a - b;\n}\n");
  writeFileSync(join(root, "tests", "math.test.mts"), 'import { test } from "node:test";\nimport { add } from "../src/math.mts";\ntest("add", () => { add(1, 2); });\n');

  const failing = runCoverage(root, { lines: 0, branches: 0, functions: 100 }, ["tests/math.test.mts"], "pipe");
  assert.notEqual(failing.status, 0);
  assert.match(failing.output, /50\.00% function coverage does not meet threshold of 100%/);
  assert.match(failing.output, /math\.mts/);
  assert.doesNotMatch(failing.output, /math\.test\.mts\s*\|/, "test files are not counted");

  const passing = runCoverage(root, { lines: 0, branches: 0, functions: 50 }, ["tests/math.test.mts"], "pipe");
  assert.equal(passing.status, 0, passing.output);
});

test("lowering a threshold fails and names it", () => {
  assert.deepEqual(loweredThresholds({ lines: 80, branches: 70, functions: 60 }, { lines: 81, branches: 70, functions: 60 }), []);
  assert.deepEqual(loweredThresholds({ lines: 80, branches: 70, functions: 60 }, { lines: 79, branches: 70, functions: 59 }), [
    "lines threshold lowered from 80 to 79",
    "functions threshold lowered from 60 to 59",
  ]);
});

test("the ratchet compares the working file with the base branch", (t) => {
  const root = tempRoot(t);
  const env = isolatedGitEnvironment(join(root, "git", "config"));
  const work = join(root, "work");
  mkdirSync(work);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: work, env, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  writeFileSync(join(work, "README.md"), "base\n");
  git("add", "README.md");
  git("commit", "-q", "-m", "before thresholds");
  writeFileSync(join(work, "coverage-thresholds.json"), '{"lines":80,"branches":70,"functions":60}\n');
  assert.deepEqual(checkRatchet(work, "main", env), [], "the pull request that adds the file passes");

  git("add", "coverage-thresholds.json");
  git("commit", "-q", "-m", "base");

  writeFileSync(join(work, "coverage-thresholds.json"), '{"lines":82,"branches":70,"functions":60}\n');
  assert.deepEqual(checkRatchet(work, "main", env), []);

  writeFileSync(join(work, "coverage-thresholds.json"), '{"lines":80,"branches":69,"functions":60}\n');
  assert.deepEqual(checkRatchet(work, "main", env), ["branches threshold lowered from 70 to 69"]);

  assert.throws(() => checkRatchet(work, "missing-ref", env), /cannot read coverage-thresholds\.json at missing-ref/);
});

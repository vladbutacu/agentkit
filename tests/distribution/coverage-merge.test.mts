import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isolatedGitEnvironment } from "../git-fixture.mts";
import {
  fromPortable, mergePortable, PORTABLE_SCHEME, portableBrowserCoverage, repositoryPath, savePortable, toPortable, type ScriptCoverage,
} from "../../src/distribution/coverage-raw.mts";
import { checkRatchet, main, readMergedThresholds, runMergedCoverage } from "../../src/distribution/test-coverage.mts";

const repo = new URL("../../", import.meta.url);

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit-merge-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

// Two functions in one page script; each runner reaches only one of them.
const SOURCE = "export function left() {\n  return 1;\n}\nexport function right() {\n  return 2;\n}\n";
const LEFT = SOURCE.indexOf("function left");
const RIGHT = SOURCE.indexOf("function right");

function script(url: string, leftCount: number, rightCount: number): ScriptCoverage {
  return {
    scriptId: "1",
    url,
    functions: [
      { functionName: "", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: SOURCE.length, count: 1 }] },
      { functionName: "left", isBlockCoverage: true, ranges: [{ startOffset: LEFT, endOffset: RIGHT - 1, count: leftCount }] },
      { functionName: "right", isBlockCoverage: true, ranges: [{ startOffset: RIGHT, endOffset: SOURCE.length - 1, count: rightCount }] },
    ],
  };
}

function fixture(t: { after: (fn: () => void) => void }) {
  const root = tempRoot(t);
  mkdirSync(join(root, "hooks"), { recursive: true });
  writeFileSync(join(root, "hooks", "page.js"), SOURCE);
  writeFileSync(join(root, "coverage-thresholds.json"),
    '{"lines":1,"branches":1,"functions":1,"merged":{"lines":100,"branches":100,"functions":100}}\n');
  const linux = join(root, "linux");
  const browser = join(root, "browser");
  mkdirSync(linux);
  mkdirSync(browser);
  writeFileSync(join(linux, "node-0.json"), JSON.stringify({ result: [script(`${PORTABLE_SCHEME}hooks/page.js`, 1, 0)] }));
  writeFileSync(join(browser, "browser-0.json"), JSON.stringify({ result: [script(`${PORTABLE_SCHEME}hooks/page.js`, 0, 1)] }));
  return { root, linux, browser };
}

test("one runner alone falls short and the merged runners reach 100%", (t) => {
  const { root, linux, browser } = fixture(t);
  const alone = runMergedCoverage(root, [linux], readMergedThresholds(readFileSync(join(root, "coverage-thresholds.json"), "utf8")), "pipe");
  assert.notEqual(alone.status, 0);
  assert.match(alone.output, /page\.js/);
  assert.match(alone.output, /function coverage does not meet threshold of 100%/);

  const merged = runMergedCoverage(root, [linux, browser], { lines: 100, branches: 100, functions: 100 }, "pipe");
  assert.equal(merged.status, 0, merged.output);
  assert.equal(merged.files, 2);
  assert.match(merged.output, /page\.js\s*\|\s*100\.00\s*\|\s*100\.00\s*\|\s*100\.00/);
});

test("the merge refuses an empty input and a file that is not V8 coverage", (t) => {
  const { root } = fixture(t);
  const empty = join(root, "empty");
  mkdirSync(empty);
  assert.throws(() => runMergedCoverage(root, [empty], undefined, "pipe"), /no portable coverage files/);
  writeFileSync(join(empty, "bad.json"), "{}");
  assert.throws(() => mergePortable([empty], root, join(root, "out")), /is not a V8 coverage file/);
});

test("the command line merges, measures and refuses a merge with no folders", (t) => {
  const { root, linux, browser } = fixture(t);
  assert.equal(main(["--merge", linux, browser], root, "pipe"), 0);
  assert.equal(main(["--merge", "--measure", linux], root, "pipe"), 0);
  assert.notEqual(main(["--merge", linux], root, "pipe"), 0);
  assert.throws(() => main(["--merge"], root, "pipe"), /--merge needs the folders/);
});

test("the command line runs tests, saves portable coverage for a later merge and checks the ratchet", (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, "tests", "unit"), { recursive: true });
  writeFileSync(join(root, "tests", "unit", "page.test.mts"),
    'import { test } from "node:test";\nimport { left, right } from "../../hooks/page.js";\ntest("page", () => { left(); right(); });\n');
  // No file names: the default test glob finds the fixture's test, and output goes to the terminal.
  assert.equal(main(["--measure"], root, "inherit", {}), 0);
  const out = join(root, "saved");
  assert.equal(main(["tests/unit/page.test.mts"], root, "pipe", { AGENTKIT_COVERAGE_OUT: out, AGENTKIT_COVERAGE_LABEL: "macos" }), 0);
  const saved = readdirSync(out);
  assert.ok(saved.length > 0 && saved.every((name) => name.startsWith("macos-")));
  const urls = saved.flatMap((name) => (JSON.parse(readFileSync(join(out, name), "utf8")) as { result: ScriptCoverage[] }).result.map((s) => s.url));
  assert.ok(urls.includes(`${PORTABLE_SCHEME}hooks/page.js`));
  assert.ok(urls.every((url) => url.startsWith(PORTABLE_SCHEME) && !url.includes("tests/")), "only counted files are kept");
  assert.equal(main(["--merge", out], root, "pipe"), 0, "saved coverage merges to 100%");
  assert.equal(main(["tests/unit/page.test.mts"], root, "pipe", { AGENTKIT_COVERAGE_OUT: join(root, "saved-node") }), 0);
  assert.ok(readdirSync(join(root, "saved-node")).every((name) => name.startsWith("node-")));

  assert.throws(() => main(["--ratchet"], root, "pipe"), /--ratchet needs a base ref/);
  const env = isolatedGitEnvironment(join(root, "git", "config"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("add", "coverage-thresholds.json");
  git("commit", "-q", "-m", "base");
  assert.equal(main(["--ratchet", "main"], root, "pipe", env), 0);
  writeFileSync(join(root, "coverage-thresholds.json"), '{"lines":1,"branches":1,"functions":1,"merged":{"lines":99,"branches":100,"functions":100}}\n');
  assert.deepEqual(checkRatchet(root, "main", env), ["merged lines threshold lowered from 100 to 99"]);
  assert.equal(main(["--ratchet", "main"], root, "pipe", env), 1);
});

test("merged thresholds are required and validated", () => {
  assert.throws(() => readMergedThresholds('{"lines":1,"branches":1,"functions":1}'), /must hold a merged object/);
  assert.throws(() => readMergedThresholds("null"), /must hold a merged object/);
  assert.throws(() => readMergedThresholds('{"merged":{"lines":100,"branches":100}}'), /merged: functions must be/);
  const committed = readMergedThresholds(readFileSync(new URL("coverage-thresholds.json", repo), "utf8"));
  for (const figure of Object.values(committed)) assert.ok(Number.isInteger(figure) && figure > 0 && figure <= 100);
});

test("portable names keep only counted files under the repository", (t) => {
  const root = tempRoot(t);
  const url = (path: string) => pathToFileURL(join(root, path)).href;
  assert.equal(repositoryPath(url("src/a.mts"), root), "src/a.mts");
  assert.equal(repositoryPath(url("dist/hooks/runtime/install.mjs"), root), undefined);
  const asset = "hooks/telemetry/page.js";
  for (const dir of [root, join(root, "dist")]) {
    mkdirSync(join(dir, "hooks/telemetry"), { recursive: true });
    writeFileSync(join(dir, asset), "same");
  }
  assert.equal(repositoryPath(url("dist/" + asset), root), asset);
  writeFileSync(join(root, "dist", asset), "different");
  assert.equal(repositoryPath(url("dist/" + asset), root), undefined);
  assert.equal(repositoryPath(url("tests/a.test.mts"), root), undefined);
  assert.equal(repositoryPath(url("node_modules/x/index.js"), root), undefined);
  assert.equal(repositoryPath(url(".typescript-build/src/a.mjs"), root), undefined);
  assert.equal(repositoryPath(pathToFileURL(join(root, "..", "elsewhere.js")).href, root), undefined);
  assert.equal(repositoryPath(pathToFileURL(root).href, root), undefined);
  assert.equal(repositoryPath("node:fs", root), undefined);
  assert.equal(repositoryPath("file://remote-host/share/a.js", root), undefined);

  const portable = toPortable([script(url("hooks/page.js"), 1, 1), script("node:internal/x", 1, 1)], root);
  assert.deepEqual(portable.map((s) => s.url), [`${PORTABLE_SCHEME}hooks/page.js`]);
  const elsewhere = tempRoot(t);
  assert.deepEqual(fromPortable([...portable, script("https://example.invalid/a.js", 1, 1)], elsewhere).map((s) => s.url),
    [pathToFileURL(join(elsewhere, "hooks", "page.js")).href]);
});

test("saving keeps only Node's own coverage files and skips ones with nothing counted", (t) => {
  const root = tempRoot(t);
  const raw = join(root, "raw");
  mkdirSync(raw);
  writeFileSync(join(raw, "coverage-1-1000000000000-0.json"), JSON.stringify({ result: [script(pathToFileURL(join(root, "hooks", "page.js")).href, 1, 0)] }));
  writeFileSync(join(raw, "coverage-2-1000000000000-0.json"), JSON.stringify({ result: [script("node:internal/x", 1, 0)] }));
  writeFileSync(join(raw, "notes.txt"), "not coverage");
  assert.equal(savePortable(raw, root, join(root, "out"), "linux"), 1);
  assert.deepEqual(readdirSync(join(root, "out")), ["linux-0.json"]);
  const nested = join(root, "out", "nested");
  mkdirSync(nested);
  writeFileSync(join(nested, "only-other.json"), JSON.stringify({ result: [script("https://example.invalid/a.js", 1, 0)] }));
  writeFileSync(join(nested, "readme.md"), "skip");
  assert.equal(mergePortable([join(root, "out")], root, join(root, "merged")), 1);
});

test("browser coverage keeps the page scripts Control serves unchanged", () => {
  const served = readFileSync(new URL("hooks/telemetry/heatmap.js", repo), "utf8");
  const entries = [
    { url: "http://127.0.0.1:4000/heatmap.js", scriptId: "1", source: served, functions: [] },
    { url: "http://127.0.0.1:4000/heatmap.js", scriptId: "2", source: `${served}// changed`, functions: [] },
    { url: "http://127.0.0.1:4000/missing-file.js", scriptId: "3", functions: [] },
    { url: "http://127.0.0.1:4000/contracts.mjs", scriptId: "4", functions: [] },
    { url: "not a url", scriptId: "5", functions: [] },
    { url: "http://127.0.0.1:4000/heatmap.js", scriptId: "6", functions: [] },
  ];
  assert.deepEqual(portableBrowserCoverage(entries, fileURLToPath(new URL("hooks/telemetry/", repo))).map((entry) => [entry.scriptId, entry.url]), [
    ["1", `${PORTABLE_SCHEME}hooks/telemetry/heatmap.js`],
    ["6", `${PORTABLE_SCHEME}hooks/telemetry/heatmap.js`],
  ]);
});

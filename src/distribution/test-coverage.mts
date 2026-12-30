// Runs the core tests with Node's built-in coverage and enforces the committed
// thresholds. The coverage flags live here only, so a Node change is one edit.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergePortable, savePortable } from "./coverage-raw.mts";

// Only authored files count. Two tests also run the compiled copies in
// .typescript-build to prove the build matches; those copies are not counted.
// Source maps are not used: Node merges a mapped copy with a direct load of the
// same file in a run-dependent order, which made totals drift between runs.
const AUTHORED = [
  "src/**/*.mts",
  "hooks/**/*.mts",
  "hooks/**/*.js",
  "hooks/opencode/server.ts",
  "features/**/*.mts",
  "skills/**/scripts/**/*.mts",
] as const;

export const COVERAGE_INCLUDE = AUTHORED;

export const COVERAGE_EXCLUDE = [
  "tests/**",
  ".typescript-build/**",
  "**/*.test.mts",
  "**/node_modules/**",
] as const;

export const TEST_FILES = "tests/!(evals)/**/*.test.?(m)ts";

export interface CoverageThresholds {
  lines: number;
  branches: number;
  functions: number;
}

const METRICS = ["lines", "branches", "functions"] as const;

function thresholdsFrom(value: unknown, name: string): CoverageThresholds {
  if (typeof value !== "object" || value === null) {
    throw new Error(`${name} must hold an object`);
  }
  const record = value as Record<string, unknown>;
  for (const metric of METRICS) {
    const figure = record[metric];
    if (typeof figure !== "number" || !Number.isInteger(figure) || figure < 0 || figure > 100) {
      throw new Error(`${name}: ${metric} must be a whole number from 0 to 100`);
    }
  }
  return { lines: record.lines as number, branches: record.branches as number, functions: record.functions as number };
}

/** The floor each single `make test` run must meet. */
export function readThresholds(text: string): CoverageThresholds {
  return thresholdsFrom(JSON.parse(text), "coverage-thresholds.json");
}

/** The floor for coverage merged from every runner and the browser tests. */
export function readMergedThresholds(text: string): CoverageThresholds {
  const value: unknown = JSON.parse(text);
  const merged = typeof value === "object" && value !== null ? (value as Record<string, unknown>).merged : undefined;
  if (typeof merged !== "object" || merged === null) throw new Error("coverage-thresholds.json must hold a merged object");
  return thresholdsFrom(merged, "coverage-thresholds.json merged");
}

export function coverageArgs(thresholds: CoverageThresholds | undefined, files: readonly string[] = [TEST_FILES]): string[] {
  const args = ["--test", "--experimental-test-coverage"];
  for (const pattern of COVERAGE_INCLUDE) args.push(`--test-coverage-include=${pattern}`);
  for (const pattern of COVERAGE_EXCLUDE) args.push(`--test-coverage-exclude=${pattern}`);
  if (thresholds) {
    args.push(`--test-coverage-lines=${thresholds.lines}`);
    args.push(`--test-coverage-branches=${thresholds.branches}`);
    args.push(`--test-coverage-functions=${thresholds.functions}`);
  }
  args.push(...files);
  return args;
}

/** Names each threshold that `after` lowers compared with `before`. */
export function loweredThresholds(before: CoverageThresholds, after: CoverageThresholds): string[] {
  return METRICS.filter((metric) => after[metric] < before[metric]).map(
    (metric) => `${metric} threshold lowered from ${before[metric]} to ${after[metric]}`,
  );
}

/** Runs the tests under `root` with coverage; returns the exit status. */
export function runCoverage(
  root: string,
  thresholds: CoverageThresholds | undefined,
  files: readonly string[] = [TEST_FILES],
  stdio: "inherit" | "pipe" = "inherit",
  coverageDirectory?: string,
): { status: number; output: string } {
  // A parent test runner marks its children; a nested run must not report to it.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // Node reads, and keeps, a coverage folder it is given.
  if (coverageDirectory) env.NODE_V8_COVERAGE = coverageDirectory;
  else delete env.NODE_V8_COVERAGE;
  const result = spawnSync(process.execPath, coverageArgs(thresholds, files), { cwd: root, env, stdio, encoding: "utf8" });
  /* node:coverage ignore next 2 */ // Spawning the running Node binary fails only if the OS refuses a process or a signal ends it.
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`the test run ended on ${result.signal}`);
  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/**
 * Judges coverage merged from the portable files each runner saved (`make test`
 * with AGENTKIT_COVERAGE_OUT) and the browser tests saved (AGENTKIT_BROWSER_COVERAGE).
 */
export function runMergedCoverage(
  root: string,
  inputs: readonly string[],
  thresholds: CoverageThresholds | undefined,
  stdio: "inherit" | "pipe" = "inherit",
): { status: number; output: string; files: number } {
  const work = mkdtempSync(join(tmpdir(), "agentkit-merged-coverage-"));
  try {
    const staged = join(work, "v8");
    const files = mergePortable(inputs, root, staged);
    if (files === 0) throw new Error(`no portable coverage files under ${inputs.join(", ")}`);
    // Node reads coverage only from the folder it creates for the run, so one test
    // file, outside the counted paths, copies the merged files into that folder.
    const noop = join(work, "merged.test.mjs");
    writeFileSync(noop, [
      'import { copyFileSync, readdirSync } from "node:fs";',
      'import { join } from "node:path";',
      'import { test } from "node:test";',
      `const staged = ${JSON.stringify(staged)};`,
      'test("merged coverage", () => {',
      "  for (const name of readdirSync(staged)) copyFileSync(join(staged, name), join(process.env.NODE_V8_COVERAGE, name));",
      "});",
      "",
    ].join("\n"));
    return { ...runCoverage(root, thresholds, [noop], stdio), files };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Fails when the working tree lowers a threshold from the base branch's file. */
export function checkRatchet(root: string, baseRef: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const base = spawnSync("git", ["show", `${baseRef}:coverage-thresholds.json`], { cwd: root, encoding: "utf8", env });
  if (base.status !== 0) {
    // The pull request that adds the file has nothing to compare with.
    if (/does not exist in|exists on disk, but not in/.test(base.stderr)) return [];
    throw new Error(`cannot read coverage-thresholds.json at ${baseRef}: ${base.stderr.trim()}`);
  }
  const text = readFileSync(join(root, "coverage-thresholds.json"), "utf8");
  const lowered = loweredThresholds(readThresholds(base.stdout), readThresholds(text));
  const baseValue = JSON.parse(base.stdout) as Record<string, unknown>;
  if (baseValue.merged !== undefined) {
    lowered.push(...loweredThresholds(readMergedThresholds(base.stdout), readMergedThresholds(text)).map((line) => `merged ${line}`));
  }
  return lowered;
}

export function main(
  argv: readonly string[],
  root = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  stdio: "inherit" | "pipe" = "inherit",
  env: NodeJS.ProcessEnv = process.env,
): number {
  const ratchet = argv.indexOf("--ratchet");
  if (ratchet !== -1) {
    const baseRef = argv[ratchet + 1];
    if (!baseRef) throw new Error("--ratchet needs a base ref, such as origin/main");
    const lowered = checkRatchet(root, baseRef, env);
    for (const line of lowered) console.error(line);
    if (lowered.length === 0) console.log(`Coverage thresholds do not fall below ${baseRef}.`);
    return lowered.length === 0 ? 0 : 1;
  }
  const measureOnly = argv.includes("--measure");
  const files = argv.filter((arg) => !arg.startsWith("--"));
  const text = readFileSync(join(root, "coverage-thresholds.json"), "utf8");
  if (argv.includes("--merge")) {
    if (files.length === 0) throw new Error("--merge needs the folders that hold portable coverage files");
    return runMergedCoverage(root, files, measureOnly ? undefined : readMergedThresholds(text), stdio).status;
  }
  const thresholds = measureOnly ? undefined : readThresholds(text);
  const tests = files.length ? files : [TEST_FILES];
  // CI saves this run's coverage so a later job can merge every runner.
  const out = env.AGENTKIT_COVERAGE_OUT;
  if (!out) return runCoverage(root, thresholds, tests, stdio).status;
  const raw = mkdtempSync(join(tmpdir(), "agentkit-raw-coverage-"));
  try {
    const result = runCoverage(root, thresholds, tests, stdio, raw);
    const saved = savePortable(raw, root, out, env.AGENTKIT_COVERAGE_LABEL ?? "node");
    console.log(`Saved ${saved} portable coverage files.`);
    return result.status;
  } finally {
    rmSync(raw, { recursive: true, force: true });
  }
}

/* node:coverage ignore next 3 */ // Runs only as the `make test` parent process, which is not itself under coverage.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}

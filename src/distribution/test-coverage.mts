// Runs the core tests with Node's built-in coverage and enforces the committed
// thresholds. The coverage flags live here only, so a Node change is one edit.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Tests import the compiled copies in .typescript-build. Node filters on the
// loaded path, then maps it back to the authored file through source maps.
const AUTHORED = [
  "src/**/*.mts",
  "hooks/**/*.mts",
  "hooks/**/*.js",
  "features/**/*.mts",
  "skills/**/scripts/**/*.mts",
] as const;

export const COVERAGE_INCLUDE = [
  ...AUTHORED,
  ...AUTHORED.map((pattern) => `.typescript-build/${pattern.replace(/\.mts$/, ".mjs")}`),
] as const;

export const COVERAGE_EXCLUDE = [
  "tests/**",
  ".typescript-build/tests/**",
  "**/*.test.mts",
  "**/node_modules/**",
] as const;

export const TEST_FILES = "tests/!(evals)/**/*.test.mts";

export interface CoverageThresholds {
  lines: number;
  branches: number;
  functions: number;
}

const METRICS = ["lines", "branches", "functions"] as const;

export function readThresholds(text: string): CoverageThresholds {
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null) {
    throw new Error("coverage-thresholds.json must hold an object");
  }
  const record = value as Record<string, unknown>;
  for (const metric of METRICS) {
    const figure = record[metric];
    if (typeof figure !== "number" || !Number.isInteger(figure) || figure < 0 || figure > 100) {
      throw new Error(`coverage-thresholds.json: ${metric} must be a whole number from 0 to 100`);
    }
  }
  return { lines: record.lines as number, branches: record.branches as number, functions: record.functions as number };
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
): { status: number; output: string } {
  // A parent test runner marks its children; a nested run must not report to it.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  env.NODE_OPTIONS = [env.NODE_OPTIONS, "--enable-source-maps"].filter(Boolean).join(" ");
  const result = spawnSync(process.execPath, coverageArgs(thresholds, files), { cwd: root, env, stdio, encoding: "utf8" });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** Fails when the working tree lowers a threshold from the base branch's file. */
export function checkRatchet(root: string, baseRef: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const listed = spawnSync("git", ["ls-tree", "--name-only", baseRef, "--", "coverage-thresholds.json"], { cwd: root, encoding: "utf8", env });
  if (listed.status !== 0) {
    throw new Error(`cannot read coverage-thresholds.json at ${baseRef}: ${listed.stderr.trim()}`);
  }
  // The pull request that adds the file has nothing to compare with.
  if (listed.stdout.trim() === "") return [];
  const base = spawnSync("git", ["show", `${baseRef}:coverage-thresholds.json`], { cwd: root, encoding: "utf8", env });
  if (base.status !== 0) {
    throw new Error(`cannot read coverage-thresholds.json at ${baseRef}: ${base.stderr.trim()}`);
  }
  const current = readThresholds(readFileSync(join(root, "coverage-thresholds.json"), "utf8"));
  return loweredThresholds(readThresholds(base.stdout), current);
}

function main(argv: readonly string[]): number {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const ratchet = argv.indexOf("--ratchet");
  if (ratchet !== -1) {
    const baseRef = argv[ratchet + 1];
    if (!baseRef) throw new Error("--ratchet needs a base ref, such as origin/main");
    const lowered = checkRatchet(root, baseRef);
    for (const line of lowered) console.error(line);
    if (lowered.length === 0) console.log(`Coverage thresholds do not fall below ${baseRef}.`);
    return lowered.length === 0 ? 0 : 1;
  }
  const measureOnly = argv.includes("--measure");
  const files = argv.filter((arg) => !arg.startsWith("--"));
  const thresholds = measureOnly ? undefined : readThresholds(readFileSync(join(root, "coverage-thresholds.json"), "utf8"));
  // Recompile with source maps so coverage reports the authored files.
  const build = spawnSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "--sourceMap"], {
    cwd: root,
    stdio: "inherit",
  });
  if (build.error) throw build.error;
  if (build.status !== 0) return build.status ?? 1;
  return runCoverage(root, thresholds, files.length ? files : [TEST_FILES]).status;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}

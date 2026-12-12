// Runs test files several times in a row so a timing race shows up before it
// reaches main. Usage: node src/distribution/test-repeat.mts [--runs N] <file>...
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_RUNS = 20;

export interface RepeatFailure {
  file: string;
  run: number;
  runs: number;
  output: string;
}

export interface RepeatOptions {
  runs?: number;
  cwd?: string;
  /** The command and leading arguments; the test file is appended. */
  command?: readonly string[];
  env?: NodeJS.ProcessEnv;
}

export function parseRuns(text: string | undefined): number {
  if (text === undefined) return DEFAULT_RUNS;
  if (!/^[1-9]\d*$/.test(text)) throw new Error(`--runs must be a positive whole number, got "${text}"`);
  return Number(text);
}

/** Names the files the Node test runner lists under its failing tests, in the order given. */
export function failingFiles(output: string, files: readonly string[], cwd = process.cwd()): string[] {
  // The runner prints each location relative to its working folder.
  const named = new Set([...output.matchAll(/^test at (.+?):\d+:\d+$/gm)].map(([, path]) => resolve(cwd, path as string)));
  return files.filter((file) => named.has(resolve(cwd, file)));
}

/**
 * Runs all files together `runs` times, as `make test` runs them side by side, and
 * returns the first failing round, or undefined when every round passed. One round
 * is one runner process, so twenty rounds cost about twenty times the slowest file,
 * not twenty times every file in turn.
 */
export function repeatTests(files: readonly string[], options: RepeatOptions = {}): RepeatFailure | undefined {
  const runs = options.runs ?? DEFAULT_RUNS;
  const [executable = process.execPath, ...leading] = options.command ?? [process.execPath, "--test"];
  // A parent test runner marks its children; a nested run must not report to it.
  const env = { ...(options.env ?? process.env) };
  delete env.NODE_TEST_CONTEXT;
  for (let run = 1; run <= runs; run++) {
    const result = spawnSync(executable, [...leading, ...files], { cwd: options.cwd, env, encoding: "utf8" });
    if (result.error || result.status !== 0) {
      const output = `${result.stdout ?? ""}${result.stderr ?? ""}${result.error?.message ?? ""}`;
      const failing = failingFiles(output, files, options.cwd);
      return { file: (failing.length ? failing : files).join(" "), run, runs, output };
    }
  }
  return undefined;
}

export function main(argv: readonly string[], cwd: string): number {
  const files: string[] = [];
  let runs = DEFAULT_RUNS;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] as string;
    if (arg === "--runs") runs = parseRuns(argv[++index]);
    else if (arg.startsWith("--")) throw new Error(`unknown option ${arg}`);
    else files.push(arg);
  }
  if (files.length === 0) {
    console.log("No test files to repeat.");
    return 0;
  }
  const failure = repeatTests(files, { runs, cwd });
  if (failure) {
    console.error(failure.output);
    console.error(`FLAKY: ${failure.file} failed on run ${failure.run} of ${failure.runs}`);
    return 1;
  }
  console.log(`${files.length} test file(s) passed ${runs} runs each.`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2), join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
}

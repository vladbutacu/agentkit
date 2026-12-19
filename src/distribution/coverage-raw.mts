// Moves raw V8 coverage between machines so one job can judge coverage merged
// from every operating system and from the browser tests.
//
// Node's test runner reads every `coverage-<pid>-<time>-<n>.json` file in
// NODE_V8_COVERAGE when the run ends, whichever process wrote it. A portable
// file names each script `agentkit:<path from the repository root>`; merging
// turns those names back into file URLs under the local checkout.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mergeScriptCoverage, type MergeableScript } from "./coverage-merge.mts";

export const PORTABLE_SCHEME = "agentkit:";
const NODE_COVERAGE_FILE = /^coverage-\d+-\d{13}-\d+\.json$/;

export interface ScriptCoverage {
  scriptId: string;
  url: string;
  functions: unknown[];
}

/** Repository-relative POSIX path for a file URL under `root`, or undefined for anything else. */
export function repositoryPath(url: string, root: string): string | undefined {
  if (!url.startsWith("file:")) return undefined;
  let path: string;
  try {
    path = fileURLToPath(url);
  } catch {
    return undefined;
  }
  const inside = relative(root, path);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return undefined;
  const posix = inside.split(sep).join("/");
  if (posix.split("/").includes("node_modules") || posix.startsWith("tests/") || posix.startsWith(".typescript-build/")) {
    return undefined;
  }
  if (posix.startsWith("dist/")) {
    // UI tests load the built plugin. Only unmodified browser scripts share source offsets.
    const source = posix.slice("dist/".length);
    if (!/^hooks\/telemetry\/[a-z0-9-]+\.js$/.test(source)) return undefined;
    return readFileSync(path).equals(readFileSync(join(root, source))) ? source : undefined;
  }
  return posix;
}

/** Keeps the scripts under `root` and renames them to portable names. */
export function toPortable(result: readonly ScriptCoverage[], root: string): ScriptCoverage[] {
  const kept: ScriptCoverage[] = [];
  for (const script of result) {
    const path = repositoryPath(script.url, root);
    if (path) kept.push({ ...script, url: PORTABLE_SCHEME + path });
  }
  return kept;
}

/** Turns portable names back into file URLs under `root`. */
export function fromPortable(result: readonly ScriptCoverage[], root: string): ScriptCoverage[] {
  return result.filter((script) => script.url.startsWith(PORTABLE_SCHEME)).map((script) => ({
    ...script,
    url: pathToFileURL(join(root, ...script.url.slice(PORTABLE_SCHEME.length).split("/"))).href,
  }));
}

function coverageFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...coverageFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".json")) found.push(path);
  }
  return found.sort();
}

function readResult(path: string): ScriptCoverage[] {
  const value = JSON.parse(readFileSync(path, "utf8")) as { result?: unknown };
  if (!Array.isArray(value.result)) throw new Error(`${path} is not a V8 coverage file`);
  return value.result as ScriptCoverage[];
}

/** Writes the portable part of each raw Node coverage file in `raw` to `out`; returns the number written. */
export function savePortable(raw: string, root: string, out: string, label: string): number {
  mkdirSync(out, { recursive: true });
  let written = 0;
  for (const name of readdirSync(raw)) {
    if (!NODE_COVERAGE_FILE.test(name)) continue;
    const result = toPortable(readResult(join(raw, name)), root);
    if (result.length === 0) continue;
    writeFileSync(join(out, `${label}-${written++}.json`), JSON.stringify({ result }));
  }
  return written;
}

/**
 * Merges every portable file found under `inputs` into one Node coverage file in `target`,
 * with each script merged across processes. Returns how many input files held counted scripts.
 */
export function mergePortable(inputs: readonly string[], root: string, target: string): number {
  mkdirSync(target, { recursive: true });
  const byUrl = new Map<string, MergeableScript[]>();
  let files = 0;
  for (const input of inputs) {
    for (const path of coverageFiles(input)) {
      const result = fromPortable(readResult(path), root);
      if (result.length === 0) continue;
      files++;
      for (const script of result) {
        const list = byUrl.get(script.url) ?? [];
        list.push(script as MergeableScript);
        byUrl.set(script.url, list);
      }
    }
  }
  if (files === 0) return 0;
  const result = [...byUrl.values()].map((scripts, index) => ({ ...mergeScriptCoverage(scripts), scriptId: String(index + 1) }));
  // Node only reads files named like its own.
  writeFileSync(join(target, "coverage-1-1000000000000-0.json"), JSON.stringify({ result }));
  return files;
}

export interface BrowserScriptCoverage {
  url: string;
  scriptId: string;
  source?: string;
  functions: unknown[];
}

/**
 * Turns Chromium's coverage of the page scripts Control serves from hooks/telemetry into
 * portable names. A script whose source differs from the file in `telemetry` is skipped,
 * since its offsets would not match the file the merge reads.
 */
export function portableBrowserCoverage(entries: readonly BrowserScriptCoverage[], telemetry: string): ScriptCoverage[] {
  const result: ScriptCoverage[] = [];
  for (const entry of entries) {
    let name: string;
    try {
      name = new URL(entry.url).pathname.slice(1);
    } catch {
      continue;
    }
    if (!/^[a-z0-9-]+\.js$/.test(name)) continue;
    let source: string;
    try {
      source = readFileSync(join(telemetry, name), "utf8");
    } catch {
      continue;
    }
    if (entry.source !== undefined && entry.source !== source) continue;
    result.push({ scriptId: entry.scriptId, url: `${PORTABLE_SCHEME}hooks/telemetry/${name}`, functions: entry.functions });
  }
  return result;
}

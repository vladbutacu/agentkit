import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const receiptName = ".ship-pr.json";
const featureSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const pullRequestUrl = /^https:\/\/[a-z0-9.-]+\/[a-z0-9_.-]+\/[a-z0-9_.-]+\/pull\/[1-9]\d*$/i;
const oid = /^[a-f0-9]{40}$/;
class UsageError extends Error {}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

type Receipt = { version: 1; feature: string; url: string; head: string; digest: string };
type Query = (url: string) => unknown;
type CleanupResult = { output: string[]; failures: string[] };

function command(cwd: string, binary: string, args: string[], env: NodeJS.ProcessEnv): string {
  const result = spawnSync(binary, args, { cwd, env, encoding: "utf8", timeout: 30_000, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `${binary} exited with ${result.status}`);
  return result.stdout.trim();
}

function pullRequest(query: Query, url: string, head: string) {
  const pr = query(url) as { url?: unknown; state?: unknown; headRefOid?: unknown } | null;
  if (pr?.url !== url) throw new Error("GitHub returned a different pull request");
  if (pr.headRefOid !== head) throw new Error("Pull request head differs from the verified commit");
  if (pr.state !== "OPEN" && pr.state !== "CLOSED" && pr.state !== "MERGED") {
    throw new Error("GitHub returned an unknown pull request state");
  }
  return pr.state;
}

function readReceipt(path: string, feature: string): Receipt | undefined {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return undefined;
  if (!entry.isFile()) throw new Error("PR receipt must be a regular file");
  const receipt = JSON.parse(readFileSync(path, "utf8")) as Partial<Receipt> | null;
  if (!receipt || receipt.version !== 1 || receipt.feature !== feature ||
      typeof receipt.url !== "string" || !pullRequestUrl.test(receipt.url) ||
      typeof receipt.head !== "string" || !oid.test(receipt.head) ||
      typeof receipt.digest !== "string" || !/^[a-f0-9]{64}$/.test(receipt.digest)) {
    throw new Error("Invalid PR receipt");
  }
  return receipt as Receipt;
}

function snapshot(root: string, feature: string, env: NodeJS.ProcessEnv, folder = join(root, ".scratch", feature)): string {
  const relative = `.scratch/${feature}/`;
  const folderStat = lstatSync(folder, { throwIfNoEntry: false });
  if (!lstatSync(join(root, ".scratch"), { throwIfNoEntry: false })?.isDirectory() || !folderStat?.isDirectory()) {
    throw new Error("Feature must be a real directory inside .scratch/");
  }
  if (command(root, "git", ["ls-files", "--", relative], env)) throw new Error("Feature contains tracked files");
  command(root, "git", ["check-ignore", "--", relative], env);
  if (!lstatSync(join(folder, "status.md"), { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Feature is missing a regular status.md");
  }

  const hash = createHash("sha256").update(JSON.stringify(folderStat.mode));
  function walk(directory: string, prefix: string): void {
    for (const name of readdirSync(directory).sort()) {
      if (!prefix && name === receiptName) continue;
      if (name.toLowerCase() === ".git") throw new Error("Feature contains a nested Git repository or worktree");
      const path = join(directory, name);
      const entry = lstatSync(path);
      const label = prefix + name;
      if (entry.isDirectory()) {
        hash.update(JSON.stringify([label, "directory", entry.mode]));
        walk(path, label + "/");
      } else if (entry.isFile()) {
        const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
        hash.update(JSON.stringify([label, entry.mode, digest]));
      } else {
        throw new Error(`Unsupported scratch entry: ${label}`);
      }
    }
  }
  walk(folder, "");
  return hash.digest("hex");
}

function record(root: string, feature: string, url: string, head: string, query: Query, env: NodeJS.ProcessEnv): string {
  if (command(root, "git", ["rev-parse", "HEAD"], env) !== head) throw new Error("Checkout head differs from the verified commit");
  const digest = snapshot(root, feature, env);
  const path = join(root, ".scratch", feature, receiptName);
  const previous = readReceipt(path, feature);
  if (previous && previous.url !== url) throw new Error("Feature is already linked to a different pull request");
  if (previous && previous.digest !== digest) {
    throw new Error("Scratch record has changed since verification");
  }
  if (pullRequest(query, url, head) === "CLOSED") throw new Error("Pull request was closed without merging");
  if (snapshot(root, feature, env) !== digest || !sameReceipt(path, feature, previous)) {
    throw new Error("Feature changed while recording the pull request");
  }
  const receipt: Receipt = { version: 1, feature, url, head, digest };
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(receipt) + "\n", { flag: "wx", mode: 0o600 });
    if (previous) renameSync(temporary, path);
    else linkSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return `${feature}: recorded ${url}`;
}

function sameReceipt(path: string, feature: string, receipt: Receipt | undefined): boolean {
  return JSON.stringify(readReceipt(path, feature)) === JSON.stringify(receipt);
}

function clean(root: string, feature: string, query: Query, env: NodeJS.ProcessEnv): string | undefined {
  const folder = join(root, ".scratch", feature);
  const path = join(folder, receiptName);
  const receipt = readReceipt(path, feature);
  if (!receipt) return undefined;
  if (snapshot(root, feature, env) !== receipt.digest) throw new Error("Scratch record has changed since verification");
  const state = pullRequest(query, receipt.url, receipt.head);
  if (state !== "MERGED") return `${feature}: kept (pull request is ${state.toLowerCase()})`;
  if (snapshot(root, feature, env) !== receipt.digest || !sameReceipt(path, feature, receipt)) {
    throw new Error("Scratch record changed while checking the merge");
  }
  const quarantine = mkdtempSync(join(root, ".scratch", ".agentkit-cleanup-"));
  const moved = join(quarantine, feature);
  try {
    // shortcut: a failed rename needs a permission or device race that a test cannot arrange.
    /* node:coverage ignore next 5 */
    renameSync(folder, moved);
  } catch (error) {
    rmdirSync(quarantine);
    throw error;
  }
  try {
    if (snapshot(root, feature, env, moved) !== receipt.digest || !sameReceipt(join(moved, receiptName), feature, receipt)) {
      throw new Error("Scratch record changed before removal");
    }
    rmSync(moved, { recursive: true });
    rmdirSync(quarantine);
  } catch (error) {
    throw new Error(`Check ${quarantine} for the isolated scratch record (${messageOf(error)})`);
  }
  return `${feature}: removed after merge (${receipt.url})`;
}

export function runScratchCleanup(args: string[], cwd = process.cwd(), query?: Query, env = process.env): CleanupResult {
  const [action, feature, url, head] = args;
  if (feature !== undefined && !featureSlug.test(feature)) throw new UsageError("Expected a feature slug under .scratch/");
  if (!(action === "record" && args.length === 4 && feature && url && head) &&
      !(action === "clean" && args.length <= 2)) {
    throw new UsageError("Usage: scratch-cleanup.mjs record <feature-slug> <pr-url> <verified-sha> | clean [feature-slug]");
  }
  if (action === "record") {
    if (!url || !pullRequestUrl.test(url)) throw new UsageError("Expected a valid pull request URL");
    if (!head || !oid.test(head)) throw new UsageError("Expected a 40-character verified SHA");
  }
  const root = realpathSync(command(cwd, "git", ["rev-parse", "--show-toplevel"], env));
  const lookup = query ?? ((address) =>
    JSON.parse(command(root, "gh", ["pr", "view", address, "--json", "url,state,headRefOid"], env)));
  if (action === "record" && feature && url && head) return { output: [record(root, feature, url, head, lookup, env)], failures: [] };

  const scratch = join(root, ".scratch");
  const entry = lstatSync(scratch, { throwIfNoEntry: false });
  if (!entry && !feature) return { output: [], failures: [] };
  if (!entry?.isDirectory()) throw new Error("Expected a real .scratch directory");
  if (feature) {
    if (!lstatSync(join(scratch, feature), { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error("Expected a real feature directory");
    }
    return { output: [clean(root, feature, lookup, env) ?? `${feature}: kept (no PR receipt)`], failures: [] };
  }
  const output: string[] = [];
  const failures: string[] = [];
  for (const candidate of readdirSync(scratch, { withFileTypes: true })) {
    if (!candidate.isDirectory() || !featureSlug.test(candidate.name)) continue;
    try {
      const result = clean(root, candidate.name, lookup, env);
      if (result) output.push(result);
    } catch (error) {
      failures.push(`${candidate.name}: ${messageOf(error)}`);
    }
  }
  return { output, failures };
}

/** The command line: prints the result and returns the exit status (2 for bad usage). */
export function cli(
  args: string[],
  log: (line: string) => void = console.log,
  error: (line: string) => void = console.error,
  run: (args: string[]) => CleanupResult = runScratchCleanup,
): number {
  try {
    const result = run(args);
    for (const line of result.output) log(line);
    for (const failure of result.failures) error(failure);
    return result.failures.length ? 1 : 0;
  } catch (failure) {
    error(messageOf(failure));
    return failure instanceof UsageError ? 2 : 1;
  }
}

// Node merges a child process's coverage of this line unreliably; `cli` holds the behaviour and is tested directly.
/* node:coverage ignore next */
if (import.meta.main) process.exitCode = cli(process.argv.slice(2));

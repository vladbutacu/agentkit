import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { isolatedGitEnvironment } from "../git-fixture.mts";

const runtime = new URL("../../skills/repo-ops/scripts/scratch-cleanup.mts", import.meta.url);
const { cli, runScratchCleanup } = await import(runtime.href) as {
  runScratchCleanup: (args: string[], cwd: string, query: (url: string) => unknown, env?: NodeJS.ProcessEnv) => { output: string[]; failures: string[] };
  cli: (args: string[], log?: (line: string) => void, error?: (line: string) => void,
    run?: (args: string[]) => { output: string[]; failures: string[] }) => number;
};
const url = (number: number) => `https://github.com/owner/repo/pull/${number}`;

test("the command line prints output and failures and maps them to exit codes", () => {
  const lines: string[] = [];
  const keep = (line: string) => { lines.push(line); };
  assert.equal(cli([], keep, keep, () => ({ output: ["kept"], failures: [] })), 0);
  assert.equal(cli([], keep, keep, () => ({ output: [], failures: ["broke"] })), 1);
  assert.equal(cli([], keep, keep, () => { throw new Error("operational"); }), 1);
  assert.deepEqual(lines, ["kept", "broke", "operational"]);
});

test("scratch cleanup reports invalid usage with exit status 2", () => {
  const errors: string[] = [];
  assert.equal(cli(["invalid"], () => undefined, (line) => errors.push(line)), 2);
  assert.ok(errors.length > 0);
  const result = spawnSync(process.execPath, [fileURLToPath(runtime), "invalid"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^Usage:/);
});

test("scratch cleanup classifies malformed record arguments before Git lookup", () => {
  const command = fileURLToPath(runtime);
  const outsideCheckout = tmpdir();
  const sha = "a".repeat(40);
  for (const [address, commit, diagnostic] of [
    ["not-a-url", sha, /pull request URL/i],
    ["https://github.com/owner/repo/pull/1", "not-a-sha", /verified SHA/i],
  ] as const) {
    const result = spawnSync(process.execPath, [command, "record", "feature", address, commit],
      { cwd: outsideCheckout, encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, diagnostic);
  }
  const operational = spawnSync(process.execPath, [command, "record", "feature", "https://github.com/owner/repo/pull/1", sha],
    { cwd: outsideCheckout, encoding: "utf8" });
  assert.equal(operational.status, 1, operational.stderr);
  assert.match(operational.stderr, /not a git repository/i);
});

function fixture(t: TestContext) {
  const repo = mkdtempSync(join(tmpdir(), "agentkit-scratch-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const env = isolatedGitEnvironment(join(repo, "git-global", "config"));
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: repo, encoding: "utf8", env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git("init", "-q");
  writeFileSync(join(repo, ".gitignore"), "/.scratch/\n");
  git("add", ".gitignore");
  git("-c", "user.name=Agentkit", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fixture");
  const head = git("rev-parse", "HEAD");
  const feature = (slug: string) => {
    const folder = join(repo, ".scratch", slug);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "status.md"), "Verified feature\n");
    return folder;
  };
  const response = (address: string, state = "MERGED", oid = head) => ({ url: address, state, headRefOid: oid });
  const record = (slug: string, number: number) =>
    runScratchCleanup(["record", slug, url(number), head], repo, (address) => response(address, "OPEN"), env).output;
  const clean = (args: string[], query: (address: string) => unknown) =>
    runScratchCleanup(["clean", ...args], repo, query, env).output;
  const cleanDetailed = (args: string[], query: (address: string) => unknown) =>
    runScratchCleanup(["clean", ...args], repo, query, env);
  return { repo, env, git, head, feature, response, record, clean, cleanDetailed };
}

test("scoped cleanup uses the matching PR and standalone cleanup scans recorded features", (t) => {
  const { feature, record, response, clean } = fixture(t);
  const merged = feature("merged");
  const open = feature("open");
  const closed = feature("closed");
  const older = feature("older");
  record("merged", 1);
  record("open", 2);
  record("closed", 3);
  const seen: string[] = [];
  clean(["merged"], (address) => {
    seen.push(address);
    return response(address);
  });
  assert.deepEqual(seen, [url(1)]);
  assert.equal(existsSync(merged), false);
  assert.equal(existsSync(open), true);
  assert.equal(existsSync(closed), true);

  clean([], (address) => response(address, address === url(2) ? "OPEN" : "CLOSED"));
  assert.equal(existsSync(open), true);
  assert.equal(existsSync(closed), true);
  clean([], (address) => response(address, address === url(2) ? "MERGED" : "CLOSED"));
  assert.equal(existsSync(open), false);
  assert.equal(existsSync(closed), true);
  assert.equal(existsSync(older), true);
});

test("cleanup preserves changed scratch files, unverified PR heads and failed lookups", (t) => {
  const { feature, head, record, response, cleanDetailed } = fixture(t);
  const changed = feature("changed");
  const different = feature("different");
  const offline = feature("offline");
  const healthy = feature("healthy");
  record("changed", 1);
  record("different", 2);
  record("offline", 3);
  record("healthy", 4);
  writeFileSync(join(changed, "status.md"), "Reopened\n");
  const output = cleanDetailed([], (address) => {
    if (address === url(3)) throw new Error("GitHub unavailable");
    return response(address, "MERGED", address === url(2) ? (head[0] === "a" ? "b" : "a").repeat(40) : head);
  });
  assert.match(output.failures.join("\n"), /offline.*GitHub unavailable/);
  assert.match(output.output.join("\n"), /healthy: removed/);
  assert.equal(existsSync(changed), true);
  assert.equal(existsSync(different), true);
  assert.equal(existsSync(offline), true);
  assert.equal(existsSync(healthy), false);
});

test("bulk cleanup reports operational failures to stderr and exits unsuccessfully after processing other features", { skip: process.platform === "win32" }, (t) => {
  const { repo, env, head, feature, record } = fixture(t);
  const offline = feature("offline");
  const merged = feature("merged");
  record("offline", 1);
  record("merged", 2);
  const bin = join(repo, "bin");
  mkdirSync(bin);
  const windows = process.platform === "win32";
  const helper = join(bin, "gh-fixture.mjs");
  writeFileSync(helper, `const url = process.argv.find(value => value.includes('/pull/'));\nif (url.endsWith('/1')) { console.error('GitHub unavailable'); process.exit(1); }\nconsole.log(JSON.stringify({ url, state: 'MERGED', headRefOid: process.env.AGENTKIT_TEST_HEAD }));\n`);
  const gh = join(bin, windows ? "gh.cmd" : "gh");
  writeFileSync(gh, windows
    ? '@echo off\r\n"%AGENTKIT_TEST_NODE%" "%AGENTKIT_TEST_GH_HELPER%" %*\r\n'
    : '#!/bin/sh\nexec "$AGENTKIT_TEST_NODE" "$AGENTKIT_TEST_GH_HELPER" "$@"\n');
  if (!windows) chmodSync(gh, 0o755);
  const result = spawnSync(process.execPath, [fileURLToPath(runtime), "clean"], {
    cwd: repo, encoding: "utf8", env: { ...env, PATH: `${bin}${process.platform === "win32" ? ";" : ":"}${env.PATH}`, PATHEXT: windows ? ".EXE;.CMD" : env.PATHEXT, AGENTKIT_TEST_HEAD: head, AGENTKIT_TEST_NODE: process.execPath, AGENTKIT_TEST_GH_HELPER: helper },
  });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /merged: removed after merge/);
  assert.match(result.stderr, /offline: .*GitHub unavailable/);
  assert.equal(existsSync(offline), true);
  assert.equal(existsSync(merged), false);
});

test("cleanup preserves tracked files and nested repositories and rejects symlinked feature directories", (t) => {
  const { repo, git, feature, record, response, clean } = fixture(t);
  const tracked = feature("tracked");
  const nested = feature("nested");
  record("tracked", 1);
  record("nested", 2);
  git("add", "-f", ".scratch/tracked/status.md");
  mkdirSync(join(nested, "worktree"));
  writeFileSync(join(nested, "worktree", ".git"), "gitdir: example\n");
  if (process.platform !== "win32") {
    symlinkSync(tracked, join(repo, ".scratch", "alias"), "dir");
    assert.throws(() => clean(["alias"], response), /directory/);
  }
  assert.throws(() => clean(["../tracked"], response), /feature slug/);
  clean([], response);
  assert.equal(existsSync(tracked), true);
  assert.equal(existsSync(nested), true);
});

test("record requires the checkout head to match the verified PR and does not accept a different PR response", (t) => {
  const { repo, env, head, feature, response, clean } = fixture(t);
  const folder = feature("feature");
  const args = ["record", "feature", url(1), head];
  assert.throws(() => runScratchCleanup(args, repo, () => response(url(2)), env), /different pull request/);
  assert.throws(() => runScratchCleanup(args, repo, () => response(url(1), "OPEN", "1".repeat(40)), env), /head/);
  clean([], () => assert.fail("An unrecorded feature must not query GitHub"));
  assert.equal(existsSync(folder), true);
});

test("record preserves an existing invalid receipt and cannot rebind a verified receipt", (t) => {
  const { feature, record } = fixture(t);
  const invalid = join(feature("invalid"), ".ship-pr.json");
  writeFileSync(invalid, "Keep this file\n");
  assert.throws(() => record("invalid", 1));
  assert.equal(readFileSync(invalid, "utf8"), "Keep this file\n");

  const verified = join(feature("verified"), ".ship-pr.json");
  record("verified", 1);
  assert.throws(() => record("verified", 2), /different pull request/);
  assert.equal(JSON.parse(readFileSync(verified, "utf8")).url, url(1));
});

test("cleanup preserves edits made during the lookup and file permission changes", (t) => {
  const { feature, record, response, cleanDetailed, clean } = fixture(t);
  const editing = feature("editing");
  record("editing", 1);
  const output = cleanDetailed([], (address) => {
    writeFileSync(join(editing, "new-work.md"), "New work\n");
    return response(address);
  });
  assert.match(output.failures.join("\n"), /changed while checking/);
  assert.equal(existsSync(join(editing, "new-work.md")), true);

  if (process.platform !== "win32") {
    const mode = feature("mode");
    const directoryMode = feature("directory-mode");
    record("mode", 2);
    record("directory-mode", 3);
    chmodSync(join(mode, "status.md"), 0o700);
    chmodSync(directoryMode, (statSync(directoryMode).mode & 0o777) ^ 0o010);
    clean([], response);
    assert.equal(existsSync(mode), true);
    assert.equal(existsSync(directoryMode), true);
  }
});

test("receipt refresh cannot authorize changed scratch contents", (t) => {
  const { repo, env, git, feature, record, response, clean } = fixture(t);
  const folder = feature("feature");
  record("feature", 1);
  writeFileSync(join(folder, "new-work.md"), "Follow-up work\n");
  assert.throws(() => record("feature", 1), /changed since verification/);
  clean([], response);
  assert.equal(existsSync(folder), true);

  git("-c", "user.name=Agentkit", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", "Reverified");
  const next = git("rev-parse", "HEAD");
  const refresh = () =>
    runScratchCleanup(["record", "feature", url(1), next], repo, (address) => response(address, "OPEN", next), env);
  assert.throws(refresh, /changed since verification/);
  unlinkSync(join(folder, "new-work.md"));
  refresh();
  clean([], (address) => response(address, "MERGED", next));
  assert.equal(existsSync(folder), false);
});

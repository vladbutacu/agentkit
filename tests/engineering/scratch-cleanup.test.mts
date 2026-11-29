import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test, type TestContext } from "node:test";

const runtime = new URL("../../skills/repo-ops/scripts/scratch-cleanup.mjs", import.meta.url);
const { runScratchCleanup } = await import(runtime.href) as {
  runScratchCleanup: (args: string[], cwd: string, query: (url: string) => unknown) => string[];
};
const url = (number: number) => `https://github.com/owner/repo/pull/${number}`;

function fixture(t: TestContext) {
  const repo = mkdtempSync(join(tmpdir(), "agentkit-scratch-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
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
    runScratchCleanup(["record", slug, url(number), head], repo, (address) => response(address, "OPEN"));
  const clean = (args: string[], query: (address: string) => unknown) =>
    runScratchCleanup(["clean", ...args], repo, query);
  return { repo, git, head, feature, response, record, clean };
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
  const { feature, head, record, response, clean } = fixture(t);
  const changed = feature("changed");
  const different = feature("different");
  const offline = feature("offline");
  const healthy = feature("healthy");
  record("changed", 1);
  record("different", 2);
  record("offline", 3);
  record("healthy", 4);
  writeFileSync(join(changed, "status.md"), "Reopened\n");
  const output = clean([], (address) => {
    if (address === url(3)) throw new Error("GitHub unavailable");
    return response(address, "MERGED", address === url(2) ? (head[0] === "a" ? "b" : "a").repeat(40) : head);
  });
  assert.match(output.join("\n"), /offline.*GitHub unavailable/);
  assert.equal(existsSync(changed), true);
  assert.equal(existsSync(different), true);
  assert.equal(existsSync(offline), true);
  assert.equal(existsSync(healthy), false);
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
  const { repo, head, feature, response, clean } = fixture(t);
  const folder = feature("feature");
  const args = ["record", "feature", url(1), head];
  assert.throws(() => runScratchCleanup(args, repo, () => response(url(2))), /different pull request/);
  assert.throws(() => runScratchCleanup(args, repo, () => response(url(1), "OPEN", "1".repeat(40))), /head/);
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
  const { feature, record, response, clean } = fixture(t);
  const editing = feature("editing");
  record("editing", 1);
  const output = clean([], (address) => {
    writeFileSync(join(editing, "new-work.md"), "New work\n");
    return response(address);
  });
  assert.match(output.join("\n"), /changed while checking/);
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
  const { repo, git, feature, record, response, clean } = fixture(t);
  const folder = feature("feature");
  record("feature", 1);
  writeFileSync(join(folder, "new-work.md"), "Follow-up work\n");
  assert.throws(() => record("feature", 1), /changed since verification/);
  clean([], response);
  assert.equal(existsSync(folder), true);

  git("-c", "user.name=Agentkit", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", "Reverified");
  const next = git("rev-parse", "HEAD");
  const refresh = () =>
    runScratchCleanup(["record", "feature", url(1), next], repo, (address) => response(address, "OPEN", next));
  assert.throws(refresh, /changed since verification/);
  unlinkSync(join(folder, "new-work.md"));
  refresh();
  clean([], (address) => response(address, "MERGED", next));
  assert.equal(existsSync(folder), false);
});

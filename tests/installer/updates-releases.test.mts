import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { main as noticeMain } from "../../src/installer/updates/notice-entry.mts";
import { checkForCachedUpdate, checkForUpdate } from "../../src/installer/updates/notice.mts";
import {
  compareVersions, describe, exactCheckoutTag, exactTag, isGitAncestor, latestPublishedRelease, publishedReleases, shellQuote, version,
} from "../../src/installer/updates/releases.mts";
import { installerDependencyManifest, parseInstallerDependencies } from "../../src/installer/updates/runtime-manifest.mts";

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function commit(cwd: string, message: string): string {
  git(cwd, "commit", "--allow-empty", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
}

// An origin with v1.0.0 (annotated), v1.1.0 (lightweight) on main and v9.0.0 on a side branch, cloned to `local`.
function releaseFixture(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit updates releases "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  const local = join(root, "local");
  mkdirSync(origin);
  git(origin, "init", "-q", "-b", "main");
  const first = commit(origin, "first");
  git(origin, "tag", "-a", "v1.0.0", "-m", "one");
  const second = commit(origin, "second");
  git(origin, "tag", "v1.1.0");
  git(origin, "checkout", "-q", "-b", "side");
  const side = commit(origin, "side only");
  git(origin, "tag", "not-a-release");
  git(origin, "tag", "v01.0.0");
  git(origin, "tag", "v9.0.0");
  git(origin, "tag", "v99999999999999999999.0.0");
  git(origin, "checkout", "-q", "main");
  git(root, "clone", "-q", origin, local);
  git(local, "fetch", "-q", "--tags", "origin", "refs/heads/side:refs/remotes/origin/side");
  return { root, origin, local, first, second, side, checkout: ["-C", local] as string[] };
}

test("version parsing accepts only plain numeric triples and compares by part", () => {
  assert.deepEqual(version("1.20.3"), [1, 20, 3]);
  for (const bad of ["1.2", "01.2.3", "1.2.3-rc1", "v1.2.3", "99999999999999999999.0.0", ""]) assert.equal(version(bad), undefined);
  assert.ok(compareVersions([1, 0, 0], [0, 9, 9]) > 0);
  assert.ok(compareVersions([1, 1, 0], [1, 2, 0]) < 0);
  assert.ok(compareVersions([1, 1, 1], [1, 1, 0]) > 0);
  assert.equal(compareVersions([1, 1, 1], [1, 1, 1]), 0);
});

test("shell quoting survives embedded single quotes", () => {
  assert.equal(shellQuote("a b"), "'a b'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");
});

test("tags and ancestry come from Git and unexpected Git failures are reported", (t) => {
  const kit = releaseFixture(t);
  assert.equal(exactTag(kit.local), "v1.1.0");
  assert.equal(exactCheckoutTag(kit.checkout), "v1.1.0");
  git(kit.local, "checkout", "-q", "--detach", kit.first);
  assert.equal(describe(kit.checkout, "--abbrev=0"), "v1.0.0");
  git(kit.local, "checkout", "-q", "--detach", kit.second);
  git(kit.local, "tag", "-d", "v1.1.0");
  assert.equal(exactCheckoutTag(kit.checkout), undefined);
  assert.throws(() => describe(kit.checkout, "--match", "[", "HEAD"), /Git describe failed/);
  assert.throws(() => describe(["-C", join(kit.root, "missing")]), /Git describe failed \(\d+\)/);

  assert.equal(isGitAncestor(kit.checkout, kit.first, kit.second, "ancestry"), true);
  assert.equal(isGitAncestor(kit.checkout, kit.second, kit.first, "ancestry"), false);
  assert.throws(() => isGitAncestor(kit.checkout, "refs/missing", kit.first, "Ancestry check"), /Ancestry check \(\d+\)/);
  assert.throws(() => isGitAncestor(["-C", join(kit.root, "missing")], "a", "b", "Ancestry check"), /Ancestry check/);
});

test("published releases ignore malformed tags and only releases reachable from origin/main are latest", (t) => {
  const kit = releaseFixture(t);
  const releases = publishedReleases(kit.checkout);
  assert.deepEqual(releases.map((release) => release.tag), ["v9.0.0", "v1.1.0", "v1.0.0"]);
  // An annotated tag publishes the peeled commit rather than the tag object.
  assert.equal(releases.find((release) => release.tag === "v1.0.0")?.commit, kit.first);
  assert.equal(latestPublishedRelease(kit.checkout)?.tag, "v1.1.0");
  assert.equal(latestPublishedRelease(kit.checkout, [])?.tag, undefined);
  assert.equal(latestPublishedRelease(kit.checkout, releases.filter((release) => release.tag === "v9.0.0")), undefined);
});

test("the installer dependency manifest lists safe unique runtime modules", () => {
  assert.equal(installerDependencyManifest, "hooks/runtime/install-dependencies.json");
  assert.deepEqual(parseInstallerDependencies('["a.mjs","sub/b.js","x.y/c.cjs"]'), ["a.mjs", "sub/b.js", "x.y/c.cjs"]);
  for (const bad of ["not json", "{}", '[1]', '["../a.mjs"]', '["a/../b.mjs"]', '["a.txt"]', '["a.mjs","a.mjs"]', '["/abs.mjs"]']) {
    assert.throws(() => parseInstallerDependencies(bad), /Invalid installer runtime dependency manifest/, bad);
  }
});

test("the update notice names a newer release, caches the answer and survives broken caches", (t) => {
  const kit = releaseFixture(t);
  git(kit.local, "checkout", "-q", "--detach", kit.first);
  const marker = join(kit.root, "state", "nested", "notice.json");
  const message = checkForUpdate(kit.local);
  assert.match(message, /^agentkit v1\.1\.0 available \(running v1\.0\.0\)\. Run: node '.*install\.mjs' --update$/);

  assert.equal(checkForCachedUpdate(kit.local, marker, 1_000_000), message);
  assert.deepEqual(JSON.parse(readFileSync(marker, "utf8")), { checked: 1_000_000, message });
  // Within the check period the cached text answers without asking Git again.
  rmSync(join(kit.local, ".git"), { recursive: true, force: true });
  assert.equal(checkForCachedUpdate(kit.local, marker, 1_000_100), message);
  // A cache without a message returns an empty notice, and a stale one asks again and fails quietly.
  writeFileSync(marker, JSON.stringify({ checked: 1_000_100 }));
  assert.equal(checkForCachedUpdate(kit.local, marker, 1_000_200), "");
  assert.equal(checkForCachedUpdate(kit.local, marker, 9_000_000), "");
  // Malformed or non-object caches count as never checked.
  for (const text of ["{ not json", "null", "5"]) {
    writeFileSync(marker, text);
    assert.equal(checkForCachedUpdate(kit.local, marker, 9_000_000), "");
  }
  writeFileSync(marker, JSON.stringify({ checked: "x", message: 5 }));
  assert.equal(checkForCachedUpdate(kit.local, marker, 1), "");
  // A directory where the cache file should be is a read error and still yields no notice.
  rmSync(marker);
  mkdirSync(marker);
  assert.equal(checkForCachedUpdate(kit.local, marker, 9_000_000), "");
});

test("an unwritable notice cache is reported once and the notice is still returned", (t) => {
  const kit = releaseFixture(t);
  git(kit.local, "checkout", "-q", "--detach", kit.first);
  const blocker = join(kit.root, "blocker");
  writeFileSync(blocker, "file");
  const errors: string[] = [];
  t.mock.method(console, "error", (text: string) => { errors.push(text); });
  const message = checkForCachedUpdate(kit.local, join(blocker, "notice.json"), 5_000_000);
  assert.match(message, /v1\.1\.0 available/);
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /could not cache the update notice/);
});

test("the current release and releases already contained in HEAD produce no notice", (t) => {
  const kit = releaseFixture(t);
  assert.equal(checkForUpdate(kit.local), "");
  git(kit.local, "checkout", "-q", "--detach", kit.second);
  git(kit.local, "tag", "-d", "v1.1.0");
  assert.equal(checkForUpdate(kit.local), "");
});

test("the notice entry prints a message only when both arguments are present", (t) => {
  const kit = releaseFixture(t);
  git(kit.local, "checkout", "-q", "--detach", kit.first);
  const lines: string[] = [];
  t.mock.method(console, "log", (text: string) => { lines.push(text); });
  noticeMain([kit.local]);
  noticeMain([]);
  assert.deepEqual(lines, []);
  const marker = join(kit.root, "notice.json");
  noticeMain([kit.local, marker]);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /v1\.1\.0 available/);
  git(kit.local, "checkout", "-q", "--detach", kit.second);
  rmSync(marker);
  noticeMain([kit.local, marker]);
  assert.equal(lines.length, 1);
  assert.equal(existsSync(marker), true);
});

test("the notice entry runs as a program when started directly", (t) => {
  const kit = releaseFixture(t);
  const script = new URL("../../src/installer/updates/notice-entry.mts", import.meta.url);
  const result = spawnSync(process.execPath, [script.pathname.replace(/^\/([A-Za-z]:)/, "$1"), kit.local, join(kit.root, "n.json")], {
    encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
});

// A fake `git` placed first on PATH replaces every Git command for the rest of the test.
function fakeGit(t: TestContext, script: string): void {
  const bin = mkdtempSync(join(realpathSync(tmpdir()), "agentkit fake git "));
  writeFileSync(join(bin, "git"), `#!/bin/sh\n${script}\n`);
  chmodSync(join(bin, "git"), 0o755);
  const previous = process.env.PATH;
  process.env.PATH = [bin, previous ?? ""].join(delimiter);
  t.after(() => {
    process.env.PATH = previous;
    rmSync(bin, { recursive: true, force: true });
  });
}

test("a remote that lists a tag twice keeps the first entry unless the peeled commit follows", { skip: process.platform === "win32" }, (t) => {
  const a = "a".repeat(40);
  const b = "b".repeat(64);
  const c = "c".repeat(40);
  fakeGit(t, [
    "printf '%s\\n' \\",
    `  '${a}\trefs/tags/v1.0.0' '${b}\trefs/tags/v1.0.0' '${c}\trefs/tags/v1.0.0^{}' \\`,
    `  '${a}\trefs/tags/v2.0.0' '${b}\trefs/heads/main'`,
  ].join("\n"));
  assert.deepEqual(publishedReleases(["-C", "x"]).map(({ tag, commit }) => [tag, commit]), [["v2.0.0", a], ["v1.0.0", c]]);
});

test("silent Git failures still produce a readable error", { skip: process.platform === "win32" }, (t) => {
  fakeGit(t, "exit 3");
  assert.throws(() => describe(["-C", "x"], "--exact-match", "HEAD"), /Git describe failed \(3\): git exited 3/);
  assert.throws(() => isGitAncestor(["-C", "x"], "a", "b", "Ancestry check"), /Ancestry check \(3\): unknown error/);
});

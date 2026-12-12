import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { isolatedGitEnvironment } from "../git-fixture.mts";
import { messageOf, runScratchCleanup } from "../../skills/repo-ops/scripts/scratch-cleanup.mts";

const url = (number: number) => `https://github.com/owner/repo/pull/${number}`;
const RECEIPT = ".ship-pr.json";
const posixShell = process.platform !== "win32";

function fixture(t: TestContext) {
  const repo = mkdtempSync(join(tmpdir(), "agentkit-scratch-gaps-"));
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
  const answer = (address: string, state = "MERGED", oid = head) => ({ url: address, state, headRefOid: oid });
  const run = (args: string[], query: (address: string) => unknown = (address) => answer(address, "OPEN"), environment = env) =>
    runScratchCleanup(args, repo, query, environment);
  const record = (slug: string, number = 1, query?: (address: string) => unknown) =>
    run(["record", slug, url(number), head], query).output;
  return { repo, env, git, head, feature, answer, run, record };
}

test("an error prints its message and any other thrown value prints as text", () => {
  assert.equal(messageOf(new Error("boom")), "boom");
  assert.equal(messageOf("plain"), "plain");
});

test("arguments that are not a record or clean request are usage errors", (t) => {
  const { run, head } = fixture(t);
  for (const args of [[], ["other"], ["record"], ["record", "f", url(1)], ["record", "f", url(1), head, "extra"],
    ["clean", "f", "extra"], ["record", "", url(1), head]]) {
    assert.throws(() => run(args), /Usage: scratch-cleanup\.mjs|feature slug/, args.join(" "));
  }
  assert.throws(() => run(["clean", "Not_A_Slug"]), /Expected a feature slug under \.scratch\//);
});

test("a missing program or a silent failing program is reported", { skip: !posixShell }, (t) => {
  const { repo, env, feature, head } = fixture(t);
  feature("f");
  const bin = join(repo, "bin");
  mkdirSync(bin);
  const gh = join(bin, "gh");
  writeFileSync(gh, "#!/bin/sh\nexit 4\n");
  chmodSync(gh, 0o755);
  const withGh = { ...env, PATH: `${bin}:${env.PATH}` };
  // record takes the default lookup, which runs gh.
  assert.throws(() => runScratchCleanup(["record", "f", url(1), head], repo, undefined, withGh), /gh exited with 4/);
  const withoutGit = { ...env, PATH: bin };
  assert.throws(() => runScratchCleanup(["record", "f", url(1), head], repo, undefined, withoutGit), /ENOENT/);
});

test("the default lookup reads the pull request that gh prints", { skip: !posixShell }, (t) => {
  const { repo, env, feature, head } = fixture(t);
  feature("f");
  const bin = join(repo, "bin");
  mkdirSync(bin);
  const gh = join(bin, "gh");
  writeFileSync(gh, `#!/bin/sh\necho '{"url":"${url(1)}","state":"OPEN","headRefOid":"${head}"}'\n`);
  chmodSync(gh, 0o755);
  const output = runScratchCleanup(["record", "f", url(1), head], repo, undefined, { ...env, PATH: `${bin}:${env.PATH}` }).output;
  assert.deepEqual(output, [`f: recorded ${url(1)}`]);
});

test("a pull request answer must name a known state and the same pull request", (t) => {
  const { record, feature, answer } = fixture(t);
  feature("f");
  assert.throws(() => record("f", 1, (address) => answer(address, "DRAFT")), /unknown pull request state/);
  assert.throws(() => record("f", 1, () => null), /different pull request/);
  assert.throws(() => record("f", 1, (address) => answer(address, "CLOSED")), /closed without merging/);
  assert.equal(existsSync(join(feature("f"), RECEIPT)), false);
});

test("a feature must be an ignored, untracked, plain folder with a status file", (t) => {
  const { repo, feature, record, git } = fixture(t);
  assert.throws(() => record("absent"), /Feature must be a real directory inside \.scratch\//);
  mkdirSync(join(repo, ".scratch"));
  assert.throws(() => record("absent"), /Feature must be a real directory/);
  writeFileSync(join(repo, ".scratch", "plain"), "file");
  assert.throws(() => record("plain"), /Feature must be a real directory/);
  const bare = join(repo, ".scratch", "bare");
  mkdirSync(bare);
  assert.throws(() => record("bare"), /missing a regular status\.md/);
  if (posixShell) {
    symlinkSync(join(bare, "elsewhere"), join(bare, "status.md"));
    assert.throws(() => record("bare"), /missing a regular status\.md/);
    const odd = feature("odd");
    symlinkSync(odd, join(odd, "loop"));
    assert.throws(() => record("odd"), /Unsupported scratch entry: loop/);
  }
  const nested = feature("nested");
  mkdirSync(join(nested, "A"));
  writeFileSync(join(nested, "A", ".GIT"), "x");
  assert.throws(() => record("nested"), /nested Git repository/);
  const tracked = feature("tracked");
  git("add", "-f", ".scratch/tracked/status.md");
  assert.throws(() => record("tracked"), /tracked files/);
  writeFileSync(join(repo, ".gitignore"), "");
  assert.throws(() => record("nested"), /nested|exited|ignored/i);
  assert.ok(existsSync(tracked));
});

test("a checkout at another commit cannot record", (t) => {
  const { repo, env, feature } = fixture(t);
  feature("f");
  assert.throws(() => runScratchCleanup(["record", "f", url(1), "b".repeat(40)], repo, () => null, env), /Checkout head differs/);
});

test("recording again with the same pull request refreshes the receipt in place", (t) => {
  const { feature, record, head } = fixture(t);
  const folder = feature("f");
  record("f", 1);
  const first = readFileSync(join(folder, RECEIPT), "utf8");
  assert.deepEqual(record("f", 1), [`f: recorded ${url(1)}`]);
  assert.equal(readFileSync(join(folder, RECEIPT), "utf8"), first);
  assert.deepEqual(readdirSync(folder).sort(), [RECEIPT, "status.md"]);
  assert.equal(JSON.parse(first).head, head);
});

test("work added while the pull request is looked up stops a first record, and a changed receipt stops a refresh", (t) => {
  const { feature, record, answer } = fixture(t);
  const folder = feature("f");
  assert.throws(() => record("f", 1, (address) => {
    writeFileSync(join(folder, "late.md"), "late");
    return answer(address, "OPEN");
  }), /changed while recording/);
  rmSync(join(folder, "late.md"));
  record("f", 1);
  assert.throws(() => record("f", 1, (address) => {
    writeFileSync(join(folder, RECEIPT), JSON.stringify({ version: 1, feature: "f", url: url(1), head: "c".repeat(40), digest: "d".repeat(64) }));
    return answer(address, "OPEN");
  }), /changed while recording/);
  assert.equal(readdirSync(folder).some((name) => name.endsWith(".tmp")), false);
});

test("receipts that are damaged, foreign or not plain files are refused", (t) => {
  const { feature, run, answer, head } = fixture(t);
  const folder = feature("f");
  const receipt = { version: 1, feature: "f", url: url(1), head, digest: "a".repeat(64) };
  const bad: [string, unknown][] = [
    ["null", null], ["version", { ...receipt, version: 2 }], ["feature", { ...receipt, feature: "other" }],
    ["url type", { ...receipt, url: 3 }], ["url", { ...receipt, url: "http://example.test/x" }],
    ["head type", { ...receipt, head: 3 }], ["head", { ...receipt, head: "xyz" }],
    ["digest type", { ...receipt, digest: 3 }], ["digest", { ...receipt, digest: "xyz" }],
  ];
  for (const [name, value] of bad) {
    writeFileSync(join(folder, RECEIPT), JSON.stringify(value));
    assert.throws(() => run(["clean", "f"], answer), /Invalid PR receipt/, name);
    assert.ok(existsSync(folder), name);
  }
  rmSync(join(folder, RECEIPT));
  mkdirSync(join(folder, RECEIPT));
  assert.throws(() => run(["clean", "f"], answer), /PR receipt must be a regular file/);
});

test("cleaning handles missing scratch folders, missing features, open pull requests and unrelated entries", (t) => {
  const { repo, feature, run, record, answer } = fixture(t);
  assert.deepEqual(run(["clean"]), { output: [], failures: [] });
  assert.throws(() => run(["clean", "f"]), /Expected a real \.scratch directory/);
  writeFileSync(join(repo, ".scratch"), "a file");
  assert.throws(() => run(["clean"]), /Expected a real \.scratch directory/);
  rmSync(join(repo, ".scratch"));
  feature("kept");
  feature("quiet");
  feature("Not_A_Slug");
  writeFileSync(join(repo, ".scratch", "loose-file"), "x");
  assert.throws(() => run(["clean", "absent"]), /Expected a real feature directory/);
  assert.deepEqual(run(["clean", "quiet"]).output, ["quiet: kept (no PR receipt)"]);
  record("kept", 1);
  const bulk = run(["clean"], (address) => answer(address, "OPEN"));
  assert.deepEqual(bulk, { output: ["kept: kept (pull request is open)"], failures: [] });
  assert.deepEqual(bulk.failures, []);
});

test("a merged feature is isolated before it is removed, and a change in that window keeps it", { skip: !posixShell }, (t) => {
  const { repo, env, feature, record, answer } = fixture(t);
  const folder = feature("f");
  record("f", 1);
  // Wraps git so that its sixth call, the one that checks the isolated copy, edits the copy first.
  const bin = join(repo, "bin");
  mkdirSync(bin);
  const real = spawnSync("sh", ["-c", "command -v git"], { env, encoding: "utf8" }).stdout.trim();
  const counter = join(repo, "git-calls");
  writeFileSync(counter, "0");
  const shim = join(bin, "git");
  writeFileSync(shim, `#!/bin/sh
count=$(($(cat "${counter}") + 1))
echo $count > "${counter}"
if [ "$count" = 6 ]; then
  for d in "${repo}"/.scratch/.agentkit-cleanup-*/f; do echo changed >> "$d/status.md"; done
fi
exec "${real}" "$@"
`);
  chmodSync(shim, 0o755);
  assert.throws(() => runScratchCleanup(["clean", "f"], repo, () => answer(url(1)), { ...env, PATH: `${bin}:${env.PATH}` }),
    /Check .*\.agentkit-cleanup-.* for the isolated scratch record \(Scratch record changed before removal\)/);
  assert.equal(existsSync(folder), false);
  const quarantine = readdirSync(join(repo, ".scratch")).find((name) => name.startsWith(".agentkit-cleanup-"));
  assert.ok(quarantine);
  assert.match(readFileSync(join(repo, ".scratch", quarantine, "f", "status.md"), "utf8"), /changed/);
});

test("a bulk clean reports a feature that throws something other than an error", (t) => {
  const { feature, run, record, answer } = fixture(t);
  feature("f");
  record("f", 1);
  const result = run(["clean"], (address) => {
    if (address === url(1)) throw "plain text failure";
    return answer(address);
  });
  assert.deepEqual(result.failures, ["f: plain text failure"]);
});

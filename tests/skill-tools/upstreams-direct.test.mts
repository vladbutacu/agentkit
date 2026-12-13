import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gitPath, main, messageOf } from "../../skills/frontend/scripts/upstreams/upstreams.mts";

const posixShell = process.platform !== "win32";
const SAVED = ["PATH", "HOME", "USERPROFILE", "XDG_CACHE_HOME", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0",
  "GIT_TERMINAL_PROMPT", "AGENTKIT_FAKE_HEAD"] as const;

/** A router folder with a lock, a local "GitHub" holding one pinned commit, and a clean environment. */
function fixture(t: TestContext, sourcePath = "skills/fixture") {
  const root = mkdtempSync(join(tmpdir(), "agentkit-upstreams-direct-"));
  const saved = SAVED.map((key) => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const source = join(root, "source");
  mkdirSync(join(source, "skills", "fixture"), { recursive: true });
  writeFileSync(join(source, "skills", "fixture", "SKILL.md"), "Fixture\n");
  mkdirSync(join(source, "skills", "bare"), { recursive: true });
  writeFileSync(join(source, "skills", "bare", "README.md"), "No skill file\n");
  git("init", "-q", source);
  git("-C", source, "add", ".");
  git("-C", source, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  const commit = git("-C", source, "rev-parse", "HEAD");
  mkdirSync(join(root, "remotes", "test"), { recursive: true });
  git("clone", "-q", "--bare", source, join(root, "remotes", "test", "repo.git"));
  const router = join(root, "router");
  mkdirSync(router);
  const lock = (skills: unknown) => writeFileSync(join(router, "upstream.lock.json"), JSON.stringify({ skills }));
  lock([{ id: "fixture", repository: "test/repo", commit, source_path: sourcePath }]);
  process.env.GIT_CONFIG_COUNT = "1";
  process.env.GIT_CONFIG_KEY_0 = `url.${pathToFileURL(join(root, "remotes")).href}/.insteadOf`;
  process.env.GIT_CONFIG_VALUE_0 = "https://github.com/";
  process.env.GIT_TERMINAL_PROMPT = "0";
  const cache = join(root, "cache");
  const run = (...args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const log = console.log;
    const error = console.error;
    console.log = (...parts: unknown[]) => { out.push(parts.join(" ")); };
    console.error = (...parts: unknown[]) => { err.push(parts.join(" ")); };
    try {
      const status = main(["--data-dir", cache, ...args], router);
      return { status, out: out.join("\n"), err: err.join("\n") };
    } finally {
      console.log = log;
      console.error = error;
    }
  };
  return { root, router, cache, commit, lock, run, git, source };
}

test("an error prints its message and any other thrown value prints as text", () => {
  assert.equal(messageOf(new Error("boom")), "boom");
  assert.equal(messageOf(7), "7");
});

test("the Git program is found on the search path by platform name, skipping folders, files and missing places", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-gitpath-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const plain = join(root, "plain");
  const dirNamedGit = join(root, "dir");
  const good = join(root, "good");
  for (const folder of [plain, dirNamedGit, good]) mkdirSync(folder);
  mkdirSync(join(dirNamedGit, "git"));
  writeFileSync(join(plain, "git"), "not executable");
  if (posixShell) chmodSync(join(plain, "git"), 0o644);
  writeFileSync(join(good, "git"), "#!/bin/sh\n");
  writeFileSync(join(good, "git.exe"), "");
  chmodSync(join(good, "git"), 0o755);
  chmodSync(join(good, "git.exe"), 0o755);
  const search = [join(root, "absent"), `"${plain}"`, dirNamedGit, good].join(delimiter);
  if (posixShell) assert.equal(gitPath({ PATH: search }, "linux"), join(good, "git"));
  assert.equal(gitPath({ PATH: search }, "win32"), join(good, "git.exe"));
  assert.equal(gitPath({ PATH: join(root, "absent") }, "linux"), undefined);
  assert.equal(gitPath({}, "linux"), undefined);
  assert.equal(typeof (gitPath() ?? ""), "string");
});

test("arguments are checked and described", (t) => {
  const { run } = fixture(t);
  const usage = "usage: upstreams.mjs [--data-dir PATH] {ensure,path,verify,doctor} [SKILL ...]";
  assert.deepEqual([run("--help").status, run("--help").out], [0, usage]);
  assert.deepEqual([run("-h").status, run("-h").out], [0, usage]);
  for (const args of [[], ["bogus"], ["path"], ["path", "a", "b"], ["doctor", "fixture"]]) {
    const result = run(...args);
    assert.deepEqual([result.status, result.err], [2, usage], args.join(" "));
  }
  const unknown = run("--bogus");
  assert.equal(unknown.status, 2);
  assert.match(unknown.err, /^upstreams: Unknown option '--bogus'/);
  const absent = run("verify", "zeta", "alpha", "zeta");
  assert.deepEqual([absent.status, absent.err], [2, "upstreams: unknown specialist skill(s): alpha, zeta"]);
});

test("the lock must list skills with exact commits, safe repositories and safe paths", (t) => {
  const { run, lock, commit, router } = fixture(t);
  const good = { id: "fixture", repository: "test/repo", commit, source_path: "skills/fixture" };
  const bad: unknown[] = [
    null, 7, { ...good, id: "" }, { ...good, id: 3 }, { ...good, repository: 3 }, { ...good, repository: "no-slash" },
    { ...good, repository: "a/.." }, { ...good, repository: "a/." }, { ...good, commit: "abc" }, { ...good, commit: 3 },
    { ...good, source_path: 3 }, { ...good, source_path: "" }, { ...good, source_path: "a//b" }, { ...good, source_path: "./a" },
    { ...good, source_path: "a/../b" }, { ...good, source_path: "a\\b" }, { ...good, source_path: "c:evil" },
  ];
  for (const entry of bad) {
    lock([entry]);
    const result = run("verify");
    assert.deepEqual([result.status, result.err], [1, "upstreams: invalid upstream lock"], JSON.stringify(entry));
  }
  for (const text of ["null", "[]", "{}", '{"skills":"x"}']) {
    writeFileSync(join(router, "upstream.lock.json"), text);
    assert.equal(run("verify").err, "upstreams: invalid upstream lock", text);
  }
});

test("doctor reports the folders it uses, with the data folder from the option, the cache variable or the home folder", (t) => {
  const { run, router, cache, root } = fixture(t);
  const doctor = run("doctor");
  assert.equal(doctor.status, 0);
  assert.match(doctor.out, new RegExp(`^router_root\\t${resolve(router).replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\ndata_root\\t`));
  assert.ok(doctor.out.includes(`data_root\t${resolve(cache)}\n`));
  assert.match(doctor.out, /\ngit\t.+\nfixture\tmissing$/);
  const other = (args: string[], router: string) => {
    const out: string[] = [];
    const log = console.log;
    console.log = (...parts: unknown[]) => { out.push(parts.join(" ")); };
    try { return { status: main(args, router), out: out.join("\n") }; } finally { console.log = log; }
  };
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  assert.ok(other(["--data-dir", "~/store", "doctor"], router).out.includes(`data_root\t${resolve(homedir(), "store")}\n`));
  assert.ok(other(["--data-dir", "~other", "doctor"], router).out.includes(`data_root\t${resolve("~other")}\n`));
  process.env.XDG_CACHE_HOME = join(root, "xdg");
  assert.ok(other(["doctor"], router).out.includes(`data_root\t${join(root, "xdg", "agentkit-frontend")}\n`));
  delete process.env.XDG_CACHE_HOME;
  assert.ok(other(["doctor"], router).out.includes(`data_root\t${join(homedir(), ".cache", "agentkit-frontend")}\n`));
  process.env.PATH = "";
  assert.match(other(["doctor"], router).out, /\ngit\tmissing\n/);
});

test("ensure fetches the pinned commit once, and path and verify use it", (t) => {
  const { run, cache, commit } = fixture(t);
  const first = run("ensure");
  assert.equal(first.status, 0, first.err);
  const folder = join(cache, "upstreams", "test", "repo", commit, "skills", "fixture");
  assert.equal(first.out, `fixture\t${folder}`);
  assert.equal(readFileSync(join(folder, "SKILL.md"), "utf8").replaceAll("\r\n", "\n"), "Fixture\n");
  assert.equal(run("path", "fixture").out, folder);
  assert.equal(run("verify").out, "fixture\tok");
  assert.equal(run("verify").status, 0);
  writeFileSync(join(folder, "SKILL.md"), "changed\n");
  const modified = run("verify");
  assert.deepEqual([modified.status, modified.out], [1, "fixture\tmodified"]);
});

test("verify names a checkout at another commit, a missing skill file, and an empty lock", (t) => {
  const { run, cache, commit, git, lock, source } = fixture(t, "skills/bare");
  const target = join(cache, "upstreams", "test", "repo", commit);
  mkdirSync(target, { recursive: true });
  git("clone", "-q", source, target);
  const other = spawnSync("git", ["-c", "user.name=F", "-c", "user.email=f@example.invalid", "-c", "commit.gpgsign=false",
    "commit", "--allow-empty", "-qm", "second"], { cwd: target, encoding: "utf8" });
  assert.equal(other.status, 0, other.stderr);
  const mismatch = run("verify");
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.out, /^fixture\tcommit-mismatch:[0-9a-f]{40}$/);
  git("-C", target, "reset", "-q", "--hard", commit);
  assert.deepEqual([run("verify").status, run("verify").out], [1, "fixture\tpath-missing"]);
  lock([]);
  assert.deepEqual([run("verify").status, run("verify").out], [1, ""]);
  assert.deepEqual([run("doctor").status], [0]);
});

test("a pinned folder without SKILL.md is an error after the fetch", (t) => {
  const { run } = fixture(t, "skills/bare");
  const result = run("path", "fixture");
  assert.equal(result.status, 1);
  assert.match(result.err, /^upstreams: pinned upstream path missing SKILL\.md: /);
});

test("a fetch that cannot find the commit leaves no partial checkout", (t) => {
  const { run, lock, cache } = fixture(t);
  lock([{ id: "fixture", repository: "test/repo", commit: "e".repeat(40), source_path: "skills/fixture" }]);
  const result = run("ensure");
  assert.equal(result.status, 1);
  assert.match(result.err, /^upstreams: /);
  const leftovers = spawnSync("find", [cache, "-name", "*.tmp-*"], { encoding: "utf8" });
  if (posixShell) assert.equal(leftovers.stdout.trim(), "");
});

test("Git problems are explained: not installed, not runnable, silent failure and a different commit", { skip: !posixShell }, (t) => {
  const { run, root, commit } = fixture(t);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const bin = join(root, "bin");
  mkdirSync(bin);
  process.env.PATH = join(root, "no-git-here");
  const missing = run("ensure");
  assert.deepEqual([missing.status, missing.err], [1, "upstreams: git is required to fetch frontend specialist skills"]);
  writeFileSync(join(bin, "git"), "#!/bin/sh\n");
  chmodSync(join(bin, "git"), 0o644);
  process.env.PATH = bin;
  const denied = run("ensure");
  assert.equal(denied.status, 1);
  assert.match(denied.err, /EACCES/);
  writeFileSync(join(bin, "git"), "#!/bin/sh\nexit 3\n");
  chmodSync(join(bin, "git"), 0o755);
  assert.equal(run("ensure").err, "upstreams: git init failed");
  writeFileSync(join(bin, "git"), `#!/bin/sh
if [ "$1" = rev-parse ]; then echo ${"f".repeat(40)}; exit 0; fi
exec "${real}" "$@"
`);
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
  const different = run("ensure");
  assert.equal(different.status, 1);
  assert.equal(different.err, `upstreams: commit verification failed for test/repo: expected ${commit}, got ${"f".repeat(40)}`);
});

test("run as a program, the script reads the lock beside its skill and sets the exit status", (t) => {
  const { cache } = fixture(t);
  const entry = fileURLToPath(new URL("../../skills/frontend/scripts/upstreams/upstreams.mts", import.meta.url));
  const help = spawnSync(process.execPath, [entry, "--help"], { encoding: "utf8" });
  assert.deepEqual([help.status, help.stdout.startsWith("usage: upstreams.mjs")], [0, true]);
  const doctor = spawnSync(process.execPath, [entry, "--data-dir", cache, "doctor"], { encoding: "utf8" });
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.match(doctor.stdout, /\tmissing\n|\tmissing$/m);
  assert.equal(spawnSync(process.execPath, [entry, "bogus"], { encoding: "utf8" }).status, 2);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs, { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { requireAutomaticCheckout, supportsNode, update } from "../../src/installer/updates/update.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import type { Tool } from "../../src/installer/paths.mts";

const posix = process.platform === "win32" ? { skip: "needs POSIX shell scripts" } : {};
const entry = join("hooks", "runtime", "install.mjs");
const node = process.versions.node;

const installer = (exit = "Number(process.env.AGENTKIT_TEST_EXIT ?? 0)") => `
import { appendFileSync } from "node:fs";
const options = { "refresh-native": { type: "boolean" }, "run-auto-update": { type: "boolean" } };
if (process.argv.includes("--help")) { console.log("Options: " + Object.keys(options).map((name) => "--" + name).join(" ")); process.exit(0); }
appendFileSync(process.env.AGENTKIT_TEST_RECEIPT, JSON.stringify(process.argv.slice(2)) + "\\n");
process.exitCode = ${exit};
`;

type Files = Record<string, string | null>;

function world(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit updates update ")));
  const saved = new Map<string, string | undefined>();
  const setEnv = (name: string, value: string | undefined) => {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  const receipt = join(root, "receipt.jsonl");
  setEnv("GIT_CONFIG_GLOBAL", join(root, "gitconfig"));
  setEnv("GIT_CONFIG_NOSYSTEM", "1");
  setEnv("GIT_TERMINAL_PROMPT", "0");
  setEnv("AGENTKIT_TEST_RECEIPT", receipt);
  setEnv("AGENTKIT_TEST_EXIT", undefined);
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
      "-c", "tag.gpgsign=false", ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const origin = join(root, "origin");
  const repo = join(root, "installed");
  const state = join(root, "state");
  mkdirSync(origin);
  mkdirSync(state);
  git(origin, "init", "-q", "-b", "main");
  const release = (tag: string, files: Files = {}) => {
    const defaults: Files = { [entry]: installer(), ".node-version": node + "\n", "hooks/runtime/install-dependencies.json": "[]\n", version: tag };
    for (const [name, text] of Object.entries({ ...defaults, ...files })) {
      const path = join(origin, name);
      if (text === null) { rmSync(path, { force: true }); continue; }
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, text);
    }
    git(origin, "add", "-A");
    git(origin, "commit", "-q", "--allow-empty", "-m", tag);
    git(origin, "tag", tag);
    return git(origin, "rev-parse", "HEAD");
  };
  const install = (tag: string) => {
    git(root, "clone", "-q", origin, repo);
    git(repo, "checkout", "-q", "--detach", tag);
  };
  const receipts = () => existsSync(receipt) ? readFileSync(receipt, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]) : [];
  const head = () => git(repo, "rev-parse", "HEAD");
  const automatic = (extra: Record<string, unknown> = {}, tools: Tool[] = ["codex"]) =>
    update(repo, { automatic: true, state, loadTools: () => tools, ...extra } as never);
  const pendingFile = () => join(state, `pending-update-${createHash("sha256").update(realpathSync(repo)).digest("hex")}`);
  return { root, origin, repo, state, git, release, install, receipts, head, setEnv, automatic, receipt, pendingFile };
}

function failFs(t: TestContext, name: "unlinkSync" | "rmSync", when: (path: string) => boolean) {
  const real = fs[name] as (...args: unknown[]) => unknown;
  const stub = t.mock.method(fs, name, ((...args: unknown[]) => {
    if (when(String(args[0]))) throw Object.assign(new Error(`${name} refused`), { code: "EACCES" });
    return real(...args);
  }) as never);
  syncBuiltinESMExports();
  return () => { stub.mock.restore(); syncBuiltinESMExports(); };
}

test("only a newer release of the same Node.js major satisfies a requirement", () => {
  const [major, minor, patch] = node.split(".").map(Number) as [number, number, number];
  assert.equal(supportsNode(node), true);
  assert.equal(supportsNode(`${major}.0.0`), true);
  assert.equal(supportsNode(`${major}.${minor + 1}.0`), false);
  assert.equal(supportsNode(`${major + 1}.0.0`), false);
  assert.equal(supportsNode(`${major - 1}.0.0`), false);
  assert.equal(supportsNode("not a version"), false);
  assert.equal(patch >= 0, true);
});

test("a manual update checks out the newest published release and runs its installer", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  const latest = kit.release("v1.1.0");
  kit.release("v2.0.0-rc.1");
  kit.install("v1.0.0");
  assert.equal(await update(kit.repo), 0);
  assert.equal(kit.head(), latest);
  assert.deepEqual(kit.receipts(), [["--refresh-native"]]);
});

test("a manual update to a release without the Node installer falls back to install.sh", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0", { [entry]: null, "install.sh": '#!/bin/sh\necho legacy >> "$AGENTKIT_TEST_RECEIPT"\n', ".node-version": null });
  kit.install("v1.0.0");
  assert.equal(await update(kit.repo), 0);
  assert.equal(readFileSync(kit.receipt, "utf8"), "legacy\n");
});

test("a manual update refreshes the saved hosts and journals itself until the installer succeeds", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0", { [entry]: installer().replace('"refresh-native": { type: "boolean" }', '"refresh-native": { type: "boolean" }') });
  const latest = kit.git(kit.origin, "rev-parse", "HEAD");
  kit.install("v1.0.0");
  kit.setEnv("AGENTKIT_TEST_EXIT", "5");
  assert.equal(await update(kit.repo, { state: kit.state, tools: ["codex", "pi"] }), 5);
  assert.deepEqual(kit.receipts().at(-1), ["--tools", "codex,pi", "--refresh-native"]);
  const record = JSON.parse(readFileSync(kit.pendingFile(), "utf8"));
  assert.deepEqual({ version: record.version, commit: record.commit, tools: record.tools }, { version: 1, commit: latest, tools: ["codex", "pi"] });
  kit.setEnv("AGENTKIT_TEST_EXIT", undefined);
  assert.equal(await update(kit.repo, { state: kit.state }), 0);
  assert.deepEqual(kit.receipts().at(-1), ["--tools", "codex,pi", "--refresh-native"]);
  assert.equal(existsSync(kit.pendingFile()), false);
});

test("a manual update that cannot find a release or whose pending release vanished stops with a clear message", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  kit.git(kit.origin, "tag", "-d", "v1.0.0");
  await assert.rejects(update(kit.repo), /No published stable Agentkit release found on origin\/main/);
  kit.git(kit.origin, "tag", "v1.0.0");
  writeFileSync(kit.pendingFile(), JSON.stringify({ version: 1, repo: realpathSync(kit.repo), commit: "a".repeat(40), tools: ["codex"] }));
  await assert.rejects(update(kit.repo, { state: kit.state }), /Pending Agentkit update release is no longer published/);
});

test("a manual update whose installer is killed by a signal returns failure", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0", { [entry]: installer('(process.kill(process.pid, "SIGKILL"), 0)') });
  kit.install("v1.0.0");
  assert.equal(await update(kit.repo, { state: kit.state }), 1);
});

test("an installer that cannot even be started surfaces the spawn error", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  const original = process.execPath;
  Object.defineProperty(process, "execPath", { value: join(kit.root, "no-such-node"), configurable: true, writable: true });
  try { await assert.rejects(update(kit.repo), /ENOENT/); }
  finally { Object.defineProperty(process, "execPath", { value: original, configurable: true, writable: true }); }
});

test("automatic updates need installer state, a valid reviewed release and a free lock", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  await assert.rejects(update(kit.repo, { automatic: true } as never), /require installer state/);
  const reviewed = { version: "1.1.0", beforeApply: async () => undefined, afterRefresh: async () => undefined };
  await assert.rejects(kit.automatic({ reviewed: { ...reviewed, version: "x" } }), /Invalid reviewed Agentkit update/);
  await assert.rejects(update(kit.repo, { reviewed } as never), /Invalid reviewed Agentkit update/);
  const lock = acquireWriterLock(kit.state);
  assert.ok(lock);
  try {
    const lines: string[] = [];
    t.mock.method(console, "log", (text: string) => { lines.push(text); });
    assert.equal(await kit.automatic(), 0);
    assert.deepEqual(lines, ["An Agentkit update is already running"]);
    await assert.rejects(kit.automatic({ reviewed }), /An Agentkit change is already running/);
  } finally { lock.release(); }
  assert.deepEqual(kit.receipts(), []);
});

test("a reviewed automatic update for a release that is not published is refused", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  const reviewed = { version: "1.2.0", beforeApply: async () => undefined, afterRefresh: async () => undefined };
  await assert.rejects(kit.automatic({ reviewed }), /The reviewed release is no longer published/);
});

test("an automatic update installs the newest release for the saved hosts and then does nothing", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  const latest = kit.release("v1.1.0");
  kit.install("v1.0.0");
  assert.equal(await kit.automatic(), 0);
  assert.equal(kit.head(), latest);
  assert.deepEqual(kit.receipts(), [["--tools", "codex", "--refresh-native"]]);
  assert.equal(await kit.automatic(), 0);
  assert.equal(kit.receipts().length, 1);
});

test("an automatic update without valid saved hosts is refused before the checkout moves", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  const head = kit.head();
  await assert.rejects(kit.automatic({}, []), /valid saved Agentkit host selections/);
  assert.equal(kit.head(), head);
});

test("automatic updates refuse checkouts that are not pinned, clean and published", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  writeFileSync(join(kit.repo, "scratch.txt"), "edit");
  await assert.rejects(kit.automatic(), /uncommitted changes/);
  rmSync(join(kit.repo, "scratch.txt"));
  kit.git(kit.repo, "checkout", "-q", "-b", "work");
  await assert.rejects(kit.automatic(), /detached Agentkit release checkout/);
  kit.git(kit.repo, "checkout", "-q", "--detach", "v1.0.0");
  kit.git(kit.repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "local only");
  await assert.rejects(kit.automatic(), /pinned to a published Agentkit release/);
});

test("requireAutomaticCheckout accepts only a clean detached checkout at a stable tag", posix, (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  requireAutomaticCheckout(kit.repo);
  kit.git(kit.repo, "tag", "-d", "v1.0.0");
  kit.git(kit.repo, "tag", "preview");
  assert.throws(() => requireAutomaticCheckout(kit.repo), /pinned to a stable Agentkit release tag/);
  kit.git(kit.repo, "checkout", "-q", "-b", "work");
  assert.throws(() => requireAutomaticCheckout(kit.repo), /detached/);
  assert.throws(() => requireAutomaticCheckout(join(kit.root, "missing")), /ENOENT/);
});

test("an installed release that origin/main no longer contains is not offered as the latest", posix, async (t) => {
  const kit = world(t);
  kit.git(kit.origin, "commit", "-q", "--allow-empty", "-m", "base");
  kit.git(kit.origin, "checkout", "-q", "-b", "side");
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  kit.git(kit.origin, "checkout", "-q", "main");
  kit.git(kit.origin, "branch", "-q", "-D", "side");
  await assert.rejects(kit.automatic(), /No published Agentkit release found on origin\/main/);
});

test("a release that is not on origin/main is never offered", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  kit.git(kit.origin, "checkout", "-q", "-b", "side");
  kit.release("v2.0.0");
  kit.git(kit.origin, "checkout", "-q", "main");
  kit.git(kit.origin, "tag", "-d", "v1.0.0");
  kit.git(kit.origin, "branch", "-q", "-D", "side");
  await assert.rejects(kit.automatic(), /pinned to a published Agentkit release|No published Agentkit release found on origin\/main/);
});

test("automatic updates validate the release before touching the checkout", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  const head = kit.head();
  const attempt = async (tag: string, files: Files, message: RegExp) => {
    kit.release(tag, files);
    await assert.rejects(kit.automatic(), message, tag);
    assert.equal(kit.head(), head);
    assert.deepEqual(kit.receipts(), []);
  };
  await attempt("v1.1.0", { [entry]: null }, /does not include the Node\.js installer/);
  await attempt("v1.2.0", { ".node-version": null }, /Missing or invalid Node\.js requirement/);
  await attempt("v1.3.0", { ".node-version": "x\n" }, /Missing or invalid Node\.js requirement/);
  await attempt("v1.4.0", { ".node-version": `${Number(node.split(".")[0]) + 1}.0.0\n` }, /requires Node\.js .* or a newer release in the same major version/);
  await attempt("v1.5.0", { ".node-version": node + "\n", "hooks/runtime/install-dependencies.json": null }, /Missing installer runtime dependency manifest/);
  await attempt("v1.6.0", { "hooks/runtime/install-dependencies.json": '["hooks/runtime/helper.mjs"]\n' }, /Missing installer runtime dependency hooks\/runtime\/helper\.mjs/);
  await attempt("v1.7.0", { "hooks/runtime/install-dependencies.json": "[]\n", [entry]: "process.exit(3);\n" }, /installer could not start/);
  await attempt("v1.8.0", { [entry]: 'console.log("Options: --refresh-native");\n' }, /does not support --run-auto-update/);
  await attempt("v1.9.0", { [entry]: 'console.log("x".repeat(2_000_000));\n' }, /installer could not start: .*ENOBUFS/);
});

test("an automatic installer that lists its dependencies is probed with exactly those files", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0", {
    "hooks/runtime/install-dependencies.json": '["hooks/runtime/helper.mjs"]\n',
    "hooks/runtime/helper.mjs": "export const ready = true;\n",
    [entry]: installer().replace('import { appendFileSync }', 'import "./helper.mjs";\nimport { appendFileSync }'),
  });
  kit.install("v1.0.0");
  assert.equal(await kit.automatic(), 0);
  assert.equal(kit.receipts().length, 1);
});

test("a failing automatic installer keeps a pending record that the next run finishes", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  const latest = kit.release("v1.1.0");
  kit.install("v1.0.0");
  kit.setEnv("AGENTKIT_TEST_EXIT", "7");
  assert.equal(await kit.automatic({}, ["codex", "pi"]), 7);
  assert.deepEqual(JSON.parse(readFileSync(kit.pendingFile(), "utf8")).tools, ["codex", "pi"]);
  kit.setEnv("AGENTKIT_TEST_EXIT", undefined);
  // The record's own hosts win over what is selected now, and it finishes even though HEAD is already the newest release.
  assert.equal(await kit.automatic({}, ["cursor"]), 0);
  assert.deepEqual(kit.receipts().at(-1), ["--tools", "codex,pi", "--refresh-native"]);
  assert.equal(kit.head(), latest);
  assert.equal(existsSync(kit.pendingFile()), false);
});

test("reviewed updates: a vanished release, a different pending release and a broken selection are refused", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.release("v1.2.0");
  kit.install("v1.0.0");
  const events: string[] = [];
  const reviewed = (version: string) => ({ version, beforeApply: async () => { events.push("before"); }, afterRefresh: async () => { events.push("after"); } });
  await assert.rejects(kit.automatic({ reviewed: reviewed("9.9.9") }), /reviewed release is no longer published/);
  await assert.rejects(kit.automatic({ reviewed: reviewed("1.1.0") }, ["bogus" as Tool]), /valid saved Agentkit host selections/);
  kit.setEnv("AGENTKIT_TEST_EXIT", "6");
  assert.equal(await kit.automatic({ reviewed: reviewed("1.1.0") }), 6);
  kit.setEnv("AGENTKIT_TEST_EXIT", undefined);
  await assert.rejects(kit.automatic({ reviewed: reviewed("1.2.0") }), /Finish the pending Agentkit update before selecting another release/);
  assert.equal(await kit.automatic({ reviewed: reviewed("1.1.0") }), 0);
  assert.deepEqual(events, ["before", "before", "after"]);
});

test("a reviewed update without selected hosts only moves the checkout", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  const second = kit.release("v1.1.0");
  kit.install("v1.0.0");
  const events: string[] = [];
  const reviewed = { version: "1.1.0", beforeApply: async () => { events.push("before"); }, afterRefresh: async () => { events.push("after"); } };
  assert.equal(await kit.automatic({ reviewed }, []), 0);
  assert.equal(kit.head(), second);
  assert.deepEqual(events, ["before", "after"]);
  assert.deepEqual(kit.receipts(), []);
});

test("a reviewed update with hosts runs the installer and the after hook", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  const events: string[] = [];
  const reviewed = { version: "1.1.0", beforeApply: async () => { events.push("before"); }, afterRefresh: async () => { events.push("after"); } };
  assert.equal(await kit.automatic({ reviewed }), 0);
  assert.deepEqual(events, ["before", "after"]);
  assert.equal(kit.receipts().length, 1);
});

test("a legacy pending record that names the current commit is retried", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.install("v1.0.0");
  writeFileSync(kit.pendingFile(), kit.head() + "\n");
  assert.equal(await kit.automatic(), 0);
  assert.equal(kit.receipts().length, 1);
  assert.equal(existsSync(kit.pendingFile()), false);
});

test("a malformed pending record stops the update", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  const file = kit.pendingFile();
  const good = { version: 1, repo: realpathSync(kit.repo), commit: "a".repeat(40), tools: ["codex"] };
  const cases: [string, RegExp][] = [
    ["not json", /Invalid pending Agentkit update record/], ["[]", /Invalid pending Agentkit update record/], ["null", /Invalid pending Agentkit update record/],
    [JSON.stringify({ ...good, version: 2 }), /does not match this installation/], [JSON.stringify({ ...good, repo: "/elsewhere" }), /does not match this installation/],
    [JSON.stringify({ ...good, commit: "abc" }), /does not match this installation/], [JSON.stringify({ ...good, tools: ["bogus"] }), /does not match this installation/],
    [JSON.stringify({ ...good, commit: 5 }), /does not match this installation/],
  ];
  for (const [text, message] of cases) {
    writeFileSync(file, text);
    await assert.rejects(kit.automatic(), message, text);
  }
  rmSync(file);
  symlinkSync(join(kit.root, "elsewhere"), file);
  await assert.rejects(kit.automatic(), /Invalid pending Agentkit update record/);
  rmSync(file);
  writeFileSync(file, JSON.stringify({ ...good, commit: "b".repeat(40) }));
  await assert.rejects(kit.automatic(), /Pending Agentkit update release is no longer published/);
  assert.deepEqual(kit.receipts(), []);
});

test("an update failure and a lock release failure are reported together", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  const restore = failFs(t, "unlinkSync", (path) => path.includes("update.lock"));
  try {
    kit.setEnv("AGENTKIT_TEST_EXIT", "3");
    await assert.rejects(kit.automatic(), (error: unknown) => error instanceof AggregateError && /Could not release Agentkit update lock/.test(error.message)
      && /exited with status 3/.test(String(error.errors[0])));
    kit.setEnv("AGENTKIT_TEST_EXIT", undefined);
    rmSync(join(kit.state, "update.lock"), { recursive: true });
    await assert.rejects(kit.automatic(), (error: unknown) => error instanceof Error && !(error instanceof AggregateError)
      && /Could not release Agentkit update lock/.test(error.message) && error.cause instanceof Error);
  } finally { restore(); }
});

test("a manual update whose installer exits non-zero returns that status after releasing the lock", posix, async (t) => {
  const kit = world(t);
  kit.release("v1.0.0");
  kit.release("v1.1.0");
  kit.install("v1.0.0");
  kit.setEnv("AGENTKIT_TEST_EXIT", "4");
  assert.equal(await update(kit.repo, { state: kit.state }), 4);
  assert.equal(existsSync(join(kit.state, "update.lock")), false);
});

function archiveWorld(t: TestContext, newest: Files = {}) {
  const kit = world(t);
  const releases = join(kit.root, "archives");
  const make = (version: string, files: Files = {}) => {
    const defaults: Files = {
      ".agentkit-package": "agentkit\n", ".codex-plugin/plugin.json": JSON.stringify({ name: "agentkit", version }),
      [entry]: installer(), ".node-version": node + "\n", "hooks/runtime/install-dependencies.json": "[]\n",
    };
    for (const [name, text] of Object.entries({ ...defaults, ...files })) {
      if (text === null) continue;
      const path = join(releases, version, name);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, text);
    }
  };
  make("1.0.0");
  make("1.1.0", newest);
  const installed = join(kit.root, "home", ".agentkit");
  fs.cpSync(join(releases, "1.0.0"), installed, { recursive: true });
  const source = {
    latest: async () => ({ version: "1.1.0", digest: "fixture", size: 1 }),
    published: async (version: string) => ({ version, digest: "fixture", size: 1 }),
    stage: async ({ version }: { version: string }, directory: string) => {
      fs.cpSync(join(releases, version), join(directory, "agentkit"), { recursive: true });
      return join(directory, "agentkit");
    },
  };
  return { ...kit, installed, source, version: () => JSON.parse(readFileSync(join(installed, ".codex-plugin", "plugin.json"), "utf8")).version as string };
}

test("an archive update needs installer state", posix, async (t) => {
  const kit = archiveWorld(t);
  await assert.rejects(update(kit.installed, { archive: true, archiveSource: kit.source }), /archive updates require installer state/);
});

test("a manual archive update validates the release and refreshes the chosen hosts", posix, async (t) => {
  const kit = archiveWorld(t, { "hooks/runtime/install-dependencies.json": '["hooks/runtime/helper.mjs"]\n', "hooks/runtime/helper.mjs": "export {};\n",
    [entry]: installer().replace("import { appendFileSync }", 'import "./helper.mjs";\nimport { appendFileSync }') });
  assert.equal(await update(kit.installed, { state: kit.state, tools: ["codex"], archiveSource: kit.source }), 0);
  assert.equal(kit.version(), "1.1.0");
  assert.deepEqual(kit.receipts(), [["--refresh-native", "--tools", "codex"]]);
});

test("a manual archive update with no chosen hosts refreshes without a host list", posix, async (t) => {
  const kit = archiveWorld(t);
  assert.equal(await update(kit.installed, { state: kit.state, archiveSource: kit.source }), 0);
  assert.deepEqual(kit.receipts(), [["--refresh-native"]]);
});

test("an archive release needing a newer Node.js or missing its installer files is refused and nothing changes", posix, async (t) => {
  const major = Number(node.split(".")[0]);
  const tooNew = archiveWorld(t, { ".node-version": `${major + 1}.0.0\n` });
  await assert.rejects(update(tooNew.installed, { state: tooNew.state, archiveSource: tooNew.source }), /requires Node\.js .* same major version/);
  assert.equal(tooNew.version(), "1.0.0");
  const noManifest = archiveWorld(t, { "hooks/runtime/install-dependencies.json": null });
  await assert.rejects(update(noManifest.installed, { state: noManifest.state, archiveSource: noManifest.source }), /ENOENT/);
  assert.equal(noManifest.version(), "1.0.0");
});

test("a reviewed archive update without hosts replaces the files and skips the host refresh", posix, async (t) => {
  const kit = archiveWorld(t);
  const events: string[] = [];
  const reviewed = { version: "1.1.0", beforeApply: async () => { events.push("before"); }, afterRefresh: async () => { events.push("after"); } };
  assert.equal(await update(kit.installed, { automatic: true, state: kit.state, loadTools: () => [], archive: true, archiveSource: kit.source, reviewed }), 0);
  assert.equal(kit.version(), "1.1.0");
  assert.deepEqual(events, ["before", "after"]);
  assert.deepEqual(kit.receipts(), []);
});

test("an automatic archive update refuses to run without saved hosts", posix, async (t) => {
  const kit = archiveWorld(t);
  await assert.rejects(update(kit.installed, { automatic: true, state: kit.state, loadTools: () => [], archiveSource: kit.source }),
    /valid saved Agentkit host selections/);
  assert.equal(kit.version(), "1.0.0");
});

test("an archive host refresh that is killed reports failure", posix, async (t) => {
  const killed = archiveWorld(t, { [entry]: installer('(process.kill(process.pid, "SIGKILL"), 0)') });
  assert.equal(await update(killed.installed, { state: killed.state, archiveSource: killed.source }), 1);
});

test("an automatic archive refresh that cannot start the installer surfaces the spawn error", posix, async (t) => {
  const kit = archiveWorld(t);
  const original = process.execPath;
  const reviewed = { version: "1.1.0", afterRefresh: async () => undefined,
    beforeApply: async () => { Object.defineProperty(process, "execPath", { value: join(kit.root, "no-such-node"), configurable: true, writable: true }); } };
  try {
    await assert.rejects(update(kit.installed, { automatic: true, state: kit.state, loadTools: () => ["codex"], archive: true, archiveSource: kit.source, reviewed,
      profiles: { VIBE_HOME: "/v", FREEHAND_HOME: "/f", PI_CODING_AGENT_DIR: "/p" } }), /ENOENT/);
  } finally { Object.defineProperty(process, "execPath", { value: original, configurable: true, writable: true }); }
});

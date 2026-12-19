import assert from "node:assert/strict";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { supportsNode, update } from "../../src/installer/updates/update.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";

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
  setEnv("AGENTKIT_TEST_RECEIPT", receipt);
  setEnv("AGENTKIT_TEST_EXIT", undefined);
  const state = join(root, "state");
  mkdirSync(state);
  const receipts = () => existsSync(receipt) ? readFileSync(receipt, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]) : [];
  return { root, state, receipts, setEnv };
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

test("automatic updates need installer state, a valid reviewed release and a free lock", posix, async (t) => {
  const kit = archiveWorld(t);
  await assert.rejects(update(kit.installed, { automatic: true } as never), /require installer state/);
  const reviewed = { version: "1.1.0", beforeApply: async () => undefined, afterRefresh: async () => undefined };
  await assert.rejects(kit.automatic({ reviewed: { ...reviewed, version: "x" } }), /Invalid reviewed Agentkit update/);
  await assert.rejects(update(kit.installed, { reviewed } as never), /Invalid reviewed Agentkit update/);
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

test("an update failure and a lock release failure are reported together", posix, async (t) => {
  const kit = archiveWorld(t);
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
  const automatic = (extra: Record<string, unknown> = {}) =>
    update(installed, { automatic: true, state: kit.state, loadTools: () => ["codex"], archiveSource: source, ...extra });
  return { ...kit, installed, source, automatic, version: () => JSON.parse(readFileSync(join(installed, ".codex-plugin", "plugin.json"), "utf8")).version as string };
}

test("an archive update needs installer state", posix, async (t) => {
  const kit = archiveWorld(t);
  await assert.rejects(update(kit.installed, { archiveSource: kit.source }), /archive updates require installer state/);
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
  assert.equal(await update(kit.installed, { automatic: true, state: kit.state, loadTools: () => [], archiveSource: kit.source, reviewed }), 0);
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
    await assert.rejects(update(kit.installed, { automatic: true, state: kit.state, loadTools: () => ["codex"], archiveSource: kit.source, reviewed,
      profiles: { VIBE_HOME: "/v", FREEHAND_HOME: "/f", PI_CODING_AGENT_DIR: "/p" } }), /ENOENT/);
  } finally { Object.defineProperty(process, "execPath", { value: original, configurable: true, writable: true }); }
});


test("automatic updates probe the installer before replacing the installed files", posix, async t => {
  for (const [script, error] of [
    ["process.exit(3)", /installer could not start/],
    ["process.exit(0)", /does not support --refresh-native/],
    ['console.log("Options: --refresh-native")', /does not support --run-auto-update/],
  ] as const) {
    const kit = archiveWorld(t, { [entry]: script });
    await assert.rejects(kit.automatic(), error);
    assert.equal(kit.version(), "1.0.0");
    assert.deepEqual(kit.receipts(), []);
  }
});

test("a missing preflight runtime leaves the installed release intact", posix, async t => {
  const kit = archiveWorld(t);
  const original = process.execPath;
  try {
    process.execPath = join(kit.root, "no-such-node");
    await assert.rejects(kit.automatic(), /installer could not start: .*ENOENT/);
    assert.equal(kit.version(), "1.0.0");
  } finally { process.execPath = original; }
});

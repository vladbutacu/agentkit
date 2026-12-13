import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { managedInstallationRoot, readInstallationInventory } from "../../hooks/telemetry/inventory.mts";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import { fakeHome, managedInstall, writeJson } from "./managed-install.mts";

const posix = process.platform !== "win32";

function scene(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit inventory edges "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "release");
  const state = join(root, "state");
  writeJson(join(repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  mkdirSync(join(repo, "features", "obsidian", "vault"), { recursive: true });
  writeFileSync(join(repo, "features", "obsidian", "vault", "SKILL.md"), "vault");
  mkdirSync(join(repo, "skills", "design"), { recursive: true });
  writeFileSync(join(repo, "skills", "design", "SKILL.md"), "design");
  mkdirSync(state, { recursive: true });
  const tool = (name: string) => { const path = join(root, name); mkdirSync(path, { recursive: true }); return path; };
  const read = (id: string, paths: Record<string, string>) => readInstallationInventory({ repo, state, toolPaths: paths }).tools.find((entry) => entry.id === id)!;
  return { root, repo, state, tool, read };
}

const vaultStatus = (entry: { features: Array<{ id: string; status: string }> }) => entry.features.find((feature) => feature.id === "obsidian")?.status;

test("a Vault projection is judged by what it points at and what it contains", { skip: !posix && "symlinks need privileges on Windows" }, (t) => {
  const { repo, tool, read } = scene(t);
  const source = join(repo, "features", "obsidian", "vault");
  const status = (setup: (home: string) => void, name: string) => { const home = tool(name); setup(home); return vaultStatus(read("codex", { codex: home })); };
  const skills = (home: string) => mkdirSync(join(home, "skills"), { recursive: true });

  assert.equal(status(() => undefined, "none"), "missing");
  assert.equal(status((home) => { skills(home); symlinkSync(source, join(home, "skills", "vault")); }, "linked"), "enabled");
  assert.equal(status((home) => { skills(home); symlinkSync(join("..", "..", "elsewhere"), join(home, "skills", "vault")); }, "dangling"), "drifted");
  assert.equal(status((home) => { skills(home); symlinkSync(join(repo, "skills", "design"), join(home, "skills", "vault")); }, "foreign"), "unmanaged");
  assert.equal(status((home) => { mkdirSync(join(home, "skills", "vault"), { recursive: true }); }, "nomarker"), "unmanaged");
  assert.equal(status((home) => { mkdirSync(join(home, "skills", "vault"), { recursive: true }); writeFileSync(join(home, "skills", "vault", ".agentkit-source"), "relative/path"); }, "relative"), "unmanaged");
  assert.equal(status((home) => { mkdirSync(join(home, "skills", "vault"), { recursive: true }); writeFileSync(join(home, "skills", "vault", ".agentkit-source"), join(repo, "gone")); }, "gone"), "drifted");
  assert.equal(status((home) => { mkdirSync(join(home, "skills", "vault"), { recursive: true }); writeFileSync(join(home, "skills", "vault", ".agentkit-source"), join(repo, "skills", "design")); }, "other"), "drifted");
  const copy = (home: string, files: Record<string, string>) => {
    mkdirSync(join(home, "skills", "vault"), { recursive: true });
    writeFileSync(join(home, "skills", "vault", ".agentkit-source"), source);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(home, "skills", "vault", name), text);
  };
  assert.equal(status((home) => copy(home, { "SKILL.md": "vault" }), "same"), "enabled");
  assert.equal(status((home) => copy(home, { "SKILL.md": "edited" }), "edited"), "drifted");
  assert.equal(status((home) => copy(home, { "SKILL.md": "vault", "extra.md": "x" }), "extra"), "drifted");
  assert.equal(status((home) => copy(home, {}), "empty"), "drifted");
  writeFileSync(join(source, "nested.md"), "n");
  mkdirSync(join(source, "dir"));
  assert.equal(status((home) => { copy(home, { "SKILL.md": "vault", "nested.md": "n" }); mkdirSync(join(home, "skills", "vault", "dir")); }, "nested"), "enabled");
  assert.equal(status((home) => { copy(home, { "SKILL.md": "vault", "nested.md": "n" }); writeFileSync(join(home, "skills", "vault", "dir"), "file"); }, "shape"), "drifted");
  assert.equal(status((home) => { writeFileSync(join(home, "skills"), "a file"); }, "blocked"), "unknown");
});

test("evidence files that are huge, odd or unreadable are treated as absent", { skip: !posix && "FIFOs and modes do not exist on Windows" }, (t) => {
  const { state, repo, tool, read } = scene(t);
  const home = tool("codex");
  writeFileSync(join(state, "delivery.json"), "x".repeat(1024 * 1024 + 10));
  writeFileSync(join(state, "plugins.json"), "[1,2]");
  writeFileSync(join(state, "checkouts.json"), "null");
  assert.equal(read("codex", { codex: home }).enrolled, false);
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ resolved: [], complete: true }));
  assert.equal(read("codex", { codex: home }).delivery, null);
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ resolved: { codex: "weird" }, complete: true }));
  assert.equal(read("codex", { codex: home }).delivery, null);
  mkdirSync(join(state, "update-schedule.json"));
  assert.ok(repo);
});

test("evidence that changes while it is read is not trusted", (t) => {
  const { state, tool, read } = scene(t);
  writeJson(join(state, "delivery.json"), { resolved: { codex: "links" }, complete: true });
  const home = tool("codex");
  assert.equal(read("codex", { codex: home }).delivery, "links");
  t.mock.method(fs, "readSync", () => 0);
  syncBuiltinESMExports();
  try { assert.equal(read("codex", { codex: home }).delivery, null); } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  t.mock.method(fs, "fstatSync", () => ({ isFile: () => false, size: 1 }));
  syncBuiltinESMExports();
  try { assert.equal(read("codex", { codex: home }).delivery, null); } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  t.mock.method(fs, "fstatSync", () => ({ isFile: () => true, size: 2 * 1024 * 1024 }));
  syncBuiltinESMExports();
  try { assert.equal(read("codex", { codex: home }).delivery, null); } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test("linked core skills report current, missing or drifted from every skill's projection", { skip: !posix && "symlinks need privileges on Windows" }, (t) => {
  const { repo, state, tool, read } = scene(t);
  writeJson(join(state, "delivery.json"), { resolved: { codex: "links" }, complete: true });
  const home = tool("codex");
  assert.equal(read("codex", { codex: home }).status, "missing");
  mkdirSync(join(home, "skills"), { recursive: true });
  symlinkSync(join(repo, "skills", "design"), join(home, "skills", "design"));
  assert.equal(read("codex", { codex: home }).status, "current");
  assert.deepEqual(read("codex", { codex: home }).version, { value: "0.26.0", status: "current" });
  rmSync(join(home, "skills", "design"));
  mkdirSync(join(home, "skills", "design"));
  assert.equal(read("codex", { codex: home }).status, "drifted");
  rmSync(join(repo, "skills"), { recursive: true });
  assert.equal(read("codex", { codex: home }).status, "unknown");
  const none = scene(t);
  writeJson(join(none.state, "delivery.json"), { resolved: { codex: "links" }, complete: true });
  rmSync(join(none.repo, "skills"), { recursive: true });
  mkdirSync(join(none.repo, "skills"), { recursive: true });
  assert.equal(none.read("codex", { codex: none.tool("c") }).status, "unknown");
  const stateBlocked = scene(t);
  writeJson(join(stateBlocked.state, "delivery.json"), { resolved: { codex: "links" }, complete: true });
  writeFileSync(join(stateBlocked.tool("c"), "skills"), "file");
  assert.equal(stateBlocked.read("codex", { codex: join(stateBlocked.root, "c") }).status, "unknown");
});

test("Codex plugin evidence follows the config, the marketplace and the cache", (t) => {
  const { repo, state, tool, read } = scene(t);
  writeJson(join(state, "delivery.json"), { resolved: { codex: "plugin" }, complete: true });
  const home = tool("codex");
  const config = join(home, "config.toml");
  const status = () => read("codex", { codex: home }).status;
  assert.equal(status(), "missing");
  writeFileSync(config, "this is = not [valid toml");
  assert.equal(status(), "unknown");
  writeFileSync(config, "[plugins]\n");
  assert.equal(status(), "missing");
  writeFileSync(config, '[plugins."agentkit@agentkit"]\nenabled = false\n');
  assert.equal(status(), "disabled");
  writeFileSync(config, '[plugins."agentkit@agentkit"]\nenabled = true\n');
  assert.equal(status(), "unmanaged");
  const marketplace = (source: string, kind = "local") => writeFileSync(config, `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "${kind}"\nsource = ${JSON.stringify(source)}\n`);
  marketplace(repo, "git");
  assert.equal(status(), "unmanaged");
  marketplace("relative/path");
  assert.equal(status(), "unmanaged");
  marketplace(repo);
  assert.equal(status(), "missing");
  const cache = join(home, "plugins", "cache", "agentkit", "agentkit");
  writeJson(join(cache, "0.26.0", ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  writeJson(join(cache, "other", ".codex-plugin", "plugin.json"), { name: "other", version: "9.9.9" });
  writeJson(join(cache, "bad", ".codex-plugin", "plugin.json"), { name: "agentkit", version: "not-a-version" });
  assert.equal(status(), "current");
  writeJson(join(cache, "0.25.0", ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.25.0" });
  assert.equal(status(), "unknown");
  rmSync(cache, { recursive: true });
  writeFileSync(join(home, "plugins", "cache", "agentkit", "agentkit"), "a file");
  assert.equal(status(), "unknown");
});

test("Cursor, Claude and Pi plugins report the version their own files show", (t) => {
  const { repo, state, tool, read } = scene(t);
  writeJson(join(state, "delivery.json"), { resolved: { cursor: "plugin", claude: "plugin", pi: "plugin" }, complete: true });
  const cursor = tool("cursor");
  assert.equal(read("cursor", { cursor }).status, "unknown");
  writeJson(join(cursor, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"), { name: "agentkit", version: "0.25.0" });
  assert.equal(read("cursor", { cursor }).status, "drifted");
  writeJson(join(cursor, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  assert.equal(read("cursor", { cursor }).status, "current");
  writeJson(join(cursor, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"), { name: "other", version: "0.26.0" });
  assert.equal(read("cursor", { cursor }).status, "unknown");

  const claude = tool("claude");
  const installed = join(claude, "plugins", "agentkit");
  mkdirSync(installed, { recursive: true });
  const entries = (value: unknown) => writeJson(join(claude, "plugins", "installed_plugins.json"), { plugins: { "agentkit@agentkit": value } });
  entries([{ installPath: installed, version: "0.26.0" }]);
  assert.equal(read("claude", { claude }).status, "current");
  entries([{ installPath: installed, version: "0.26.0" }, { installPath: installed, version: "0.26.0" }]);
  assert.equal(read("claude", { claude }).status, "unknown");
  entries([{ installPath: join(claude, "gone"), version: "0.26.0" }]);
  assert.equal(read("claude", { claude }).status, "unknown");
  entries([{ installPath: 5, version: "0.26.0" }]);
  assert.equal(read("claude", { claude }).status, "unknown");
  entries([{ installPath: installed, version: "0.26.0" }]);
  writeJson(join(claude, "settings.json"), { enabledPlugins: { "agentkit@agentkit": false } });
  assert.equal(read("claude", { claude }).status, "disabled");
  writeJson(join(claude, "settings.json"), { enabledPlugins: "no" });
  assert.equal(read("claude", { claude }).status, "current");

  const pi = tool("pi");
  assert.equal(read("pi", { pi }).status, "unknown");
  writeJson(join(pi, "settings.json"), { packages: "no" });
  assert.equal(read("pi", { pi }).status, "unknown");
  writeJson(join(pi, "settings.json"), { packages: [5, "npm:something", "git:x", "https://example.invalid/x", { source: 5 }, { source: repo }] });
  assert.equal(read("pi", { pi }).status, "current");
});

test("observed running versions come from telemetry and stay absent when the store cannot be read", { skip: !posix && "modes do not exist on Windows" }, (t) => {
  const { repo, state, tool } = scene(t);
  const telemetry = join(state, "telemetry");
  writeEvents([{ host: "codex", session: "s", kind: "plugin-version", name: "0.26.0", at: Date.now() },
    { host: "codex", session: "s", kind: "plugin-version", name: "0.25.0", at: Date.now() - 1000 }], telemetry);
  const codex = tool("codex");
  const inventory = (options: Record<string, unknown> = {}) => readInstallationInventory({ repo, state, telemetry, toolPaths: { codex }, ...options });
  assert.equal(inventory().tools.find((entry) => entry.id === "codex")?.runningVersion?.value, "0.26.0");
  chmodSync(telemetry, 0o755);
  assert.equal(inventory().tools.find((entry) => entry.id === "codex")?.runningVersion, null);
  chmodSync(telemetry, 0o700);
});

test("the permanent installation is recognised only from a complete, owned receipt", (t) => {
  const { repo, state } = managedInstall(t);
  assert.equal(managedInstallationRoot(state), fs.realpathSync(repo));
  const without = join(fakeHomeFolder(t), "state");
  assert.equal(managedInstallationRoot(without), undefined);
  const cases: Array<[string, unknown, () => void]> = [
    ["relative repo", { repo: "relative" }, () => undefined],
    ["repo of the wrong type", { repo: 5 }, () => undefined],
    ["manifest of another package", { repo }, () => writeJson(join(repo, ".codex-plugin", "plugin.json"), { name: "other", version: "1.0.0" })],
    ["manifest without a version", { repo }, () => writeJson(join(repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "next" })],
    ["no worker", { repo }, () => { writeJson(join(repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "1.0.0" }); rmSync(join(repo, "hooks", "runtime", "install.mjs")); }],
    ["worker is a folder", { repo }, () => { mkdirSync(join(repo, "hooks", "runtime", "install.mjs")); }],
  ];
  for (const [name, receipt, change] of cases) {
    writeJson(join(state, "installation.json"), receipt);
    change();
    assert.equal(managedInstallationRoot(state), undefined, name);
  }
});

function fakeHomeFolder(t: TestContext) {
  return mkdtempSync(join(realpathSync(tmpdir()), "agentkit inventory home ")) && (() => {
    const path = mkdtempSync(join(realpathSync(tmpdir()), "agentkit inventory none "));
    t.after(() => rmSync(path, { recursive: true, force: true }));
    return path;
  })();
}

test("the installation root falls back through the schedule, linked skills and the default home", (t) => {
  const home = fakeHome(t);
  const real = join(home, "real");
  writeJson(join(real, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.30.0" });
  mkdirSync(join(real, "skills", "design"), { recursive: true });
  const state = join(home, ".local", "state", "agentkit");
  mkdirSync(state, { recursive: true });
  const stranger = join(home, "stranger");
  writeJson(join(stranger, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.20.0" });
  assert.equal(readInstallationInventory({ repo: stranger, state }).agentkit.version, "0.20.0");
  writeJson(join(state, "update-schedule.json"), { repo: real });
  assert.equal(readInstallationInventory({ repo: stranger, state }).agentkit.version, "0.30.0");
  rmSync(join(state, "update-schedule.json"));
  const link = join(home, "codex");
  mkdirSync(join(link, "skills"), { recursive: true });
  if (posix) symlinkSync(join(real, "skills", "design"), join(link, "skills", "design"));
  if (posix) assert.equal(readInstallationInventory({ repo: stranger, state, toolPaths: { codex: link } }).agentkit.version, "0.30.0");
  const crew = join(home, "crew");
  writeJson(join(crew, "config.json"), { skills: { extra_paths: [join(real, "skills"), "relative", 5, join(home, "missing", "skills")] } });
  assert.equal(readInstallationInventory({ repo: stranger, state, toolPaths: { crew } }).agentkit.version, "0.30.0");
  // The default release folder sits next to the state folder's parent.
  const fallback = join(home, ".local", "state", ".agentkit");
  writeJson(join(fallback, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.31.0" });
  assert.equal(readInstallationInventory({ repo: stranger, state }).agentkit.version, "0.31.0");
  writeJson(join(fallback, ".codex-plugin", "plugin.json"), { name: "agentkit" });
  assert.equal(readInstallationInventory({ repo: join(home, "nowhere"), state }).agentkit.version, "unknown");
});

test("Crew Vault needs both the extra path and the skill, and Kiro's shared root is noted for both tools", (t) => {
  const { repo, state, tool, read } = scene(t);
  const crew = tool("crew");
  const features = join(repo, "features", "obsidian");
  const feature = () => read("crew", { crew }).features.find((entry) => entry.id === "obsidian")!;
  assert.equal(feature().status, "missing");
  writeJson(join(crew, "config.json"), { skills: { extra_paths: [features] } });
  assert.equal(feature().status, "enabled");
  rmSync(join(features, "vault", "SKILL.md"));
  assert.equal(feature().status, "missing");
  writeFileSync(join(features, "vault", "SKILL.md"), "vault");
  assert.equal(feature().managed, true);

  writeJson(join(state, "delivery.json"), { resolved: { "kiro-cli": "links", "kiro-ide": "links" }, complete: true });
  const kiro = tool("kiro");
  const both = readInstallationInventory({ repo, state, toolPaths: { "kiro-cli": kiro, "kiro-ide": kiro } });
  for (const id of ["kiro-cli", "kiro-ide"]) {
    const entry = both.tools.find((candidate) => candidate.id === id)!;
    assert.deepEqual(entry.actions.map((action) => action.id), ["repair", "delivery"]);
    assert.match(entry.hostActions[0] ?? "", /share Agentkit's skill root/);
    assert.equal(entry.features[0]?.managed, false);
  }
});

test("hosts that keep their plugin inside the app say where to manage it, and absent tools offer nothing", (t) => {
  const { state, tool, read } = scene(t);
  writeJson(join(state, "delivery.json"), { resolved: { claude: "plugin", cursor: "plugin", codex: "plugin", freehand: "links" }, complete: true });
  assert.deepEqual(read("claude", { claude: tool("c") }).hostActions, ["Open Claude Code to manage this plugin."]);
  assert.deepEqual(read("cursor", { cursor: tool("u") }).hostActions, ["Open Cursor to manage this plugin."]);
  assert.deepEqual(read("codex", { codex: tool("x") }).hostActions, ["Open Codex to manage this plugin."]);
  assert.deepEqual(read("freehand", { freehand: tool("f") }).hostActions, []);
  const absent = readInstallationInventory({ repo: join(state, "..", "release"), state, toolPaths: {} }).tools.find((entry) => entry.id === "pi")!;
  assert.deepEqual(absent.actions, []);
  assert.equal(absent.status, "missing");
  assert.equal(absent.detected, false);
});

test("checkout records and selections keep only well-formed entries", (t) => {
  const { state, repo } = scene(t);
  writeJson(join(state, "checkouts.json"), {
    good: { ref: "main", sha: "a".repeat(40) }, long: { ref: "main", sha: "b".repeat(64) }, short: { ref: "main", sha: "abc" },
    upper: { ref: "main", sha: "A".repeat(40) }, noRef: { sha: "a".repeat(40) }, nothing: null, text: "x", numeric: 5,
  });
  writeJson(join(state, "plugins.json"), { selected: ["desloppify", "Bad Name", 5, "obsidian"], offered: "no" });
  const inventory = readInstallationInventory({ repo, state, toolPaths: {} });
  assert.deepEqual(inventory.cachedPlugins.map((plugin) => plugin.id).sort(), ["good", "long"]);
  assert.deepEqual(inventory.globalSelection, { features: ["desloppify", "obsidian"], offered: [] });
  const detected = readInstallationInventory({ repo, state, toolPaths: { codex: join(state, "absent") } }).tools.find((entry) => entry.id === "codex");
  assert.equal(detected?.detected, false);
});

test("a home the machine cannot scan still produces an inventory", { skip: !posix && "modes do not exist on Windows" }, (t) => {
  const home = fakeHome(t);
  const extensions = join(home, ".vscode", "extensions");
  mkdirSync(extensions, { recursive: true });
  const state = join(home, "state");
  mkdirSync(state, { recursive: true });
  writeJson(join(home, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  chmodSync(extensions, 0o000);
  try {
    const inventory = readInstallationInventory({ repo: home, state });
    assert.equal(inventory.agentkit.version, "0.26.0");
    assert.equal(inventory.tools.length > 0, true);
  } finally { chmodSync(extensions, 0o700); }
});

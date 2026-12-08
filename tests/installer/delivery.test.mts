import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { readJson } from "../../src/installer/files.mts";
import { executable } from "../../hooks/runtime/process.mjs";
import type * as deliveryModule from "../../src/installer/delivery.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { assertSuccess, installerFixture, put, putJson, skill } from "./installer-fixture.mts";

const { hasCompletedDelivery, installedDeliveryTools } =
  await import(new URL("../../.typescript-build/src/installer/delivery.mjs", import.meta.url).href) as typeof deliveryModule;

const origin = "https://agentkit.invalid/test/agentkit.git";

function nativeFixture(kit: ReturnType<typeof installerFixture>, failing: string[] = []): string {
  const bin = join(kit.root, "bin");
  mkdirSync(bin);
  const git = executable("git");
  assert.ok(git, "Git is required for native delivery tests");
  symlinkSync(git, join(bin, "git"));
  const log = join(kit.root, "native.log");
  for (const host of ["claude", "codex"]) {
    writeFileSync(join(bin, host), `#!/bin/sh\nif [ "$1" != app-server ]; then printf '%s %s\\n' '${host}' "$*" >> "$AGENTKIT_TEST_NATIVE_LOG"; fi\nif { [ "$1:$2" = plugin:remove ] || [ "$1:$2" = plugin:uninstall ]; } && [ "$AGENTKIT_TEST_FAIL_NATIVE_REMOVAL" = '${host}' ]; then exit 1; fi\nif [ "$1:$2" = plugin:add ] && [ "$AGENTKIT_TEST_FAIL_NATIVE_REFRESH" = '${host}' ]; then exit 1; fi\nexit ${failing.includes(host) ? 1 : 0}\n`, { mode: 0o755 });
  }
  kit.env.PATH = bin;
  kit.env.AGENTKIT_TEST_NATIVE_LOG = log;
  return log;
}

function ownRepository(kit: ReturnType<typeof installerFixture>): string {
  kit.init(kit.repo);
  kit.git(kit.repo, "remote", "add", "origin", origin);
  return kit.commit(kit.repo, "Agentkit fixture");
}

test("provisional delivery state is retained for recovery without advertising installed hosts", (t) => {
  const kit = installerFixture(t);
  const paths = { ...installPaths(kit.repo), state: kit.state };
  const state = join(kit.state, "delivery.json");
  putJson(state, { preference: "links", preferences: { codex: "links" }, resolved: { codex: "links" }, complete: false });
  assert.deepEqual(installedDeliveryTools(paths), []);
  assert.equal(hasCompletedDelivery(paths), false);
  putJson(state, { preference: "links", preferences: { codex: "links" }, resolved: { codex: "links" }, complete: true });
  assert.deepEqual(installedDeliveryTools(paths), ["codex"]);
  assert.equal(hasCompletedDelivery(paths), true);
});

test("native Codex and Claude coexist with host-specific Kilo skills", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  skill(join(kit.repo, "features", "obsidian", "vault"), "vault");
  ownRepository(kit);
  const log = nativeFixture(kit);
  const state = join(kit.state, "delivery.json");
  const shared = join(kit.home, ".agents", "skills", "example", "SKILL.md");
  const flags = ["--plugins", "obsidian", "--dream", "none"];
  assertSuccess(kit.invoke("--tools", "codex,claude", ...flags));
  assert.deepEqual(readJson(state).resolved, { codex: "plugin", claude: "plugin" });
  for (const host of [kit.codex, kit.claude]) {
    assert.equal(existsSync(join(host, "skills", "example")), false);
    assert.equal(existsSync(join(host, "skills", "vault", "SKILL.md")), host === kit.codex);
  }
  assert.equal(existsSync(shared), false);
  const installed = readFileSync(log, "utf8");
  assert.match(installed, /^codex plugin add agentkit@agentkit$/m);
  assert.match(installed, /^claude plugin install agentkit@agentkit$/m);

  assertSuccess(kit.invoke("--tools", "kilo", ...flags));
  assert.deepEqual(readJson(state).resolved, { codex: "plugin", claude: "plugin", kilo: "links" });
  assert.equal(existsSync(shared), false);
  assert.equal(existsSync(join(kit.home, ".kilo", "skills", "example", "SKILL.md")), true);
  assert.equal(existsSync(join(kit.codex, "hooks.json")), false);
  assert.equal(readFileSync(log, "utf8"), installed);

  assertSuccess(kit.invoke("--uninstall"));
  assert.match(readFileSync(log, "utf8"), /^claude plugin uninstall agentkit@agentkit$/m);
  assert.equal(existsSync(state), false);
  assert.equal(existsSync(join(kit.home, ".kilo", "skills", "example", "SKILL.md")), false);
});

test("a partial host upgrade keeps the legacy launcher while an unselected host still references it", (t) => {
  const kit = installerFixture(t);
  const launcher = join(kit.data, "bin", "python");
  const legacyScript = join(kit.repo, "scripts", "engineering_mode.py");
  put(launcher, "legacy launcher");
  putJson(join(kit.claude, "settings.json"), { hooks: { SessionStart: [{ hooks: [{
    type: "command", command: launcher, args: [legacyScript, "claude"],
  }] }] } });
  assertSuccess(kit.invoke("--tools", "kilo", "--plugins", "none", "--dream", "none"));
  assert.equal(existsSync(launcher), true);
  assert.deepEqual(readJson(join(kit.claude, "settings.json")).hooks, { SessionStart: [{ hooks: [{
    type: "command", command: launcher, args: [legacyScript, "claude"],
  }] }] });
});

test("migrates managed shared skills for all installed hosts when adding another tool", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const shared = join(kit.home, ".agents", "skills");
  put(join(shared, "personal", "SKILL.md"), "Unmanaged skill");
  symlinkSync(join(kit.repo, "skills", "example"), join(shared, "example"), "dir");
  putJson(join(kit.state, "delivery.json"), {
    preference: "native",
    resolved: { codex: "links", kilo: "links", opencode: "links" },
  });
  putJson(join(kit.config, "opencode", "opencode.json"), { plugin: [] });
  assertSuccess(kit.invoke("--tools", "claude", "--plugins", "none"));

  assert.deepEqual(readJson(join(kit.state, "delivery.json")).resolved,
    { claude: "plugin", codex: "plugin", kilo: "links", opencode: "links" });
  assert.match(readFileSync(log, "utf8"), /^codex plugin add agentkit@agentkit$/m);
  assert.equal(existsSync(join(kit.home, ".kilo", "skills", "example", "SKILL.md")), true);
  assert.equal(existsSync(join(kit.config, "opencode", "skills", "example", "SKILL.md")), true);
  assert.equal(existsSync(join(shared, "example")), false);
  assert.equal(readFileSync(join(shared, "personal", "SKILL.md"), "utf8"), "Unmanaged skill");
});

test("a failed explicit native removal keeps the host preference retryable", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const state = join(kit.state, "delivery.json");
  const fallback = join(kit.codex, "skills", "example", "SKILL.md");
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  const switchToLinks = ["--tools", "codex", "--plugins", "none", "--delivery", "links"];

  kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL = "codex";
  const failed = kit.invoke(...switchToLinks);
  assert.equal(failed.status, 1, failed.stdout);
  assert.match(failed.stdout, /codex plugin removal failed/);
  assert.deepEqual(readJson(state).resolved, { codex: "plugin" });
  assert.equal(existsSync(fallback), false);

  delete kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL;
  assertSuccess(kit.invoke(...switchToLinks));
  assert.deepEqual(readJson(state).resolved, { codex: "links" });
  assert.equal(existsSync(fallback), true);
  assert.equal(readFileSync(log, "utf8").match(/^codex plugin remove agentkit@agentkit$/gm)?.length, 2);
});

test("delivery progress is persisted before native changes and after each host", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  nativeFixture(kit);
  const state = join(kit.state, "delivery.json");
  assertSuccess(kit.invoke("--tools", "codex,claude", "--plugins", "none", "--delivery", "native"));
  kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL = "claude";
  const failed = kit.invoke("--tools", "codex,claude", "--plugins", "none", "--delivery", "links");
  assert.equal(failed.status, 1, failed.stdout);
  assert.deepEqual(readJson(state), {
    preference: "links", preferences: { claude: "links", codex: "links" },
    resolved: { claude: "plugin", codex: "links" }, complete: false,
  });
});

test("links mode preserves an independently installed native Agentkit plugin", (t) => {
  const kit = installerFixture(t);
  const config = join(kit.codex, "config.toml");
  const registered = '[plugins."agentkit@personal"]\nenabled = true\n';
  put(config, registered);

  const result = kit.invoke("--tools", "codex", "--plugins", "none", "--delivery", "links");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /Disable the existing Agentkit plugin in codex/);
  assert.equal(readFileSync(config, "utf8"), registered);
  assert.equal(existsSync(join(kit.codex, "skills", "example")), false);
});

test("delivery state marks host wiring incomplete until skill installation succeeds", (t) => {
  const kit = installerFixture(t);
  const personal = join(kit.home, ".kilo", "skills", "example", "SKILL.md");
  put(personal, "Personal skill");
  const failed = kit.invoke("--tools", "kilo", "--plugins", "none", "--delivery", "links", "--dream", "none");
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  const state = readJson(join(kit.state, "delivery.json"));
  assert.equal(state.complete, false);
  assert.deepEqual(state.resolved, { kilo: "links" });
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(personal, "utf8"), "Personal skill");
});

test("a canonical native plugin from a foreign marketplace stays outside installer ownership", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const config = join(kit.codex, "config.toml");
  const registered = '[plugins."agentkit@agentkit"]\nenabled = true\n' +
    '[marketplaces.agentkit]\nsource_type = "git"\nsource = "https://agentkit.invalid/foreign/agentkit.git"\n';
  put(config, registered);
  const flags = ["--tools", "codex", "--plugins", "none"];
  assertSuccess(kit.invoke(...flags));

  const result = kit.invoke(...flags, "--delivery", "links");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /Disable the existing Agentkit plugin in codex/);
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(config, "utf8"), registered);
  assert.equal(existsSync(log), false);
});

test("links mode preserves a manually installed Cursor package", (t) => {
  const kit = installerFixture(t);
  const cursor = join(kit.home, ".cursor");
  const manifest = join(cursor, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json");
  putJson(manifest, { name: "agentkit" });

  const result = kit.invoke("--tools", "cursor", "--plugins", "none", "--delivery", "links");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /Disable the existing Agentkit plugin in cursor/);
  assert.equal(readJson(manifest).name, "agentkit");
  assert.equal(existsSync(join(cursor, "skills", "example")), false);
});

test("native mode will not fall back to duplicate skills beside a foreign Cursor package", (t) => {
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".agentkit-package"), "agentkit");
  const cursor = join(kit.home, ".cursor");
  const manifest = join(cursor, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json");
  putJson(manifest, { name: "agentkit", source: "foreign" });

  const result = kit.invoke("--tools", "cursor", "--plugins", "none");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /The existing Cursor Agentkit plugin is managed outside this installer/);
  assert.equal(readJson(manifest).source, "foreign");
  assert.equal(existsSync(join(cursor, "skills", "example")), false);
});

test("uninstall retains native removals that failed and retries only those hosts", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const state = join(kit.state, "delivery.json");
  assertSuccess(kit.invoke("--tools", "codex,claude", "--plugins", "none"));

  kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL = "codex";
  const result = kit.invoke("--uninstall");
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(readJson(state).resolved, { codex: "plugin" });
  delete kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL;

  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(existsSync(state), false);
  assert.equal(readFileSync(log, "utf8").match(/^claude plugin uninstall agentkit@agentkit$/gm)?.length, 1);
  assert.equal(readFileSync(log, "utf8").match(/^codex plugin remove agentkit@agentkit$/gm)?.length, 2);
});

test("an interrupted migration keeps shared skills until a host fallback succeeds", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  nativeFixture(kit);
  const shared = join(kit.home, ".agents", "skills");
  const targeted = join(kit.home, ".kilo", "skills", "example", "SKILL.md");
  mkdirSync(shared, { recursive: true });
  symlinkSync(join(kit.repo, "skills", "example"), join(shared, "example"), "dir");
  putJson(join(kit.state, "delivery.json"), { preference: "native", resolved: { codex: "links", kilo: "links" } });
  put(targeted, "Unmanaged skill");

  const flags = ["--tools", "codex", "--plugins", "none"];
  const failed = kit.invoke(...flags);
  assert.equal(failed.status, 1, failed.stdout);
  assert.equal(existsSync(join(shared, "example", "SKILL.md")), true);
  assert.equal(readFileSync(targeted, "utf8"), "Unmanaged skill");
  rmSync(targeted.replace(/[/\\]SKILL\.md$/, ""), { recursive: true });
  assertSuccess(kit.invoke(...flags));
  assert.equal(existsSync(join(shared, "example")), false);
  assert.equal(existsSync(targeted), true);
});

test("a manually disabled native plugin can switch to links without its CLI", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  nativeFixture(kit);
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  rmSync(join(kit.root, "bin", "codex"));
  const config = join(kit.codex, "config.toml");
  const flags = ["--tools", "codex", "--plugins", "none", "--delivery", "links"];
  put(config, '[plugins."agentkit@agentkit"]\nenabled = true\n');
  assert.equal(kit.invoke(...flags).status, 1);
  put(config, '[plugins."agentkit@agentkit"]\nenabled = false\n');
  assertSuccess(kit.invoke(...flags));
  assert.equal(existsSync(join(kit.codex, "hooks.json")), true);
});

test("a linked preference for one host survives refreshing a native plugin for another", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const config = join(kit.codex, "config.toml");
  const state = join(kit.state, "delivery.json");
  const flags = ["--tools", "codex,claude", "--plugins", "none", "--refresh-native"];
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  assertSuccess(kit.invoke("--tools", "claude", "--plugins", "none", "--delivery", "links"));
  put(config, '[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "git"\n');
  kit.env.AGENTKIT_TEST_FAIL_NATIVE_REFRESH = "codex";
  const failed = kit.invoke(...flags);
  assert.equal(failed.status, 1, failed.stdout);
  assert.match(failed.stderr, /Command failed/);
  assert.equal(existsSync(join(kit.codex, "hooks.json")), false);

  delete kit.env.AGENTKIT_TEST_FAIL_NATIVE_REFRESH;
  assertSuccess(kit.invoke(...flags));
  assert.deepEqual(readJson(state).resolved, { claude: "links", codex: "plugin" });
  assert.equal(existsSync(join(kit.claude, "skills", "example", "SKILL.md")), true);
  assert.match(readFileSync(log, "utf8"), /^codex plugin marketplace upgrade agentkit\ncodex plugin add agentkit@agentkit$/m);
  assert.doesNotMatch(readFileSync(log, "utf8"), /codex plugin remove|claude plugin install/);
});

test("automatic refresh leaves an installed plugin explicitly disabled", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const flags = ["--tools", "codex", "--plugins", "none"];
  assertSuccess(kit.invoke(...flags));
  put(join(kit.codex, "config.toml"), '[plugins."agentkit@agentkit"]\nenabled = false\n');
  const before = readFileSync(log, "utf8");

  assertSuccess(kit.invoke(...flags, "--refresh-native"));
  assert.equal(readFileSync(log, "utf8"), before);
  assert.equal(existsSync(join(kit.codex, "skills", "example")), false);
});

test("native CLI failure installs Codex-specific and upstream skill links instead", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit, ["codex"]);
  const upstream = join(kit.root, "vendor");
  const vendor = "https://agentkit.invalid/vendor/optional.git";
  kit.init(upstream);
  skill(join(upstream, "skills", "vendor"), "vendor");
  kit.commit(upstream, "Vendor skill");
  kit.mirror(upstream, vendor);
  putJson(kit.manifest, { vendor: { repository: vendor, marketplace: "vendor", skills: "skills" } });
  const result = kit.invoke("--tools", "codex", "--plugins", "vendor");
  assertSuccess(result);
  assert.match(result.stdout, /native codex install failed/);
  assert.deepEqual(readJson(join(kit.state, "delivery.json")).resolved, { codex: "links" });
  assert.equal(existsSync(join(kit.codex, "skills", "example", "SKILL.md")), true);
  assert.equal(existsSync(join(kit.codex, "skills", "vendor", "SKILL.md")), true);
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [
    `codex plugin marketplace add ${origin}`, `codex plugin marketplace add ${vendor}`,
  ]);
});

test("native archive installation passes a marketplace path with spaces as one CLI argument", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const bin = join(kit.root, "native tools");
  const log = join(kit.root, "native.log");
  const helper = join(bin, "record args.mjs");
  put(helper, `import { appendFileSync } from "node:fs";\nif (process.argv[2] !== "app-server") appendFileSync(process.env.AGENTKIT_TEST_NATIVE_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");\n`);
  const windows = process.platform === "win32";
  const launcher = join(bin, windows ? "codex.cmd" : "codex");
  const script = windows
    ? '@echo off\r\n"%AGENTKIT_TEST_NODE%" "%AGENTKIT_TEST_NATIVE_HELPER%" %*\r\n'
    : '#!/bin/sh\nexec "$AGENTKIT_TEST_NODE" "$AGENTKIT_TEST_NATIVE_HELPER" "$@"\n';
  writeFileSync(launcher, script, { mode: 0o755 });
  for (const key of Object.keys(kit.env)) {
    if (key.toUpperCase() === "PATH" || key.toUpperCase() === "PATHEXT") delete kit.env[key];
  }
  kit.env.PATH = bin;
  if (windows) kit.env.PATHEXT = ".EXE;.CMD";
  kit.env.AGENTKIT_TEST_NATIVE_LOG = log;
  kit.env.AGENTKIT_TEST_NATIVE_HELPER = helper;
  kit.env.AGENTKIT_TEST_NODE = process.execPath;

  const installed = kit.invoke("--tools", "codex", "--plugins", "none");
  assertSuccess(installed);
  assert.deepEqual(readJson(join(kit.state, "delivery.json")).resolved, { codex: "plugin" }, installed.stdout);
  assertSuccess(kit.invoke("--uninstall"));
  const [marketplace, ...calls] = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as unknown);
  assert.ok(Array.isArray(marketplace) && marketplace.length === 4 && typeof marketplace[3] === "string");
  assert.deepEqual(marketplace.slice(0, 3), ["plugin", "marketplace", "add"]);
  assert.equal(resolve(marketplace[3]), kit.repo);
  assert.deepEqual(calls, [
    ["plugin", "add", "agentkit@agentkit"],
    ["plugin", "remove", "agentkit@agentkit"],
  ]);
});

test("a dirty native Cursor clone remains the only delivery when refresh fails", (t) => {
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".cursor-plugin", "plugin.json"), { name: "agentkit" });
  ownRepository(kit);
  kit.git(kit.repo, "tag", "v1.0.0");
  kit.mirror(kit.repo, origin);
  const cursor = join(kit.home, ".cursor");
  const clone = join(cursor, "plugins", "local", "agentkit");
  mkdirSync(join(cursor, "plugins", "local"), { recursive: true });
  kit.git(kit.repo, "clone", origin, clone);
  const custom = join(clone, "local-notes.txt");
  put(custom, "Cursor user's local work");

  const result = kit.invoke("--tools", "cursor", "--plugins", "none");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /Local dependency edits must be resolved first/);
  assert.equal(readFileSync(custom, "utf8"), "Cursor user's local work");
  assert.equal(existsSync(join(cursor, "skills", "example", "SKILL.md")), false);
});

test("a Cursor fetch failure reports Git diagnostics and keeps first-install skill fallback", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const realGit = executable("git");
  assert.ok(realGit);
  const bin = join(kit.root, "failing-git");
  mkdirSync(bin);
  put(join(bin, "git"), `#!/bin/sh\ncase " $* " in *" fetch -q --tags origin "*) echo "simulated Cursor fetch failure" >&2; exit 2;; esac\nexec ${JSON.stringify(realGit)} "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  kit.env.PATH = `${bin}:${process.env.PATH}`;

  const result = kit.invoke("--tools", "cursor", "--plugins", "none");

  assertSuccess(result);
  assert.match(result.stdout, /Cursor plugin could not be installed.*simulated Cursor fetch failure/);
  assert.doesNotMatch(result.stdout, /No release tag is available/);
  assert.deepEqual(readJson(join(kit.state, "delivery.json")).resolved, { cursor: "links" });
});

test("a Cursor origin lookup failure is reported instead of treated as absent configuration", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  putJson(join(kit.repo, ".cursor-plugin", "plugin.json"), { name: "agentkit" });
  ownRepository(kit);
  kit.mirror(kit.repo, origin);
  const clone = join(kit.home, ".cursor", "plugins", "local", "agentkit");
  mkdirSync(join(kit.home, ".cursor", "plugins", "local"), { recursive: true });
  kit.git(kit.repo, "clone", origin, clone);
  const realGit = executable("git");
  assert.ok(realGit);
  const bin = join(kit.root, "failing-origin-git");
  mkdirSync(bin);
  put(join(bin, "git"), `#!/bin/sh\ncase " $* " in *"$AGENTKIT_TEST_CURSOR_ROOT"*"config --get remote.origin.url"*) echo "simulated Cursor origin failure" >&2; exit 2;; esac\nexec ${JSON.stringify(realGit)} "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  kit.env.PATH = `${bin}:${process.env.PATH}`;
  kit.env.AGENTKIT_TEST_CURSOR_ROOT = clone;

  const result = kit.invoke("--tools", "cursor", "--plugins", "none");
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /simulated Cursor origin failure/);
  assert.equal(existsSync(join(clone, ".git")), true);
});

test("Cursor keeps its pinned plugin alongside Kilo and removes it only when requested", (t) => {
  const kit = installerFixture(t);
  const pinned = ownRepository(kit);
  kit.git(kit.repo, "tag", "v1.0.0");
  kit.mirror(kit.repo, origin);
  const clone = join(kit.home, ".cursor", "plugins", "local", "agentkit");
  const linked = join(kit.home, ".cursor", "skills", "example", "SKILL.md");
  const request = ["--tools", "cursor", "--plugins", "none"];
  // A preexisting folder belongs to the user even when a tag is eligible.
  const foreign = join(clone, "mine.txt");
  put(foreign, "user content\n");
  const refused = kit.invoke(...request);
  assertSuccess(refused);
  assert.match(refused.stdout, /Refusing to replace existing folder/);
  assert.equal(readFileSync(foreign, "utf8"), "user content\n");
  kit.git(kit.repo, "tag", "--delete", "v1.0.0");
  assertSuccess(kit.invoke(...request));
  assert.equal(existsSync(linked), true);
  kit.git(kit.repo, "tag", "v1.0.0");

  // Use a fresh Cursor home for the successful attempt so the foreign path stays intact.
  const secondHome = kit.root;
  kit.env.HOME = kit.env.USERPROFILE = secondHome;
  const secondClone = join(secondHome, ".cursor", "plugins", "local", "agentkit");
  assertSuccess(kit.invoke(...request));
  assert.equal(kit.git(secondClone, "rev-parse", "HEAD"), pinned);
  assert.deepEqual(readJson(join(kit.state, "checkouts.json"))["$cursor:agentkit"], { ref: "v1.0.0", sha: pinned });
  put(join(secondClone, "local-notes.txt"), "Cursor user's local work");
  assertSuccess(kit.invoke("--tools", "kilo", "--plugins", "none"));
  assert.equal(existsSync(secondClone), true);
  assertSuccess(kit.invoke("--tools", "cursor", "--plugins", "none", "--delivery", "links"));
  assert.equal(existsSync(secondClone), false);
  const backups = join(kit.state, "backups");
  const localBackup = readdirSync(backups, { encoding: "utf8", recursive: true })
    .find((file) => file.endsWith(join("cursor-plugin", "local-notes.txt")));
  assert.ok(localBackup);
  assert.equal(readFileSync(join(backups, localBackup), "utf8"), "Cursor user's local work");
  assert.equal(existsSync(join(secondHome, ".cursor", "skills", "example", "SKILL.md")), true);
  assert.equal(existsSync(join(secondHome, ".kilo", "skills", "example", "SKILL.md")), true);
  assert.equal(readFileSync(foreign, "utf8"), "user content\n");
});

test("Cursor and a manifest plugin named agentkit retain distinct checkout receipts", (t) => {
  const kit = installerFixture(t);
  putJson(kit.manifest, { agentkit: { repository: origin, ref: "v1.0.0", skills: "skills" } });
  const manifestCommit = ownRepository(kit);
  kit.git(kit.repo, "tag", "v1.0.0");
  put(join(kit.repo, "cursor-release.txt"), "newer Cursor release\n");
  const cursorCommit = kit.commit(kit.repo, "New Cursor release");
  kit.git(kit.repo, "tag", "v2.0.0");
  kit.mirror(kit.repo, origin);

  const result = kit.invoke("--tools", "cursor,kiro-cli", "--plugins", "agentkit", "--delivery", "native");
  assertSuccess(result);

  const receipts = readJson(join(kit.state, "checkouts.json"));
  assert.deepEqual(receipts.agentkit, { ref: "v1.0.0", sha: manifestCommit });
  assert.deepEqual(receipts["$cursor:agentkit"], { ref: "v2.0.0", sha: cursorCommit });
});

test("Cursor uses the newest published stable tag when the checkout has only a prerelease tag", (t) => {
  const kit = installerFixture(t);
  const stable = ownRepository(kit);
  kit.git(kit.repo, "tag", "v1.0.0");
  put(join(kit.repo, "release-candidate.txt"), "candidate\n");
  kit.commit(kit.repo, "Add prerelease candidate");
  kit.git(kit.repo, "tag", "v1.1.0-rc.1");
  put(join(kit.repo, "release-candidate.txt"), "main advanced\n");
  kit.commit(kit.repo, "Advance main beyond prerelease");
  kit.mirror(kit.repo, origin);

  const result = kit.invoke("--tools", "cursor", "--plugins", "none");
  assertSuccess(result);
  const clone = join(kit.home, ".cursor", "plugins", "local", "agentkit");
  assert.equal(kit.git(clone, "rev-parse", "HEAD"), stable);
  assert.deepEqual(readJson(join(kit.state, "checkouts.json"))["$cursor:agentkit"], { ref: "v1.0.0", sha: stable });
});

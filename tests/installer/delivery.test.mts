import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { readJson } from "../../src/installer/files.mts";
import { executable } from "../../src/installer/paths.mts";
import { assertSuccess, installerFixture, put, putJson, skill } from "./installer-fixture.mts";

const origin = "https://agentkit.invalid/test/agentkit.git";

function nativeFixture(kit: ReturnType<typeof installerFixture>, failing: string[] = []): string {
  const bin = join(kit.root, "bin");
  mkdirSync(bin);
  const git = executable("git");
  assert.ok(git, "Git is required for native delivery tests");
  symlinkSync(git, join(bin, "git"));
  const log = join(kit.root, "native.log");
  for (const host of ["claude", "codex"]) {
    writeFileSync(join(bin, host), `#!/bin/sh\nprintf '%s %s\\n' '${host}' "$*" >> "$AGENTKIT_TEST_NATIVE_LOG"\nif [ "$1:$2" = plugin:remove ] && [ "$AGENTKIT_TEST_FAIL_NATIVE_REMOVAL" = '${host}' ]; then exit 1; fi\nexit ${failing.includes(host) ? 1 : 0}\n`, { mode: 0o755 });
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

test("sole-reader Codex and Claude prefer native delivery, then Codex retracts for a second shared reader", { skip: process.platform === "win32" }, (t) => {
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
    assert.equal(existsSync(join(host, "skills", "vault", "SKILL.md")), true);
  }
  assert.equal(existsSync(shared), false);
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [
    `codex plugin marketplace add ${origin}`, "codex plugin add agentkit@agentkit",
    `claude plugin marketplace add ${origin}`, "claude plugin install agentkit@agentkit",
  ]);

  assertSuccess(kit.invoke("--tools", "kilo", ...flags));
  assert.deepEqual(readJson(state).resolved, { codex: "links", claude: "plugin", kilo: "links" });
  assert.equal(existsSync(shared), true);
  assert.equal(existsSync(join(kit.codex, "skills", "vault", "SKILL.md")), false);
  assert.equal(existsSync(join(kit.codex, "hooks.json")), true);
  assert.match(readFileSync(log, "utf8"), /^codex plugin remove agentkit@agentkit$/m);
  const calls = readFileSync(log, "utf8");
  assertSuccess(kit.invoke("--tools", "codex", ...flags));
  assert.equal(readFileSync(log, "utf8"), calls, "a narrowed run remembers competing readers");

  assertSuccess(kit.invoke("--uninstall"));
  assert.match(readFileSync(log, "utf8"), /^claude plugin uninstall agentkit@agentkit$/m);
  assert.equal(existsSync(state), false);
  assert.equal(existsSync(shared), false);
});

test("a failed native removal keeps delivery retryable without creating duplicate shared links", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const state = join(kit.state, "delivery.json");
  const shared = join(kit.home, ".agents", "skills", "example", "SKILL.md");
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));

  kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL = "codex";
  const failed = kit.invoke("--tools", "kilo", "--plugins", "none");
  assert.equal(failed.status, 1, failed.stdout);
  assert.match(failed.stdout, /codex plugin removal failed/);
  assert.deepEqual(readJson(state).resolved, { codex: "plugin" });
  assert.equal(existsSync(shared), false);

  delete kit.env.AGENTKIT_TEST_FAIL_NATIVE_REMOVAL;
  assertSuccess(kit.invoke("--tools", "kilo", "--plugins", "none"));
  assert.deepEqual(readJson(state).resolved, { codex: "links", kilo: "links" });
  assert.equal(existsSync(shared), true);
  assert.equal(readFileSync(log, "utf8").match(/^codex plugin remove agentkit@agentkit$/gm)?.length, 2);
});

test("retrying shared wiring after native removal finishes the prior reader", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  const log = nativeFixture(kit);
  const hooks = join(kit.codex, "hooks.json");
  const shared = join(kit.home, ".agents", "skills", "example");
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  put(join(shared, "SKILL.md"), "Unmanaged skill");
  assert.equal(kit.invoke("--tools", "kilo", "--plugins", "none").status, 1);
  assert.equal(existsSync(hooks), false);
  rmSync(shared, { recursive: true });
  assertSuccess(kit.invoke("--tools", "kilo", "--plugins", "none"));
  assert.equal(existsSync(hooks), true);
  assert.equal(readFileSync(log, "utf8").match(/^codex plugin remove agentkit@agentkit$/gm)?.length, 1);
});

test("a manually disabled native plugin can migrate when its CLI is missing", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  ownRepository(kit);
  nativeFixture(kit);
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  rmSync(join(kit.root, "bin", "codex"));
  const config = join(kit.codex, "config.toml");
  put(config, '[plugins."agentkit@agentkit"]\nenabled = true\n');
  assert.equal(kit.invoke("--tools", "kilo", "--plugins", "none").status, 1);
  put(config, '[plugins."agentkit@agentkit"]\nenabled = false\n');
  assertSuccess(kit.invoke("--tools", "kilo", "--plugins", "none"));
  assert.equal(existsSync(join(kit.codex, "hooks.json")), true);
});

test("native CLI failure installs shared and upstream skill links instead", { skip: process.platform === "win32" }, (t) => {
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
  assert.equal(existsSync(join(kit.home, ".agents", "skills", "example", "SKILL.md")), true);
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
  put(helper, `import { appendFileSync } from "node:fs";\nappendFileSync(process.env.AGENTKIT_TEST_NATIVE_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");\n`);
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

test("Cursor pins its local native plugin to the release and removes it when competing readers arrive", (t) => {
  const kit = installerFixture(t);
  const pinned = ownRepository(kit);
  kit.git(kit.repo, "tag", "v1.0.0");
  kit.mirror(kit.repo, origin);
  const clone = join(kit.home, ".cursor", "plugins", "local", "agentkit");
  const linked = join(kit.home, ".agents", "skills", "example", "SKILL.md");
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
  const secondHome = join(kit.root, "alternate home");
  mkdirSync(secondHome);
  kit.env.HOME = kit.env.USERPROFILE = secondHome;
  const secondClone = join(secondHome, ".cursor", "plugins", "local", "agentkit");
  assertSuccess(kit.invoke(...request));
  assert.equal(kit.git(secondClone, "rev-parse", "HEAD"), pinned);
  assert.deepEqual(readJson(join(kit.state, "checkouts.json")).agentkit, { ref: "v1.0.0", sha: pinned });
  put(join(secondClone, "local-notes.txt"), "Cursor user's local work");
  assertSuccess(kit.invoke("--tools", "kilo", "--plugins", "none"));
  assert.equal(existsSync(secondClone), false);
  const backups = join(kit.state, "backups");
  const localBackup = readdirSync(backups, { encoding: "utf8", recursive: true })
    .find((file) => file.endsWith(join("cursor-plugin", "local-notes.txt")));
  assert.ok(localBackup);
  assert.equal(readFileSync(join(backups, localBackup), "utf8"), "Cursor user's local work");
  assert.equal(existsSync(join(secondHome, ".agents", "skills", "example", "SKILL.md")), true);
  assert.equal(readFileSync(foreign, "utf8"), "user content\n");
});

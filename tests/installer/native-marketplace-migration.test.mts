import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";
import { readJson } from "../../src/installer/files.mts";
import { assertSuccess, installerFixture, put, putJson } from "./installer-fixture.mts";

const legacy = "https://github.com/VladButacu/agentkit.git";
const foreign = "https://example.invalid/custom-agentkit.git";

function migrationFixture(t: Parameters<typeof installerFixture>[0], tool: "codex" | "claude", remote = legacy, active = false) {
  const kit = installerFixture(t);
  const isCodex = tool === "codex";
  const config = isCodex ? join(kit.codex, "config.toml") : join(kit.claude, "settings.json");
  const log = join(kit.root, "native.log");
  const helper = join(kit.root, "host.mjs");
  const bin = join(kit.root, "bin");
  mkdirSync(bin);
  const hostSource = isCodex ? ".agents/plugins/marketplace.json" : ".claude-plugin/marketplace.json";
  putJson(join(kit.repo, hostSource), { name: "agentkit", plugins: [{ name: "agentkit", source: "./" }] });
  putJson(join(kit.repo, ".agentkit-package"), "agentkit");
  const state = join(kit.state, "delivery.json");
  const pinned = join(kit.codex, "skills", "example", "SKILL.md");
  putJson(state, { preference: "native", resolved: { [tool]: isCodex ? "links" : "plugin" } });
  if (isCodex) {
    const enabled = active ? '[plugins."agentkit@agentkit"]\nenabled = true\n' : "";
    put(config, `model = "mine"\n${enabled}[marketplaces.agentkit]\nsource_type = "git"\nsource = ${JSON.stringify(remote)}\n`);
    mkdirSync(join(kit.codex, "skills"), { recursive: true });
    symlinkSync(join(kit.repo, "skills", "example"), join(kit.codex, "skills", "example"), process.platform === "win32" ? "junction" : "dir");
  } else {
    putJson(config, {
      extraKnownMarketplaces: { agentkit: { source: { source: "git", url: remote }, autoUpdate: false }, unrelated: { source: { source: "github", repo: "owner/unrelated" } } },
      enabledPlugins: { "agentkit@agentkit": true },
    });
  }
  const datum = join(kit.claude, "plugins", "data", "agentkit-agentkit", "options.txt");
  if (!isCodex) put(datum, "user settings");

  put(helper, `import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const [plugin, verb, subverb, source] = process.argv.slice(2);
if (plugin === "app-server") process.exit(0);
const { AK_FIXTURE_LOG: log, AK_FIXTURE_CONFIG: config, AK_FIXTURE_REPO: repo,
  AK_FIXTURE_HOST: tool, AK_FIXTURE_FAIL: fail, AK_FIXTURE_REMOTE: remote, AK_FIXTURE_STATE: state } = process.env;
appendFileSync(log, JSON.stringify(process.argv.slice(2)) + "\\n");
if (plugin !== "plugin" || verb !== "marketplace") {
  if (fail === "plugin" && (verb === "add" || verb === "update")) process.exit(1);
  process.exit(0);
}
if (subverb === "remove" && tool === "codex") {
  writeFileSync(config, readFileSync(config, 'utf8').split('[marketplaces.agentkit]')[0]);
}
if (subverb === "add") {
  if (source === repo && fail === "malformed") {
    writeFileSync(config, "[marketplaces.agentkit\\n");
    console.error("pinned registration refused");
    process.exit(1);
  }
  if (fail === "connection" || (source === repo && (fail === "marketplace" || fail === "marker"))) {
    console.error(source === repo ? "pinned registration refused" : "legacy restoration unavailable");
    process.exit(1);
  }
  if (tool === "codex") {
    const contents = readFileSync(config, "utf8");
    if (contents.includes("[marketplaces.agentkit]") && source === repo) process.exit(1);
    const kind = source === remote ? "git" : "local";
    writeFileSync(config, contents + '[marketplaces.agentkit]\\nsource_type = ' + JSON.stringify(kind)
      + '\\nsource = ' + JSON.stringify(source) + '\\n');
  } else {
    const contents = JSON.parse(readFileSync(config, "utf8"));
    contents.extraKnownMarketplaces.agentkit = { source: { source: "directory", path: source } };
    writeFileSync(config, JSON.stringify(contents));
  }
  if (source === remote && fail === "marker") {
    const marker = state + "/codex-marketplace-migration.json";
    rmSync(marker);
    mkdirSync(marker);
  }
}
`);
  const windows = process.platform === "win32";
  const launcher = join(bin, windows ? `${tool}.cmd` : tool);
  put(launcher, windows
    ? '@echo off\r\n"%AK_FIXTURE_NODE%" "%AK_FIXTURE_HELPER%" %*\r\n'
    : '#!/bin/sh\nexec "$AK_FIXTURE_NODE" "$AK_FIXTURE_HELPER" "$@"\n');
  if (!windows) chmodSync(launcher, 0o755);
  for (const key of Object.keys(kit.env)) {
    if (key.toUpperCase() === "PATH" || key.toUpperCase() === "PATHEXT") delete kit.env[key];
  }
  kit.env.PATH = [bin, process.env.PATH ?? ""].join(delimiter);
  if (windows) kit.env.PATHEXT = ".EXE;.CMD";
  Object.assign(kit.env, {
    AK_FIXTURE_HOST: tool, AK_FIXTURE_HELPER: helper, AK_FIXTURE_NODE: process.execPath,
    AK_FIXTURE_LOG: log, AK_FIXTURE_CONFIG: config, AK_FIXTURE_REPO: kit.repo, AK_FIXTURE_REMOTE: remote, AK_FIXTURE_STATE: kit.state,
  });
  const calls = (): string[][] => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]) : [];
  const install = () => kit.invoke("--tools", tool, "--plugins", "none");
  return { kit, install, config, pinned, datum, calls };
}

test("Codex replaces an owned legacy Git marketplace and restores it if local registration fails", (t) => {
  const { kit, install, config, pinned, calls } = migrationFixture(t, "codex");
  kit.env.AK_FIXTURE_FAIL = "marketplace";
  assert.equal(install().status, 1);
  assert.equal(existsSync(pinned), true);
  assert.match(readFileSync(config, "utf8"), /source_type = "git"/);
  assert.deepEqual(calls(), [
    ["plugin", "marketplace", "remove", "agentkit"],
    ["plugin", "marketplace", "add", kit.repo],
    ["plugin", "marketplace", "add", legacy],
  ]);
  delete kit.env.AK_FIXTURE_FAIL;
  assertSuccess(install());
  assert.equal(existsSync(pinned), false);
  assert.match(readFileSync(config, "utf8"), /model = "mine"[\s\S]+source_type = "local"/);
  assert.deepEqual(calls().at(-1), ["plugin", "add", "agentkit@agentkit"]);
});

test("Codex retries if both local registration and restoring the legacy source fail", (t) => {
  const { kit, install, config, pinned, calls } = migrationFixture(t, "codex", legacy, true);
  kit.env.AK_FIXTURE_FAIL = "connection";
  const failed = install();
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.match(failed.stderr, /restore its previous source/);
  assert.match(failed.stderr, /pinned registration refused/);
  assert.match(failed.stderr, /legacy restoration unavailable/);
  assert.equal(existsSync(pinned), true);
  assert.doesNotMatch(readFileSync(config, "utf8"), /marketplaces.agentkit/);

  delete kit.env.AK_FIXTURE_FAIL;
  assertSuccess(install());
  assert.equal(existsSync(pinned), false);
  assert.match(readFileSync(config, "utf8"), /source_type = "local"/);
  assert.deepEqual(calls().slice(-2), [
    ["plugin", "marketplace", "add", kit.repo],
    ["plugin", "add", "agentkit@agentkit"],
  ]);
});

test("Codex recovery keeps the registration error when rereading settings fails", (t) => {
  const { kit, install } = migrationFixture(t, "codex", legacy, true);
  kit.env.AK_FIXTURE_FAIL = "malformed";
  const result = install();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /pinned registration refused/);
  assert.match(result.stderr, /recovery failed/);
  assert.match(result.stderr, /Invalid TOML|parse/i);
  assert.equal(existsSync(join(kit.state, "codex-marketplace-migration.json")), true);
});

test("Codex recovery keeps both errors when removing the migration marker fails", (t) => {
  const { kit, install } = migrationFixture(t, "codex", legacy, true);
  kit.env.AK_FIXTURE_FAIL = "marker";
  const result = install();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /pinned registration refused/);
  assert.match(result.stderr, /recovery failed/);
  assert.match(result.stderr, /EISDIR|EPERM|directory/i);
  assert.equal(lstatSync(join(kit.state, "codex-marketplace-migration.json")).isDirectory(), true);
});

test("Claude moves an active owned legacy source without uninstalling the plugin and retries a failed update", (t) => {
  const { kit, install, config, datum, calls } = migrationFixture(t, "claude");
  kit.env.AK_FIXTURE_FAIL = "plugin";
  assert.equal(install().status, 1);
  assert.equal(readFileSync(datum, "utf8"), "user settings");
  assert.deepEqual(readJson(config).enabledPlugins, { "agentkit@agentkit": true });
  assert.deepEqual(calls(), [
    ["plugin", "marketplace", "add", kit.repo, "--scope", "user"],
    ["plugin", "update", "agentkit@agentkit", "--scope", "user"],
  ]);
  delete kit.env.AK_FIXTURE_FAIL;
  assertSuccess(install());
  assert.equal(readFileSync(datum, "utf8"), "user settings");
  assert.deepEqual(readJson(config).extraKnownMarketplaces, {
    agentkit: { source: { source: "directory", path: kit.repo }, autoUpdate: false },
    unrelated: { source: { source: "github", repo: "owner/unrelated" } },
  });
  assert.deepEqual(calls().at(-1), ["plugin", "update", "agentkit@agentkit", "--scope", "user"]);
});

test("an unrelated Claude marketplace named agentkit is preserved", { skip: process.platform === "win32" }, (t) => {
  const { install, config, calls } = migrationFixture(t, "claude", foreign);
  putJson(config, { extraKnownMarketplaces: { agentkit: { source: { source: "git", url: foreign } } } });
  assertSuccess(install());
  assert.deepEqual(calls(), []);
  assert.deepEqual(readJson(config).extraKnownMarketplaces, { agentkit: { source: { source: "git", url: foreign } } });
});

test("a failed Git origin lookup stops legacy marketplace migration before host mutation", { skip: process.platform === "win32" }, (t) => {
  const { kit, install, config, calls } = migrationFixture(t, "claude", foreign);
  const realGitResult = spawnSync("which", ["git"], { encoding: "utf8" });
  assert.equal(realGitResult.status, 0, realGitResult.stderr);
  const realGit = realGitResult.stdout.trim();
  const bin = join(kit.root, "bin");
  kit.env.PATH = [bin, dirname(realGit)].join(delimiter);
  kit.init(kit.repo);
  kit.git(kit.repo, "remote", "add", "origin", foreign);
  const gitShim = join(kit.root, "git");
  const countFile = join(kit.root, "git-origin-count");
  put(gitShim, `#!/bin/sh
if [ "$3" = "config" ] && [ "$4" = "--get" ] && [ "$5" = "remote.origin.url" ]; then
  count=0
  [ -f "$AGENTKIT_TEST_GIT_COUNT" ] && count=$(cat "$AGENTKIT_TEST_GIT_COUNT")
  count=$((count + 1))
  printf '%s\\n' "$count" > "$AGENTKIT_TEST_GIT_COUNT"
  if [ "$count" -eq 1 ]; then echo 'simulated origin lookup failure' >&2; exit 7; fi
fi
exec "$AGENTKIT_TEST_SYSTEM_GIT" "$@"
`);
  chmodSync(gitShim, 0o755);
  Object.assign(kit.env, {
    PATH: [bin, kit.root, dirname(realGit)].join(delimiter),
    AGENTKIT_TEST_GIT_COUNT: countFile,
    AGENTKIT_TEST_SYSTEM_GIT: realGit,
  });
  const before = readFileSync(config, "utf8");

  const failed = install();

  assert.ok(existsSync(countFile), failed.stdout + failed.stderr);
  assert.equal(readFileSync(countFile, "utf8").trim(), "1", failed.stdout + failed.stderr);
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.match(failed.stderr, /Could not read Git origin.*simulated origin lookup failure/);
  assert.deepEqual(calls(), []);
  assert.equal(readFileSync(config, "utf8"), before);
});

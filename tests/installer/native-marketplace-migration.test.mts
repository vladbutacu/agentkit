import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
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
    symlinkSync(join(kit.repo, "skills", "example"), join(kit.codex, "skills", "example"), "dir");
  } else {
    putJson(config, {
      extraKnownMarketplaces: { agentkit: { source: { source: "git", url: remote }, autoUpdate: false }, unrelated: { source: { source: "github", repo: "owner/unrelated" } } },
      enabledPlugins: { "agentkit@agentkit": true },
    });
  }
  const datum = join(kit.claude, "plugins", "data", "agentkit-agentkit", "options.txt");
  if (!isCodex) put(datum, "user settings");

  put(helper, `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const [plugin, verb, subverb, source] = process.argv.slice(2);
const { AK_FIXTURE_LOG: log, AK_FIXTURE_CONFIG: config, AK_FIXTURE_REPO: repo,
  AK_FIXTURE_HOST: tool, AK_FIXTURE_FAIL: fail, AK_FIXTURE_REMOTE: remote } = process.env;
appendFileSync(log, JSON.stringify(process.argv.slice(2)) + "\\n");
if (plugin !== "plugin" || verb !== "marketplace") {
  if (fail === "plugin" && (verb === "add" || verb === "update")) process.exit(1);
  process.exit(0);
}
if (subverb === "remove" && tool === "codex") {
  writeFileSync(config, readFileSync(config, 'utf8').split('[marketplaces.agentkit]')[0]);
}
if (subverb === "add") {
  if (fail === "connection" || (source === repo && fail === "marketplace")) process.exit(1);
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
}
`);
  put(join(bin, tool), `#!/bin/sh\nexec "$AK_FIXTURE_NODE" "$AK_FIXTURE_HELPER" "$@"\n`);
  chmodSync(join(bin, tool), 0o755);
  kit.env.PATH = bin;
  Object.assign(kit.env, {
    AK_FIXTURE_HOST: tool, AK_FIXTURE_HELPER: helper, AK_FIXTURE_NODE: process.execPath,
    AK_FIXTURE_LOG: log, AK_FIXTURE_CONFIG: config, AK_FIXTURE_REPO: kit.repo, AK_FIXTURE_REMOTE: remote,
  });
  const calls = (): string[][] => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string[]) : [];
  const install = () => kit.invoke("--tools", tool, "--plugins", "none");
  return { kit, install, config, pinned, datum, calls };
}

test("Codex replaces an owned legacy Git marketplace and restores it if local registration fails", { skip: process.platform === "win32" }, (t) => {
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

test("Codex retries if both local registration and restoring the legacy source fail", { skip: process.platform === "win32" }, (t) => {
  const { kit, install, config, pinned, calls } = migrationFixture(t, "codex", legacy, true);
  kit.env.AK_FIXTURE_FAIL = "connection";
  const failed = install();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /restore its previous source/);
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

test("Claude moves an active owned legacy source without uninstalling the plugin and retries a failed update", { skip: process.platform === "win32" }, (t) => {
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

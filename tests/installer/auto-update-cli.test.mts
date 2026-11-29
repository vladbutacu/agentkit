import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertSuccess, installerFixture, put, putJson } from "./installer-fixture.mts";

test("installer status carries an explicit automatic update choice", (t) => {
  const kit = installerFixture(t);
  const flags = ["--status", "--tools", "claude", "--delivery", "links", "--plugins", "none"];
  for (const choice of ["--auto-update", "--no-auto-update"]) {
    const result = kit.invoke(...flags, choice);
    assertSuccess(result);
    assert.ok(JSON.parse(result.stdout).run_with.includes(choice));
  }
  const conflict = kit.invoke(...flags, "--auto-update", "--no-auto-update");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /Choose either --auto-update or --no-auto-update/);
  assert.equal(existsSync(kit.state), false);
});

test("a scheduled invocation exits cleanly when automatic updates are disabled", (t) => {
  const kit = installerFixture(t);
  assertSuccess(kit.invoke("--run-auto-update"));
  assert.equal(existsSync(kit.state), false);
});

test("automatic updates require a detached release even when a branch is tagged", (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "Fixture release");
  kit.git(kit.repo, "tag", "v1.0.0");
  const result = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "none", "--auto-update");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /require a detached Agentkit release checkout/);
  assert.equal(existsSync(kit.state), false);
});

test("an extracted Agentkit release can opt into automatic updates", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const result = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "none", "--auto-update");
  assertSuccess(result);
  assert.match(result.stdout, /Schedule daily Agentkit updates/);
  assert.equal(existsSync(kit.state), false);
});

test("an unattended refresh keeps saved plugin choices and leaves new ones pending", (t) => {
  const kit = installerFixture(t);
  const flags = ["--tools", "codex", "--delivery", "links"];
  assertSuccess(kit.invoke(...flags, "--plugins", "none"));
  const saved = join(kit.state, "plugins.json");
  const choices = readFileSync(saved, "utf8");
  putJson(kit.manifest, {
    optional: { description: "An optional new plugin", repository: "https://agentkit.invalid/plugins/optional.git" },
  });
  assertSuccess(kit.invoke(...flags, "--refresh-native"));
  assert.equal(readFileSync(saved, "utf8"), choices);
  assert.equal(JSON.parse(kit.invoke(...flags, "--status").stdout).flag, "--plugins");
});

test("an unattended refresh preserves Claude skill overrides and non-vault Kiro hooks", (t) => {
  const kit = installerFixture(t);
  const flags = ["--tools", "claude,kiro-cli", "--delivery", "links", "--plugins", "none"];
  assertSuccess(kit.invoke(...flags));
  const claude = join(kit.claude, "settings.json");
  const config = JSON.parse(readFileSync(claude, "utf8"));
  putJson(claude, { ...config, skillOverrides: { example: "off" } });
  const kiro = join(kit.home, ".kiro", "agents", "agentkit.json");
  const spec = JSON.parse(readFileSync(kiro, "utf8"));
  const foreign = { command: `python "${join(kit.home, "bin", "vault_hook.py")}" start` };
  const legacy = { command: `python "${join(kit.repo, "features", "obsidian", "scripts", "vault_hook.py")}" start` };
  putJson(kiro, { ...spec, hooks: { agentSpawn: [foreign, legacy] } });

  assertSuccess(kit.invoke(...flags, "--refresh-native"));
  assert.deepEqual(JSON.parse(readFileSync(claude, "utf8")).skillOverrides, { example: "off" });
  assert.deepEqual(JSON.parse(readFileSync(kiro, "utf8")).hooks, { agentSpawn: [foreign] });
});

test("an unattended refresh leaves a host-disabled optional plugin disabled", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const log = join(kit.root, "native-calls.log");
  writeFileSync(join(kit.root, "codex"), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$AGENTKIT_TEST_NATIVE_LOG"\n',
    { mode: 0o755 });
  kit.env.PATH = kit.root;
  kit.env.AGENTKIT_TEST_NATIVE_LOG = log;
  put(join(kit.codex, "config.toml"), '[plugins."optional@optional"]\nenabled = false\n');
  putJson(kit.manifest, { optional: { repository: "https://agentkit.invalid/plugins/optional.git", marketplace: "optional" } });

  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "optional", "--delivery", "links", "--refresh-native"));
  assert.equal(existsSync(log), false);
});

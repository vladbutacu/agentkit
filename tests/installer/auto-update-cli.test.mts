import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { assertSuccess, installerFixture, put, putJson } from "./installer-fixture.mts";

test("installer status carries an explicit automatic update choice", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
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

test("inventory prints read-only JSON and rejects installation options", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const result = kit.invoke("--inventory");
  assertSuccess(result);
  const inventory = JSON.parse(result.stdout);
  assert.ok(Array.isArray(inventory.tools));
  assert.ok(Array.isArray(inventory.globalSelection.features));
  assert.equal(existsSync(kit.state), false);

  const conflict = kit.invoke("--inventory", "--plugins", "none");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /--inventory does not accept --plugins/);
  assert.equal(existsSync(kit.state), false);
});

test("a scheduled invocation exits cleanly when automatic updates are disabled", (t) => {
  const kit = installerFixture(t);
  assertSuccess(kit.invoke("--run-auto-update"));
  assert.equal(existsSync(kit.state), false);
});

test("automatic updates require a detached release for every automatic mode spelling", (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "Fixture release");
  kit.git(kit.repo, "tag", "v1.0.0");
  for (const choice of [["--auto-update"], ["--update-mode", "automatic"]]) {
    const result = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "none", ...choice);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /require a detached Agentkit release checkout/);
  }
  assert.equal(existsSync(kit.state), false);
});

test("update actions reject dry-run instead of mutating the installation", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  for (const action of ["--update", "--run-auto-update", "--check-update"]) {
    const result = kit.invoke("--dry-run", action);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--dry-run cannot be combined/);
  }
  assert.equal(existsSync(kit.state), false);
});

test("update actions reject host selection because they use the installed selection", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  for (const action of ["--update", "--run-auto-update"]) {
    const result = kit.invoke(action, "--tools", "codex");
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /--tools cannot be combined/);
  }
  assert.equal(existsSync(kit.state), false);
});

test("maintenance actions reject setup choices instead of ignoring them", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  for (const [action, flag, value] of [["--update", "--plugins", "none"], ["--check-update", "--dream-time", "03:00"]] as const) {
    const result = kit.invoke(action, flag, value);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, new RegExp(`${action.replaceAll("-", "\\-")}.*${flag.replaceAll("-", "\\-")}`));
  }
  assert.equal(existsSync(kit.state), false);
});

test("setup rejects dream modifiers without an explicit runner", (t) => {
  const kit = installerFixture(t);
  const result = kit.invoke("--dry-run", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--dream-time", "03:00");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /--dream-time requires --dream/);
  const emptyRunner = kit.invoke("--dry-run", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--dream", "");
  assert.equal(emptyRunner.status, 1, emptyRunner.stdout);
  assert.match(emptyRunner.stderr, /--dream requires an agent name or none/);
  assert.equal(existsSync(kit.state), false);
});

test("an explicit update check reports Git failures without changing the notice marker", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "Tagless install");
  kit.git(kit.repo, "remote", "add", "origin", kit.repo);
  const marker = join(kit.state, "update-check.json");
  putJson(marker, { checked: 0, message: "keep", notified: 0 });
  const bin = join(kit.root, "failing-git");
  const realGit = spawnSync("which", ["git"], { encoding: "utf8" }).stdout.trim();
  put(join(bin, "git"), `#!/bin/sh\ncase " $* " in *" describe "*) echo "simulated describe failure" >&2; exit 2;; esac\nexec ${JSON.stringify(realGit)} "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  kit.env.PATH = `${bin}:${kit.env.PATH}`;

  const result = kit.invoke("--check-update");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /simulated describe failure/);
  assert.deepEqual(JSON.parse(readFileSync(marker, "utf8")), { checked: 0, message: "keep", notified: 0 });
});

test("an archive update check reads release metadata and reports only newer versions", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "1.2.0" });
  const metadata = join(kit.root, "release.json");
  const preload = new URL("./archive-release-preload.mjs", import.meta.url).href;
  const release = (version: string) => ({
    tag_name: `v${version}`, draft: false, prerelease: false, immutable: true,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", size: 1, digest: `sha256:${"0".repeat(64)}` }],
  });
  putJson(metadata, release("1.2.1"));
  kit.env.AGENTKIT_TEST_RELEASE_METADATA = metadata;
  kit.env.NODE_OPTIONS = `--import=${preload}`;

  const update = kit.invoke("--check-update");
  assertSuccess(update);
  assert.match(update.stdout, /Checked the archive release/);
  assert.match(update.stdout, /agentkit v1\.2\.1 available \(running v1\.2\.0\)/);
  assert.equal(existsSync(kit.state), false);
  assert.equal(existsSync(join(kit.codex, "hooks.json")), false);

  putJson(metadata, release("1.2.0"));
  const current = kit.invoke("--check-update");
  assertSuccess(current);
  assert.equal(current.stdout.trim(), "Checked the archive release");
  assert.equal(existsSync(kit.state), false);

  putJson(metadata, release("1.1.9"));
  const older = kit.invoke("--check-update");
  assertSuccess(older);
  assert.equal(older.stdout.trim(), "Checked the archive release");
  assert.equal(existsSync(kit.state), false);

  kit.env.AGENTKIT_TEST_RELEASE_FAILURE = "1";
  const failed = kit.invoke("--check-update");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /Injected archive release lookup failure/);
  assert.equal(existsSync(kit.state), false);
});

test("primary actions reject conflicts before Git or installer state is touched", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  for (const actions of [["--update", "--uninstall"], ["--check-update", "--run-auto-update"], ["--status", "--uninstall"]]) {
    const result = kit.invoke(...actions);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /Choose one primary action/);
  }
  assert.equal(existsSync(kit.state), false);
});

test("help exits before any requested action is dispatched", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  const result = kit.invoke("--help", "--update");
  assertSuccess(result);
  assert.match(result.stdout, /Options:.*--update/);
  assert.match(result.stdout, /--check-update refreshes Git tags and origin\/main in a checkout/);
  assert.match(result.stdout, /archive installs check published release metadata/);
  assert.equal(result.stderr, "");
  assert.equal(existsSync(kit.state), false);
});

test("disabled dream options are rejected in status and apply while bare none remains valid without Obsidian", (t) => {
  const kit = installerFixture(t);
  const base = ["--tools", "claude", "--plugins", "none", "--delivery", "links", "--dream", "none"];
  for (const modifier of [["--dream-model", "model"], ["--dream-time", "03:00"], ["--dream-command", "agent"]]) {
    const args = [...base, ...modifier];
    for (const prefix of [["--status"], []]) {
      const result = kit.invoke(...prefix, ...args);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stderr, /--dream none cannot be combined/);
    }
  }
  assertSuccess(kit.invoke(...base));
});

test("status and apply reject Codex efforts outside the selected model catalog", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const codex = join(kit.root, process.platform === "win32" ? "codex.mjs" : "codex");
  put(codex, `#!/usr/bin/env node
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  input += chunk;
  const lines = input.split("\\n");
  input = lines.pop() ?? "";
  for (const line of lines) {
    if (!line) continue;
    const request = JSON.parse(line);
    if (request.method === "initialize") process.stdout.write(JSON.stringify({ id: request.id, result: {} }) + "\\n");
    if (request.method === "model/list") process.stdout.write(JSON.stringify({ id: request.id, result: { data: [
      { id: "gpt-6-luna", model: "gpt-6-luna", hidden: false,
        supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "high" }] },
    ] } }) + "\\n");
  }
});
`);
  if (process.platform === "win32") {
    put(join(kit.root, "codex.cmd"), `@echo off\r\n"${process.execPath}" "${codex}" %*\r\n`);
    kit.env.PATHEXT = ".EXE;.CMD;.BAT";
  } else {
    chmodSync(codex, 0o755);
  }
  kit.env.PATH = [kit.root, kit.env.PATH].join(delimiter);
  const choices = ["--tools", "codex", "--delivery", "links", "--plugins", "none", "--instructions", "keep",
    "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "medium"];
  for (const result of [kit.invoke("--status", ...choices, "--no-auto-update"), kit.invoke("--dry-run", ...choices)]) {
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /Unsupported reasoning effort: medium/);
  }
  const unknownModel = [...choices];
  unknownModel[unknownModel.indexOf("gpt-6-luna")] = "gpt-6-unlisted";
  unknownModel[unknownModel.indexOf("medium")] = "low";
  for (const result of [kit.invoke("--status", ...unknownModel, "--no-auto-update"), kit.invoke("--dry-run", ...unknownModel)]) {
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /Unsupported Codex model: gpt-6-unlisted/);
  }
});

test("direct apply keeps global effort validation when Codex model discovery is unavailable", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  kit.env.PATH = "";
  const result = kit.invoke("--dry-run", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--instructions", "keep",
    "--codex-subagent-model", "other-model", "--codex-subagent-effort", "medium");
  assertSuccess(result);
});

test("status does not advertise automatic updates for an attached checkout", (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "Tagged release on attached branch");
  kit.git(kit.repo, "tag", "v1.0.0");
  const result = kit.invoke("--status", "--tools", "claude", "--delivery", "links", "--plugins", "none", "--instructions", "keep", "--auto-update");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /detached Agentkit release checkout/);
  assert.equal(existsSync(kit.state), false);
});

test("status validates a saved automatic update schedule against the checkout", (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "Tagged release on attached branch");
  kit.git(kit.repo, "tag", "v1.0.0");
  putJson(join(kit.state, "update-schedule.json"), { repo: kit.repo, enabled: true });
  const result = kit.invoke("--status", "--tools", "claude", "--delivery", "links", "--plugins", "none", "--instructions", "keep");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /detached Agentkit release checkout/);
});

test("apply validates a saved automatic update schedule against the checkout", (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.commit(kit.repo, "Tagged release on attached branch");
  kit.git(kit.repo, "tag", "v1.0.0");
  putJson(join(kit.state, "update-schedule.json"), { repo: kit.repo, enabled: true });
  const result = kit.invoke("--tools", "claude", "--delivery", "links", "--plugins", "none", "--instructions", "keep");
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /detached Agentkit release checkout/);
});

test("invalid plugin choices do not disable the update schedule", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const result = kit.invoke("--dry-run", "--tools", "codex", "--delivery", "links", "--plugins", "unknown", "--no-auto-update");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown plugins/);
  assert.doesNotMatch(result.stdout, /Disable scheduled Agentkit updates/);
});

test("an extracted Agentkit release can opt into automatic updates", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const result = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "none", "--auto-update");
  assertSuccess(result);
  assert.match(result.stdout, /Schedule daily Agentkit updates/);
  assert.equal(existsSync(kit.state), false);
});

test("update mode applies the same automatic or manual choice during installation", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");

  const automatic = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "none", "--update-mode", "automatic");
  assertSuccess(automatic);
  assert.match(automatic.stdout, /Schedule daily Agentkit updates/);

  const conflict = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "none", "--update-mode", "automatic", "--no-auto-update");
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /conflicts with --no-auto-update/);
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
  writeFileSync(join(kit.root, "codex"), '#!/bin/sh\nif [ "$1" != "app-server" ]; then printf "%s\\n" "$*" >> "$AGENTKIT_TEST_NATIVE_LOG"; fi\n',
    { mode: 0o755 });
  kit.env.PATH = kit.root;
  kit.env.AGENTKIT_TEST_NATIVE_LOG = log;
  put(join(kit.codex, "config.toml"), '[plugins."optional@optional"]\nenabled = false\n');
  putJson(kit.manifest, { optional: { repository: "https://agentkit.invalid/plugins/optional.git", marketplace: "optional" } });

  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "optional", "--delivery", "links", "--refresh-native"));
  assert.equal(existsSync(log), false);
});

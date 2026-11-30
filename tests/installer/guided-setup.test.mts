import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { readTargetSource } from "../../src/installer/files.mts";
import { assertSuccess, installerFixture, put, putJson, snapshot } from "./installer-fixture.mts";

test("guided setup requires a permanent release directory before preview or apply", (t) => {
  const kit = installerFixture(t);
  const staging = join(kit.root, "temp");
  const staged = join(staging, "agentkit");
  const permanent = join(kit.home, ".agentkit");
  mkdirSync(staging);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  renameSync(kit.repo, staged);
  const env = { ...kit.env, TMPDIR: kit.root, TMP: kit.root, TEMP: kit.root, PATH: "" };
  const invoke = (source: string, ...flags: string[]) => spawnSync(
    process.execPath, [join(source, "hooks", "runtime", "install.mjs"), ...flags], { env, encoding: "utf8" },
  );
  const choices = ["--tools", "codex", "--delivery", "links", "--plugins", "none",
    "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit"];
  const before = snapshot(kit.home);
  for (const flags of [["--status", ...choices, "--auto-update"], [...choices, "--auto-update"],
    [...choices, "--no-auto-update"]]) {
    const result = invoke(staged, ...flags);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /temporary directory/);
    assert.ok(result.stderr.includes(permanent), result.stderr);
    assert.deepEqual(snapshot(kit.home), before);
  }

  renameSync(staged, permanent);
  const preview = invoke(permanent, "--status", ...choices, "--no-auto-update");
  assertSuccess(preview);
  const { step, run_with: flags } = JSON.parse(preview.stdout);
  assert.equal(step, "done");
  assert.equal(existsSync(kit.state), false);
  assertSuccess(invoke(permanent, ...flags));
  rmSync(staging, { recursive: true });
  const skill = join(kit.codex, "skills", "example");
  assert.equal(readTargetSource(skill), join(permanent, "skills", "example"));
  assert.match(readFileSync(join(skill, "SKILL.md"), "utf8"), /name: example/);
  const rules = join(permanent, "instructions", "global.md").replaceAll("\\", "/");
  assert.ok(readFileSync(join(kit.codex, "AGENTS.md"), "utf8").includes(rules));
});

test("status asks for host and delivery before optional setup and returns a read-only preview", (t) => {
  const kit = installerFixture(t);
  const host = JSON.parse(kit.invoke("--status").stdout);
  assert.equal(host.step, "tools");
  assert.ok(host.options.some((option: { value: string }) => option.value === "codex"));
  const delivery = JSON.parse(kit.invoke("--status", "--tools", "codex").stdout);
  assert.equal(delivery.step, "delivery");
  assert.deepEqual(delivery.options.map((option: { value: string }) => option.value), ["links", "native"]);
  const plugins = JSON.parse(kit.invoke("--status", "--tools", "codex", "--delivery", "links").stdout);
  assert.equal(plugins.step, "plugins");
  assert.equal(existsSync(kit.state), false);
});

test("refresh preview asks for plugins when choices are missing and keeps saved choices pending", (t) => {
  const kit = installerFixture(t);
  putJson(kit.manifest, {
    optional: { description: "An optional plugin", repository: "https://agentkit.invalid/plugins/optional.git" },
  });
  const missing = kit.invoke("--status", "--tools", "codex", "--delivery", "links", "--refresh-native");
  assertSuccess(missing);
  const question = JSON.parse(missing.stdout);
  assert.equal(question.step, "plugins");
  assert.ok(question.options.some((option: { value: string }) => option.value === "optional"));
  assert.equal(existsSync(kit.state), false);

  putJson(join(kit.state, "plugins.json"), { selected: [], offered: ["obsidian"] });
  const saved = kit.invoke("--status", "--tools", "codex", "--delivery", "links", "--refresh-native",
    "--no-auto-update", "--instructions", "keep", "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit");
  assertSuccess(saved);
  const preview = JSON.parse(saved.stdout);
  assert.equal(preview.step, "done");
  assert.ok(preview.run_with.includes("--refresh-native"));
  assert.ok(!preview.run_with.includes("--plugins"));
});

test("status forwards a standalone dream command into the guided install", (t) => {
  const kit = installerFixture(t);
  const result = kit.invoke("--status", "--tools", "claude", "--delivery", "links", "--plugins", "obsidian",
    "--no-auto-update", "--instructions", "keep", "--dream-command", "runner --flag", "--dream-time", "01:45");
  assert.equal(result.status, 0, result.stderr);
  const step = JSON.parse(result.stdout);
  assert.equal(step.step, "done");
  assert.deepEqual(step.run_with, ["--plugins", "obsidian", "--tools", "claude", "--delivery", "links", "--no-auto-update",
    "--dream", "command", "--dream-command", "runner --flag", "--dream-time", "01:45", "--instructions", "keep"]);
  assert.equal(existsSync(kit.state), false);
});

test("status rejects mutating installer actions before changing installed state", (t) => {
  const kit = installerFixture(t);
  put(join(kit.home, ".agentkit", "existing.txt"), "preserve me");
  const before = snapshot(kit.home);

  const result = kit.invoke("--status", "--uninstall");

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Choose one primary action.*--status, --uninstall/);
  assert.deepEqual(snapshot(kit.home), before);
});

test("a failed automatic schedule leaves the delivery incomplete so setup asks again", (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const scheduler = process.platform === "darwin" ? "launchctl" : process.platform === "win32" ? "schtasks.cmd" : "systemctl";
  const launcher = join(kit.root, scheduler);
  put(launcher, process.platform === "win32"
    ? "@echo off\r\necho scheduler unavailable 1>&2\r\nexit /b 1\r\n"
    : "#!/bin/sh\necho scheduler unavailable >&2\nexit 1\n");
  if (process.platform !== "win32") chmodSync(launcher, 0o755);
  kit.env.PATH = [kit.root, process.env.PATH].filter(Boolean).join(delimiter);

  const failed = kit.invoke("--tools", "claude", "--plugins", "none", "--delivery", "links",
    "--instructions", "keep", "--auto-update");
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.match(failed.stderr, /scheduler unavailable/);
  const delivery = JSON.parse(readFileSync(join(kit.state, "delivery.json"), "utf8"));
  assert.equal(delivery.complete, false);
  assert.equal(existsSync(join(kit.state, "update-schedule.json")), false);

  const retry = kit.invoke("--status", "--tools", "claude", "--plugins", "none", "--delivery", "links", "--instructions", "keep");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(JSON.parse(retry.stdout).step, "auto_update");
});

test("Codex status asks for model and effort in order, then forwards all answers", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  put(join(kit.repo, ".agentkit-package"), "agentkit\n");
  const codex = join(kit.root, "codex");
  put(codex, `#!/usr/bin/env node
let input = "";
require("node:fs").writeFileSync(process.env.AGENTKIT_CATALOG_HOME_CAPTURE, process.env.CODEX_HOME);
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
      { id: "gpt-6-luna", model: "gpt-6-luna", displayName: "GPT-6 Luna", hidden: false,
        supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "high" }, { reasoningEffort: "future-effort" }] },
      { id: "gpt-6-compact", model: "gpt-6-compact", displayName: "GPT-6 Compact", hidden: false,
        supportedReasoningEfforts: [{ reasoningEffort: "low" }] },
    ] } }) + "\\n");
  }
});
  `);
  chmodSync(codex, 0o755);
  kit.env.PATH = `${kit.root}:${process.env.PATH}`;
  const catalogHome = join(kit.root, "catalog-home");
  kit.env.AGENTKIT_CATALOG_HOME_CAPTURE = catalogHome;
  const base = ["--status", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--auto-update"];

  const model = JSON.parse(kit.invoke(...base).stdout);
  assert.equal(model.step, "subagent_model");
  assert.ok(model.options.some((option: { value: string }) => option.value === "inherit"));
  assert.ok(model.options.some((option: { value: string }) => option.value === "gpt-6-luna"));
  assert.equal(existsSync(kit.codex), false);
  assert.notEqual(readFileSync(catalogHome, "utf8"), kit.codex);
  assert.equal(existsSync(readFileSync(catalogHome, "utf8")), false);

  const effort = JSON.parse(kit.invoke(...base, "--codex-subagent-model", "gpt-6-luna").stdout);
  assert.equal(effort.step, "subagent_effort");
  assert.deepEqual(effort.options.map((option: { value: string }) => option.value), ["inherit", "low", "high"]);
  const customModelResult = kit.invoke(...base, "--codex-subagent-model", "other-model");
  assert.equal(customModelResult.status, 1);
  assert.match(customModelResult.stderr, /Unsupported Codex model: other-model/);
  const invalidModel = kit.invoke(...base, "--codex-subagent-model", "../provider/config.toml");
  assert.equal(invalidModel.status, 1);
  assert.match(invalidModel.stderr, /invalid Codex model id/i);
  const invalid = kit.invoke(...base, "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "extreme");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /unsupported reasoning effort/i);

  const done = JSON.parse(kit.invoke(...base, "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high",
    "--instructions", "append").stdout);
  assert.equal(done.step, "done");
  assert.deepEqual(done.run_with, [
    "--plugins", "none", "--tools", "codex", "--delivery", "links", "--auto-update", "--instructions", "append",
    "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high",
  ]);
  assert.equal(existsSync(kit.state), false);

  const saved = kit.invoke("--tools", "codex", "--delivery", "links", "--plugins", "none", "--instructions", "keep",
    "--codex-subagent-model", "gpt-6-luna", "--codex-subagent-effort", "high");
  assertSuccess(saved);
  const partial = JSON.parse(kit.invoke(...base, "--instructions", "append", "--codex-subagent-effort", "low").stdout);
  assert.equal(partial.step, "done");
  assert.ok(partial.run_with.includes("gpt-6-luna"));
  assert.ok(partial.run_with.includes("low"));
  const changedModel = JSON.parse(kit.invoke(...base, "--instructions", "append", "--codex-subagent-model", "gpt-6-compact").stdout);
  assert.equal(changedModel.step, "subagent_effort");
  assert.deepEqual(changedModel.options.map((option: { value: string }) => option.value), ["inherit", "low"]);
  const explicitUnsupported = kit.invoke(...base, "--instructions", "append", "--codex-subagent-model", "gpt-6-compact",
    "--codex-subagent-effort", "high");
  assert.equal(explicitUnsupported.status, 1);
  assert.match(explicitUnsupported.stderr, /unsupported reasoning effort/i);
});

test("offline Codex setup accepts a constrained model id and standard efforts", (t) => {
  const kit = installerFixture(t);
  const flags = ["--status", "--tools", "codex", "--delivery", "links", "--plugins", "none", "--no-auto-update"];
  kit.env.PATH = "";
  const model = JSON.parse(kit.invoke(...flags).stdout);
  assert.equal(model.step, "subagent_model");
  assert.equal(model.free_text, true);
  const invalidModel = kit.invoke(...flags, "--codex-subagent-model", "../config.toml");
  assert.equal(invalidModel.status, 1);
  assert.match(invalidModel.stderr, /invalid Codex model id/i);
  const invalidEffort = kit.invoke(...flags, "--codex-subagent-model", "custom-model", "--codex-subagent-effort", "extreme");
  assert.equal(invalidEffort.status, 1);
  assert.match(invalidEffort.stderr, /unsupported reasoning effort/i);
  const done = kit.invoke(...flags, "--codex-subagent-model", "custom-model", "--codex-subagent-effort", "high");
  assertSuccess(done);
  assert.ok(JSON.parse(done.stdout).run_with.includes("custom-model"));
  assert.equal(existsSync(kit.codex), false);
});

test("a stalled Codex catalog probe is bounded and uses an isolated home", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const codex = join(kit.root, "codex");
  put(codex, "#!/usr/bin/env node\nrequire('node:fs').writeFileSync(process.env.AGENTKIT_CATALOG_HOME_CAPTURE, process.env.CODEX_HOME);\nprocess.on('SIGTERM', () => {});\nsetInterval(() => {}, 1000);\n");
  chmodSync(codex, 0o755);
  kit.env.PATH = `${kit.root}:${process.env.PATH}`;
  const capture = join(kit.root, "catalog-home");
  kit.env.AGENTKIT_CATALOG_HOME_CAPTURE = capture;
  const started = Date.now();
  const result = spawnSync(process.execPath, [join(kit.repo, "hooks", "runtime", "install.mjs"), "--status", "--tools", "codex",
    "--delivery", "links", "--plugins", "none", "--no-auto-update"], { env: kit.env, encoding: "utf8", timeout: 10_000 });
  assertSuccess(result);
  assert.equal(JSON.parse(result.stdout).step, "subagent_model");
  assert.ok(Date.now() - started < 6_000);
  const isolatedHome = readFileSync(capture, "utf8");
  assert.notEqual(isolatedHome, kit.codex);
  assert.equal(existsSync(isolatedHome), false);
  assert.equal(existsSync(kit.codex), false);
});

test("status reads saved plugin choices without creating or changing setup state", (t) => {
  const kit = installerFixture(t);
  const state = join(kit.state, "plugins.json");
  put(state, JSON.stringify({ selected: [], offered: ["obsidian"] }));
  const before = readFileSync(state, "utf8");
  const result = kit.invoke("--status", "--tools", "codex", "--delivery", "links");
  assertSuccess(result);
  assert.equal(JSON.parse(result.stdout).step, "auto_update");
  assert.equal(readFileSync(state, "utf8"), before);
});

test("reconfiguration preserves manual updates inferred from existing delivery state", (t) => {
  const kit = installerFixture(t);
  put(join(kit.state, "delivery.json"), JSON.stringify({ preference: "links", resolved: { codex: "links" } }));
  const result = kit.invoke("--status", "--tools", "claude", "--delivery", "links", "--plugins", "none");
  assertSuccess(result);
  const preview = JSON.parse(result.stdout);
  assert.equal(preview.step, "done");
  assert.ok(preview.run_with.includes("--no-auto-update"));
});

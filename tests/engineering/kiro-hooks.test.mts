import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { InstallerFiles } from "../../src/installer/files.mts";
import type * as kiroHooksModule from "../../src/installer/hosts/kiro/hooks.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { installerFixture, putJson } from "../installer/installer-fixture.mts";
import { engineeringContext } from "../../hooks/engineering/context.mts";

const { syncKiroHooks } =
  await import(new URL("../../.typescript-build/src/installer/hosts/kiro/hooks.mjs", import.meta.url).href) as typeof kiroHooksModule;

function fixturePaths(repo: string, home: string) {
  const paths = installPaths(repo);
  return { ...paths, home, tools: { ...paths.tools,
    "kiro-cli": join(home, ".kiro"), "kiro-ide": join(home, ".kiro") } };
}

test("Kiro registers standalone user hooks and removes only its own file", (t) => {
  const kit = installerFixture(t);
  const paths = fixturePaths(kit.repo, kit.home);
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const folder = join(kit.home, ".kiro", "hooks");
  const config = join(folder, "agentkit-engineering-mode.json");
  const external = join(folder, "my-hook.json");
  putJson(external, { version: "v1", hooks: [{ name: "my-hook" }] });
  syncKiroHooks(writer, paths, true);
  const file = JSON.parse(readFileSync(config, "utf8"));
  assert.equal(file.version, "v1");
  assert.deepEqual(file.hooks.map((hook: { trigger: string }) => hook.trigger),
    ["SessionStart", "UserPromptSubmit", "PostCompact"]);
  assert.ok(file.hooks.every((hook: { action: { type: string; command: string } }) =>
    hook.action.type === "command" && hook.action.command.includes("kiro-mode.mjs")));
  syncKiroHooks(writer, paths, true);
  syncKiroHooks(writer, paths, false);
  assert.equal(existsSync(config), false);
  assert.equal(existsSync(external), true);
});

test("Kiro records Analytics through its own hook file that install, reinstall and uninstall manage alone", (t) => {
  const kit = installerFixture(t);
  const paths = fixturePaths(kit.repo, kit.home);
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const folder = join(kit.home, ".kiro", "hooks");
  const config = join(folder, "agentkit-analytics.json");
  const external = join(folder, "my-hook.json");
  putJson(external, { version: "v1", hooks: [{ name: "my-hook" }] });
  syncKiroHooks(writer, paths, true);
  const first = readFileSync(config, "utf8");
  const file = JSON.parse(first);
  assert.equal(file.version, "v1");
  assert.deepEqual(file.hooks.map((hook: { trigger: string }) => hook.trigger),
    ["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop", "SubagentStop", "SessionEnd"]);
  assert.ok(file.hooks.every((hook: { action: { type: string; command: string }; timeout: number }) =>
    hook.action.type === "command" && /record\.mjs["']? "?kiro"?$/.test(hook.action.command) && hook.timeout <= 5));
  syncKiroHooks(writer, paths, true);
  assert.equal(readFileSync(config, "utf8"), first);
  syncKiroHooks(writer, paths, false);
  assert.equal(existsSync(config), false);
  assert.equal(existsSync(join(folder, "agentkit-engineering-mode.json")), false);
  assert.equal(existsSync(external), true);
});

test("Kiro keeps an unmanaged Analytics hook file and refuses to replace it", (t) => {
  const kit = installerFixture(t);
  const paths = fixturePaths(kit.repo, kit.home);
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const config = join(kit.home, ".kiro", "hooks", "agentkit-analytics.json");
  const foreign = { version: "v1", hooks: [{ name: "mine" }] };
  putJson(config, foreign);
  assert.throws(() => syncKiroHooks(writer, paths, true), /Refusing to replace/);
  syncKiroHooks(writer, paths, false);
  assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), foreign);
});

test("Kiro hook config preserves an unrelated file at the reserved path", (t) => {
  const kit = installerFixture(t);
  const paths = fixturePaths(kit.repo, kit.home);
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const config = join(kit.home, ".kiro", "hooks", "agentkit-engineering-mode.json");
  const foreign = { version: "v1", hooks: [{ name: "my-hook" }] };
  putJson(config, foreign);
  assert.throws(() => syncKiroHooks(writer, paths, true), /Refusing to replace/);
  syncKiroHooks(writer, paths, false);
  assert.deepEqual(JSON.parse(readFileSync(config, "utf8")), foreign);
});

test("Kiro hook registration rejects a parent symlink outside the configured root", (t) => {
  const kit = installerFixture(t);
  const paths = fixturePaths(kit.repo, kit.home);
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  const outside = join(kit.root, "external-kiro-hooks");
  mkdirSync(outside, { recursive: true });
  const hookDirectory = join(kit.home, ".kiro", "hooks");
  mkdirSync(join(kit.home, ".kiro"), { recursive: true });
  symlinkSync(outside, hookDirectory, "junction");

  assert.throws(() => syncKiroHooks(writer, paths, true), /parent escapes its configured root/);
  assert.equal(existsSync(join(outside, "agentkit-engineering-mode.json")), false);
});

test("Kiro startup emits plain context and mode commands use USER_PROMPT", (t) => {
  const kit = installerFixture(t);
  const entry = fileURLToPath(new URL("../../hooks/engineering/kiro-mode.mjs", import.meta.url));
  function run(event: Record<string, unknown>, prompt?: string) {
    const result = spawnSync(process.execPath, [entry], {
      input: JSON.stringify(event),
      env: { ...kit.env, USER_PROMPT: prompt },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  const event = { session_id: "kiro-test-session" };
  assert.match(run({ ...event, hook_event_name: "SessionStart" }), /^Agentkit engineering mode: full\./);
  assert.match(run({ ...event, hook_event_name: "UserPromptSubmit" }, "/engineering-mode ultra"),
    /^Agentkit engineering mode: ultra\./);
  assert.match(run({ ...event, hook_event_name: "agentSpawn" }), /^Agentkit engineering mode: ultra\./);
  assert.match(run({ ...event, hook_event_name: "PostCompact" }), /^Agentkit engineering mode: ultra\./);
  assert.match(run({ ...event, hook_event_name: "UserPromptSubmit", prompt: "" }, "/engineering-mode lite"),
    /^Agentkit engineering mode: lite\./);
  assert.equal(run({ ...event, hook_event_name: "UserPromptSubmit" }, "hello"), "");
  assert.match(run({ ...event, hook_event_name: "userPromptSubmit", prompt: "/engineering-mode off" }),
    /^Agentkit engineering mode: off\./);
  assert.equal(run({ ...event, hook_event_name: "SubagentStop" }), "");
});

test("importing the Kiro hook does not wait for stdin", async (t) => {
  const entry = fileURLToPath(new URL("../../hooks/engineering/kiro-mode.mjs", import.meta.url));
  const child = spawn(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(entry).href)}); console.log("imported")`], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => child.kill());
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      once(child.stdout, "data"),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Kiro hook import waited for stdin")), 2_000); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  child.stdin.end();
  const [code] = await once(child, "close");
  assert.equal(code, 0);
  assert.equal(output, "imported\n");
});

test("an invalid child mode does not mask a valid parent mode", async (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit mode context "));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const oldState = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = state;
  t.after(() => {
    if (oldState === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = oldState;
  });
  const directory = join(state, "agentkit", "engineering-mode", "kilo");
  mkdirSync(directory, { recursive: true });
  const pathFor = (id: string) => join(directory, createHash("sha256").update(id).digest("hex"));
  writeFileSync(pathFor("child"), "");
  writeFileSync(pathFor("parent"), "ultra");
  const context = await engineeringContext("kilo", { session_id: "child", parent_session_ids: ["parent"] }, "SessionStart");
  assert.match(context, /^Agentkit engineering mode: ultra\./);
});

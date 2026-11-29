import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../", import.meta.url));

function dashboardFixture(directory: string) {
  const path = join(directory, "hooks", "telemetry", "dashboard.mjs");
  mkdirSync(join(directory, "hooks", "telemetry"), { recursive: true });
  writeFileSync(path, `
    import { appendFileSync } from "node:fs";
    import { fileURLToPath } from "node:url";
    appendFileSync(fileURLToPath(new URL("./opens.jsonl", import.meta.url)), JSON.stringify(process.argv.slice(2)) + "\\n");
    if (process.env.AGENTKIT_TEST_FAIL_LAUNCH) process.exitCode = 1;
  `);
  return join(directory, "hooks", "telemetry", "opens.jsonl");
}

test("Codex opens the dashboard for exact user commands without a model request", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit launch "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const engineering = join(directory, "hooks", "engineering");
  mkdirSync(engineering, { recursive: true });
  for (const name of ["engineering-mode.mts", "session-stats.mjs"]) {
    copyFileSync(join(repository, "hooks", "engineering", name), join(engineering, name));
  }
  mkdirSync(join(directory, "hooks", "runtime"));
  copyFileSync(join(repository, "hooks", "runtime", "prose-instruction.mjs"), join(directory, "hooks", "runtime", "prose-instruction.mjs"));
  const opens = dashboardFixture(directory);

  function run(prompt: string, fail = false) {
    const result = spawnSync(process.execPath, [join(engineering, "engineering-mode.mts"), "codex"], {
      encoding: "utf8",
      env: { ...process.env, XDG_STATE_HOME: directory, ...(fail && { AGENTKIT_TEST_FAIL_LAUNCH: "1" }) },
      input: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "test-session", prompt }),
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }

  assert.equal(run("Explain how to open Agentkit dashboard"), "");
  assert.equal(run("/agentkit-dashboard --help"), "");
  assert.ok(!existsSync(opens));
  for (const command of ["open Agentkit dashboard", "/agentkit-dashboard"]) {
    assert.deepEqual(JSON.parse(run(command)), { decision: "block", reason: "Opened the Agentkit dashboard." });
  }
  assert.equal(readFileSync(opens, "utf8"), '["--open"]\n["--open"]\n');
  assert.deepEqual(JSON.parse(run("open Agentkit dashboard", true)), {
    decision: "block",
    reason: "Could not open the Agentkit dashboard. Open it from a local terminal.",
  });
});

test("Cursor's status bar and palette share the local dashboard action", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit editor "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const extensionSource = join(directory, "hooks", "cursor", "extension");
  const extensionCopy = join(directory, "installed extension");
  cpSync(join(repository, "hooks", "cursor", "extension"), extensionSource, { recursive: true });
  cpSync(extensionSource, extensionCopy, { recursive: true });
  writeFileSync(join(extensionCopy, ".agentkit-source"), extensionSource + "\n");
  const opens = dashboardFixture(directory);

  for (const extension of [extensionSource, extensionCopy]) {
    const mock = join(extension, "node_modules", "vscode");
    mkdirSync(mock, { recursive: true });
    writeFileSync(join(mock, "index.js"), `
      const commands = new Map();
      const item = { show() { item.visible = true; } };
      module.exports = {
        item, callbacks: commands,
        StatusBarAlignment: { Left: 1 },
        commands: { registerCommand(id, callback) { commands.set(id, callback); } },
        window: {
          createStatusBarItem() { return item; },
          showErrorMessage(message) { throw Error(message); },
        },
      };
    `);
    const require = createRequire(join(extension, "package.json"));
    const manifest = require("./package.json");
    const vscode = require("vscode");
    const context = { subscriptions: [] };
    require(manifest.main).activate(context);
    assert.ok(vscode.item.visible);
    assert.equal(vscode.item.tooltip, "Open Agentkit dashboard");
    assert.equal(vscode.item.command, manifest.contributes.commands[0].command);
    await vscode.callbacks.get(vscode.item.command)();
  }

  assert.equal(readFileSync(opens, "utf8"), '["--open"]\n["--open"]\n');
});

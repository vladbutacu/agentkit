import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const extensionCode = readFileSync(new URL("../../hooks/cursor/extension/extension.cjs", import.meta.url), "utf8");
const nativeRequire = createRequire(import.meta.url);

function activateExtension(failure?: Error) {
  const root = mkdtempSync(join(tmpdir(), "agentkit cursor extension "));
  const extension = join(root, "hooks", "cursor", "extension");
  mkdirSync(extension, { recursive: true });
  writeFileSync(join(extension, ".agentkit-source"), extension);
  const calls: { command: string; args: string[]; options: object }[] = [];
  const errors: string[] = [];
  const handlers = new Map<string, () => Promise<void>>();
  const button: {
    show(): void; name: string; text: string; tooltip: string;
    accessibilityInformation: { label: string; role: string }; command: string;
  } = { show() {}, name: "", text: "", tooltip: "", accessibilityInformation: { label: "", role: "" }, command: "" };
  const vscode = {
    StatusBarAlignment: { Left: 1 },
    window: {
      createStatusBarItem: () => button,
      showErrorMessage: (message: string) => errors.push(message),
    },
    commands: {
      registerCommand: (name: string, handler: () => Promise<void>) => {
        handlers.set(name, handler);
        return { dispose() {} };
      },
    },
  };
  const fakeRequire = (name: string) => {
    if (name === "node:child_process") return { execFile: (command: string, args: string[], options: object, callback: (error: Error | null) => void) => {
      calls.push({ command, args, options });
      callback(failure ?? null);
    } };
    if (name === "node:fs") return nativeRequire("node:fs");
    if (name === "node:path") return nativeRequire("node:path");
    if (name === "node:util") return nativeRequire("node:util");
    if (name === "vscode") return vscode;
    throw new Error(`Unexpected module: ${name}`);
  };
  const module = { exports: {} as { activate?: (context: { subscriptions: unknown[] }) => void } };
  runInNewContext(extensionCode, { require: fakeRequire, module, __dirname: extension });
  const subscriptions: unknown[] = [];
  module.exports.activate?.({ subscriptions });
  return { root, button, calls, errors, handlers, subscriptions };
}

test("Cursor dashboard extension registers an accessible action and launches the packaged dashboard", async (t) => {
  const extension = activateExtension();
  t.after(() => rmSync(extension.root, { recursive: true, force: true }));
  assert.equal(extension.button.name, "Agentkit dashboard");
  assert.equal(extension.button.accessibilityInformation.label, "Open Agentkit dashboard");
  assert.equal(extension.button.command, "agentkit.openDashboard");
  assert.equal(extension.subscriptions.length, 2);
  await extension.handlers.get("agentkit.openDashboard")?.();
  assert.deepEqual(extension.calls.map(({ command, args }) => [command, Array.from(args)]), [[
    "node", [join(extension.root, "hooks", "telemetry", "dashboard.mjs"), "--open"],
  ]]);
  assert.deepEqual(extension.errors, []);
});

test("Cursor dashboard extension reports launch failures to the host", async (t) => {
  const extension = activateExtension(new Error("launch failed"));
  t.after(() => rmSync(extension.root, { recursive: true, force: true }));
  await extension.handlers.get("agentkit.openDashboard")?.();
  assert.deepEqual(extension.errors, [
    "Could not open the Agentkit dashboard. Check that Agentkit is installed and Node.js 26 is available to Cursor.",
  ]);
});

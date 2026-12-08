import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { testRender, type JSX } from "@opentui/solid";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const root = process.cwd();

test("OpenCode's process utility loads with its cross-spawn dependency", async () => {
  await import("@opencode/util/process");
});

test("the staged OpenCode TUI loads the SDK slot and renders session statistics", { skip: process.platform === "win32" }, async (t) => {
  const temporary = mkdtempSync(join(tmpdir(), "agentkit OpenCode TUI "));
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  const destination = join(temporary, "plugin");
  const stageEntry = join(root, ".typescript-build", "src", "distribution", "stage-plugin.mjs");
  const staged = spawnSync(process.execPath, [stageEntry, destination], { cwd: root, encoding: "utf8" });
  assert.equal(staged.status, 0, staged.stdout + staged.stderr);

  symlinkSync(join(root, "node_modules"), join(destination, "node_modules"), "dir");
  const entry = join(destination, "hooks", "opencode", "tui.mjs");
  await build({
    absWorkingDir: destination,
    entryPoints: [join(destination, "hooks", "opencode", "tui.tsx")],
    outfile: entry,
    bundle: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    jsxImportSource: "@opentui/solid",
  });
  const { default: plugin } = await import(pathToFileURL(entry).href) as {
    default: { setup(context: unknown): { append: string; render(props: { sessionID: string }): unknown } };
  };
  const registrations: { append: string; render(props: { sessionID: string }): unknown }[] = [];
  const reads: string[] = [];
  const context = {
    ui: { slot: (value: (typeof registrations)[number]) => (registrations.push(value), value) },
    data: { session: {
      get: (sessionID: string) => (reads.push(`session:${sessionID}`), { cost: 1.25 }),
      message: { list: (sessionID: string) => (reads.push(`messages:${sessionID}`), [{ type: "user", time: { created: 1 } }]) },
    } },
    theme: { text: { base: "white" } },
  };
  const slot = plugin.setup(context);
  assert.equal(slot.append, "session.composer.top");
  const rendered = await testRender(() => slot.render({ sessionID: "fixture-session" }) as JSX.Element,
    { width: 80, height: 20 });
  await rendered.renderOnce();
  assert.deepEqual(reads, ["session:fixture-session", "messages:fixture-session"]);
  const frame = rendered.captureCharFrame();
  assert.match(frame, /Cost/);
  assert.match(frame, /\$1\.25/);
  assert.match(frame, /Turns/);
  await rendered.dispose();
});

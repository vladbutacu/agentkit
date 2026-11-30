import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { syncCursorHooks } from "../../src/installer/hosts/cursor/hooks.mts";
import { commandLine } from "../../src/installer/installer-commands.mts";
import { InstallerFiles, readJson } from "../../src/installer/files.mts";
import { installPaths } from "../../src/installer/paths.mts";

test("Cursor link installs refresh their hooks once and preserve other hooks on uninstall", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit-cursor-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repository = join(home, "Agentkit Repo");
  const paths = installPaths(repository);
  paths.tools.cursor = join(home, ".cursor");
  mkdirSync(paths.tools.cursor);
  const settings = join(paths.tools.cursor, "hooks.json");
  const script = join(repository, "hooks", "engineering", "engineering-mode.mjs");
  const original = { version: 1, hooks: { sessionStart: [{ command: commandLine(["custom-wrapper", script, "cursor"]) }] } };
  writeFileSync(settings, JSON.stringify(original));

  const writer = new InstallerFiles(home, repository, join(home, "state"), join(home, "data"));
  syncCursorHooks(writer, paths, true);
  const once = readFileSync(settings, "utf8");
  const installed = readJson(settings).hooks as Record<string, { command: string }[]>;
  assert.deepEqual(installed.sessionStart?.slice(0, 1), original.hooks.sessionStart);
  for (const [event, offset] of [["sessionStart", 1], ["beforeSubmitPrompt", 0]] as const) {
    const commands = installed[event];
    assert.equal(commands?.length, offset + 2);
    const command = commands?.[offset]?.command ?? "";
    assert.ok(command.includes(process.execPath));
    assert.ok(command.includes(script));
  }

  syncCursorHooks(writer, paths, true);
  assert.equal(readFileSync(settings, "utf8"), once);

  const newerRepository = join(home, "Moved Agentkit Repo");
  const moved = { ...paths, repo: newerRepository };
  syncCursorHooks(writer, moved, true);
  const refreshed = readJson(settings).hooks as Record<string, { command: string }[]>;
  assert.equal(refreshed.sessionStart?.length, 3);
  assert.ok(refreshed.sessionStart?.[1]?.command.includes(newerRepository));
  assert.equal(refreshed.beforeSubmitPrompt?.length, 2);
  syncCursorHooks(writer, moved, false);
  assert.deepEqual(readJson(settings), original);

  const empty = { version: 1, hooks: {} };
  writeFileSync(settings, JSON.stringify(empty));
  syncCursorHooks(writer, paths, true);
  syncCursorHooks(writer, paths, false);
  assert.deepEqual(readJson(settings), empty);
});

test("Cursor hook sync rejects a symlinked hooks file before reading or replacing its target", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit-cursor-root-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const paths = installPaths(join(home, "repo"));
  paths.tools.cursor = join(home, ".cursor");
  mkdirSync(paths.tools.cursor, { recursive: true });
  const target = join(home, "foreign-hooks.json");
  const original = "{";
  writeFileSync(target, original);
  symlinkSync(target, join(paths.tools.cursor, "hooks.json"));
  const writer = new InstallerFiles(home, paths.repo, join(home, "state"), join(home, "data"));

  assert.throws(() => syncCursorHooks(writer, paths, true), /symlinked native configuration/);
  assert.equal(readFileSync(target, "utf8"), original);
});

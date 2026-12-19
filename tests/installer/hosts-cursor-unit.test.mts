import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { InstallerFiles } from "../../src/installer/files.mts";
import {
  cursorPluginPresent, installCursor, ownsCursorPlugin, reconcileCursorPlugin, removeCursorPlugin, uninstallCursor,
} from "../../src/installer/hosts/cursor/installation.mts";
import { captureLog, put, world } from "./host-unit-fixture.mts";

const origin = "https://agentkit.invalid/test/agentkit.git";
const windows = process.platform === "win32";

function cursorWorld(t: Parameters<typeof world>[0]) {
  const w = world(t);
  const log = captureLog(t);
  put(join(w.repo, ".cursor-plugin", "plugin.json"), "{}");
  const plugin = join(w.tools.cursor, "plugins", "local", "agentkit");
  return { w, log, plugin };
}

test("a Cursor plugin is present only when its manifest is", (t) => {
  const { w, plugin } = cursorWorld(t);
  assert.equal(cursorPluginPresent(w.paths), false);
  put(join(plugin, ".cursor-plugin", "plugin.json"), "{}");
  assert.equal(cursorPluginPresent(w.paths), true);
});

test("Cursor plugin ownership follows a link to the installation", { skip: windows }, (t) => {
  const { w, plugin } = cursorWorld(t);
  assert.equal(ownsCursorPlugin(w.paths, undefined), false);
  assert.equal(ownsCursorPlugin(w.paths, w.repo), false);
  mkdirSync(join(plugin, ".."), { recursive: true });
  symlinkSync(w.repo, plugin);
  assert.equal(ownsCursorPlugin(w.paths, w.repo), true);
  assert.equal(ownsCursorPlugin(w.paths, origin), false);
});

test("a repository that is the install itself is copied into Cursor and refreshed in place", (t) => {
  const { w, log, plugin } = cursorWorld(t);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, undefined, false, false), false);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, w.repo, false, false), true, log.join("\n"));
  assert.equal(readFileSync(join(plugin, ".cursor-plugin", "plugin.json"), "utf8"), "{}");
  assert.ok(log.includes("Cursor: reload Cursor to load the agentkit plugin"));
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, w.repo, true, true), true);
});

test("removing the Cursor plugin moves our copy aside and refuses one that is not ours", (t) => {
  const { w, log, plugin } = cursorWorld(t);
  assert.equal(removeCursorPlugin(w.writer, w.paths, w.repo), true);
  mkdirSync(join(plugin, ".."), { recursive: true });
  put(join(plugin, "mine.txt"), "mine");
  assert.equal(removeCursorPlugin(w.writer, w.paths, w.repo), false);
  assert.ok(log.some((line) => line.includes("is not managed")));
  assert.equal(readFileSync(join(plugin, "mine.txt"), "utf8"), "mine");
});

test("removing an owned Cursor copy backs it up and a dry run leaves it", (t) => {
  const { w, plugin } = cursorWorld(t);
  mkdirSync(join(plugin, ".."), { recursive: true });
  assert.ok(reconcileCursorPlugin(w.writer, w.paths, w.repo, false, false));
  const dry = new InstallerFiles(w.home, w.repo, w.state, w.data, true);
  assert.equal(removeCursorPlugin(dry, w.paths, w.repo), true);
  assert.equal(existsSync(plugin), true);
  assert.equal(removeCursorPlugin(w.writer, w.paths, w.repo), true);
  assert.equal(existsSync(plugin), false);
  assert.equal(existsSync(join(w.writer.backup, "cursor-plugin", ".cursor-plugin")), true);
});

test("installing Cursor links skills and hooks, or uses the plugin's own skills, and uninstall removes the hooks", (t) => {
  const { w } = cursorWorld(t);
  put(join(w.repo, "hooks", "cursor", "extension", "package.json"), "{}");
  const own = join(w.repo, "skills", "own");
  const feature = join(w.repo, "features", "vault");
  const plugin = join(w.repo, "plugins", "extra");
  for (const folder of [own, feature, plugin]) put(join(folder, "SKILL.md"), "x");
  const options = (delivery: "links" | "plugin") => ({
    delivery, ownSkills: { own }, featureSkills: { vault: feature }, pluginSkills: { extra: plugin },
  });
  const skills = join(w.tools.cursor, "skills");
  installCursor(w.writer, w.paths, options("links"));
  assert.deepEqual(readdirSync(skills).sort(), ["extra", "own"]);
  assert.equal(existsSync(join(w.tools.cursor, "hooks.json")), true);
  installCursor(w.writer, w.paths, options("plugin"));
  assert.deepEqual(readdirSync(skills).sort(), ["extra", "vault"]);
  assert.deepEqual(JSON.parse(readFileSync(join(w.tools.cursor, "hooks.json"), "utf8")).hooks, {});
  installCursor(w.writer, w.paths, options("links"));
  uninstallCursor(w.writer, w.paths);
  assert.deepEqual(JSON.parse(readFileSync(join(w.tools.cursor, "hooks.json"), "utf8")).hooks, {});
  assert.equal(lstatSync(skills).isDirectory(), true);
  assert.equal(existsSync(join(w.tools.cursor, "extensions", "vladbutacu.agentkit-dashboard-1.0.0")), false);
});

test("a failed Cursor copy falls back on first install and surfaces refresh failures", t => {
  const { w, log } = cursorWorld(t);
  const copy = t.mock.method(w.writer, "syncManagedTarget", () => { throw new Error("copy failed"); });
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, w.repo, false, false), false);
  assert.ok(log.some(line => line.includes("copy failed")));
  assert.throws(() => reconcileCursorPlugin(w.writer, w.paths, w.repo, true, true), /copy failed/);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, w.repo, false, true), false);
  copy.mock.restore();
  assert.ok(reconcileCursorPlugin(w.writer, w.paths, w.repo, false, false));
  t.mock.method(w.writer, "syncManagedTarget", () => { throw new Error("refresh failed"); });
  assert.throws(() => reconcileCursorPlugin(w.writer, w.paths, w.repo, false, true), /refresh failed/);
});

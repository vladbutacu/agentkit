import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { InstallerFiles } from "../../src/installer/files.mts";
import {
  cursorPluginPresent, installCursor, ownsCursorPlugin, reconcileCursorPlugin, removeCursorPlugin, uninstallCursor,
} from "../../src/installer/hosts/cursor/installation.mts";
import { captureLog, fakePath, git, gitCheckout, isolateGit, put, world } from "./host-unit-fixture.mts";

const origin = "https://agentkit.invalid/test/agentkit.git";
const windows = process.platform === "win32";

function cursorWorld(t: Parameters<typeof world>[0], tag?: string) {
  const w = world(t);
  const log = captureLog(t);
  isolateGit(t, w.root);
  put(join(w.repo, ".cursor-plugin", "plugin.json"), "{}");
  gitCheckout(w.repo, origin, tag);
  const plugin = join(w.tools.cursor, "plugins", "local", "agentkit");
  return { w, log, plugin };
}

test("a Cursor plugin is present only when its manifest is", (t) => {
  const { w, plugin } = cursorWorld(t);
  assert.equal(cursorPluginPresent(w.paths), false);
  put(join(plugin, ".cursor-plugin", "plugin.json"), "{}");
  assert.equal(cursorPluginPresent(w.paths), true);
});

test("Cursor plugin ownership follows the repository, a link to it or a clone of its origin", { skip: windows }, (t) => {
  const { w, plugin } = cursorWorld(t, "v1.0.0");
  assert.equal(ownsCursorPlugin(w.paths, undefined), false);
  assert.equal(ownsCursorPlugin(w.paths, w.repo), false);
  mkdirSync(join(plugin, ".."), { recursive: true });
  symlinkSync(w.repo, plugin);
  assert.equal(ownsCursorPlugin(w.paths, w.repo), true);
  assert.equal(ownsCursorPlugin(w.paths, origin), false);
});

test("Cursor plugin ownership accepts a clone whose origin matches and rejects any other", (t) => {
  const { w, plugin } = cursorWorld(t, "v1.0.0");
  mkdirSync(join(plugin, ".."), { recursive: true });
  git(w.root, "clone", "--quiet", w.repo, plugin);
  git(plugin, "remote", "set-url", "origin", origin);
  assert.equal(ownsCursorPlugin(w.paths, origin), true);
  assert.equal(ownsCursorPlugin(w.paths, "https://agentkit.invalid/other.git"), false);
});

test("a repository that is the install itself is copied into Cursor and refreshed in place", (t) => {
  const { w, log, plugin } = cursorWorld(t);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, undefined, false, false), false);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, w.repo, false, false), true, log.join("\n"));
  assert.equal(readFileSync(join(plugin, ".cursor-plugin", "plugin.json"), "utf8"), "{}");
  assert.ok(log.includes("Cursor: reload Cursor to load the agentkit plugin"));
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, w.repo, true, true), true);
});

test("a remote repository is cloned at the exact release tag the install sits on", (t) => {
  const { w, plugin } = cursorWorld(t, "v1.0.0");
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, origin, false, false), true);
  assert.equal(existsSync(join(plugin, ".cursor-plugin", "plugin.json")), true);
  assert.equal(git(plugin, "rev-parse", "HEAD"), git(w.repo, "rev-parse", "v1.0.0^{commit}"));
  assert.equal(JSON.parse(readFileSync(join(w.state, "checkouts.json"), "utf8"))["$cursor:agentkit"].ref, "v1.0.0");
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, origin, true, true), true);
});

test("an unreleased tree pins the newest published tag", (t) => {
  const { w, log, plugin } = cursorWorld(t, "v1.0.0");
  put(join(w.repo, "later.txt"), "x");
  git(w.repo, "add", ".");
  git(w.repo, "commit", "--quiet", "-m", "later");
  git(w.repo, "fetch", "--quiet", "origin");
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, origin, false, false), true);
  assert.ok(log.some((line) => line.startsWith("PENDING: this tree is unreleased")));
  assert.equal(git(plugin, "rev-parse", "HEAD"), git(w.repo, "rev-parse", "v1.0.0^{commit}"));
});

test("a dry run reports the clone without fetching", (t) => {
  const { w, log, plugin } = cursorWorld(t, "v1.0.0");
  const dry = new InstallerFiles(w.home, w.repo, w.state, w.data, true);
  assert.equal(reconcileCursorPlugin(dry, w.paths, origin, false, false), true);
  assert.equal(existsSync(plugin), false);
  assert.ok(log.some((line) => line.startsWith("Fetch agentkit from")));
});

test("with no release tag a first install falls back to skills and a repair stops with the reason", (t) => {
  const { w, log, plugin } = cursorWorld(t);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, origin, false, false), false);
  assert.ok(log.some((line) => line.includes("Cursor plugin could not be installed (No release tag is available for the Cursor plugin); using skills fallback")));
  assert.throws(() => reconcileCursorPlugin(w.writer, w.paths, origin, true, false), /No release tag is available/);
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, origin, false, true), false);
  put(join(plugin, ".agentkit-source"), `${w.root}\n`);
  assert.throws(() => reconcileCursorPlugin(w.writer, w.paths, origin, false, true), /No release tag is available/);
});

test("a git failure while fetching tags is reported with git's diagnostic", { skip: windows }, (t) => {
  const { w, log } = cursorWorld(t);
  const gitPath = (process.env.PATH ?? "").split(":").map((folder) => join(folder, "git")).find((candidate) => existsSync(candidate));
  assert.ok(gitPath);
  fakePath(t, w.root, { git: `case " $* " in *" fetch -q --tags origin "*) echo "simulated fetch failure" >&2; exit 2;; esac\nexec '${gitPath}' "$@"` });
  assert.equal(reconcileCursorPlugin(w.writer, w.paths, origin, false, false), false);
  assert.ok(log.some((line) => line.includes("simulated fetch failure")));
});

test("removing the Cursor plugin moves our clone aside and refuses one that is not ours", (t) => {
  const { w, log, plugin } = cursorWorld(t, "v1.0.0");
  assert.equal(removeCursorPlugin(w.writer, w.paths, origin), true);
  mkdirSync(join(plugin, ".."), { recursive: true });
  put(join(plugin, "mine.txt"), "mine");
  assert.equal(removeCursorPlugin(w.writer, w.paths, origin), false);
  assert.ok(log.some((line) => line.includes("is not this repository's clone")));
  assert.equal(readFileSync(join(plugin, "mine.txt"), "utf8"), "mine");
});

test("removing an owned Cursor clone backs it up and a dry run leaves it", (t) => {
  const { w, plugin } = cursorWorld(t, "v1.0.0");
  mkdirSync(join(plugin, ".."), { recursive: true });
  git(w.root, "clone", "--quiet", w.repo, plugin);
  git(plugin, "remote", "set-url", "origin", origin);
  const dry = new InstallerFiles(w.home, w.repo, w.state, w.data, true);
  assert.equal(removeCursorPlugin(dry, w.paths, origin), true);
  assert.equal(existsSync(plugin), true);
  assert.equal(removeCursorPlugin(w.writer, w.paths, origin), true);
  assert.equal(existsSync(plugin), false);
  assert.equal(existsSync(join(w.writer.backup, "cursor-plugin", ".git")), true);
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

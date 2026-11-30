import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { syncBuiltinESMExports } from "node:module";
import type { PathLike, RmOptions } from "node:fs";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { InstallerFiles, readTargetSource } from "../../src/installer/files.mts";

const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");

test("native writes keep a recoverable backup and don't replace user-owned skills", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit installer files "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = join(home, "repo");
  const state = join(home, "state");
  const target = join(home, "settings.json");
  const links = join(home, "skills");
  const source = join(repo, "example");
  mkdirSync(source, { recursive: true });
  mkdirSync(join(links, "foreign"), { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "# Example\n");
  writeFileSync(target, '{"before":true}\n');

  new InstallerFiles(home, repo, state, join(home, "data"), true).writeJson(target, { after: true });
  assert.equal(readFileSync(target, "utf8"), '{"before":true}\n');

  const writer = new InstallerFiles(home, repo, state, join(home, "data"));
  writer.writeJson(target, { after: true });
  assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), { after: true });
  assert.equal(readFileSync(join(writer.backup, "settings.json"), "utf8"), '{"before":true}\n');
  writer.writeJson(target, { after: true });
  assert.deepEqual(readdirSync(writer.backup), ["settings.json"]);

  writer.syncManagedTargets(links, { example: source });
  assert.equal(readFileSync(join(links, "example", "SKILL.md"), "utf8"), "# Example\n");
  assert.equal(readTargetSource(join(links, "example")), realpathSync(source));
  assert.throws(() => writer.syncManagedTargets(links, { foreign: source }), /Refusing to replace existing content/);
  writer.syncManagedTargets(links, {});
  assert.deepEqual(readdirSync(links), ["foreign"]);
});

test("external native writes keep root-scoped backups and reject symlink escapes", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit external files "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const rootA = join(home, "external-a");
  const rootB = join(home, "external-b");
  mkdirSync(rootA);
  mkdirSync(rootB);
  const targetA = join(rootA, "opencode", "settings.json");
  const targetB = join(rootB, "opencode", "settings.json");
  mkdirSync(join(rootA, "opencode"));
  mkdirSync(join(rootB, "opencode"));
  writeFileSync(targetA, "original A\n");
  writeFileSync(targetB, "original B\n");
  const writer = new InstallerFiles(home, home, join(home, "state"), join(home, "data"));
  writer.writeText(targetA, "updated A\n", rootA);
  writer.writeText(targetB, "updated B\n", rootB);

  const link = join(rootA, "linked.txt");
  const outside = join(home, "outside");
  writeFileSync(outside, "outside\n");
  symlinkSync(outside, link);
  assert.throws(() => writer.writeText(link, "replace\n", rootA), /symlink/);
  const escapingParent = join(rootA, "escape");
  symlinkSync(home, escapingParent, "dir");
  assert.throws(() => writer.writeText(join(escapingParent, "missing", "settings.json"), "escape\n", rootA), /outside|escape/);

  const backups = readdirSync(writer.backup, { recursive: true, encoding: "utf8" })
    .filter((path) => lstatSync(join(writer.backup, path)).isFile())
    .map((path) => readFileSync(join(writer.backup, path), "utf8"));
  assert.ok(backups.includes("original A\n"));
  assert.ok(backups.includes("original B\n"));
});

test("managed skill reconciliation follows desired names and checks collisions before pruning", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit managed skills "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = join(home, "repo");
  const links = join(home, "skills");
  const source = join(repo, "source");
  const writer = new InstallerFiles(home, repo, join(home, "state"), join(home, "data"));
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "# Managed\n");
  mkdirSync(join(links, "personal"), { recursive: true });
  writeFileSync(join(links, "personal", "notes.txt"), "Keep\n");

  writer.syncManagedTargets(links, { old_name: source });
  writer.syncManagedTargets(links, { new_name: source });
  assert.deepEqual(readdirSync(links).sort(), ["new_name", "personal"]);
  assert.equal(readTargetSource(join(links, "new_name")), realpathSync(source));

  mkdirSync(join(links, "claimed_name"));
  writeFileSync(join(links, "claimed_name", "notes.txt"), "Keep this too\n");
  assert.throws(() => writer.syncManagedTargets(links, { claimed_name: source }), /Refusing to replace existing content/);
  assert.deepEqual(readdirSync(links).sort(), ["claimed_name", "new_name", "personal"]);
  assert.equal(readFileSync(join(links, "new_name", "SKILL.md"), "utf8"), "# Managed\n");
  assert.equal(readFileSync(join(links, "claimed_name", "notes.txt"), "utf8"), "Keep this too\n");
});

test("installer staging reports publish and cleanup failures together", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit staging failure "));
  t.after(() => {
    mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(home, { recursive: true, force: true });
  });
  const target = join(home, "settings.json");
  const publishFailure = new Error("publish denied");
  const cleanupFailure = new Error("cleanup denied");
  const originalRename = fs.renameSync;
  const originalRemove = fs.rmSync;
  mock.method(fs, "renameSync", () => { throw publishFailure; });
  mock.method(fs, "rmSync", (path: PathLike, options?: RmOptions) => {
    if (String(path).includes(".agentkit-")) throw cleanupFailure;
    return originalRemove(path, options);
  });
  syncBuiltinESMExports();

  assert.throws(() => new InstallerFiles(home, home, join(home, "state"), join(home, "data")).writeText(target, "new\n"), (error: unknown) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [publishFailure, cleanupFailure]);
    assert.match(error.message, /Could not publish .*settings\.json or clean its staging directory/);
    return true;
  });
});

test("managed link fallback is limited to unavailable-link errors and retains both failures", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit link fallback "));
  t.after(() => {
    mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(home, { recursive: true, force: true });
  });
  const source = join(home, "source");
  const target = join(home, "skills", "example");
  const writer = new InstallerFiles(home, home, join(home, "state"), join(home, "data"));
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "new source\n");
  writer.syncManagedTarget(target, source, "copy");
  writeFileSync(join(target, "SKILL.md"), "existing managed copy\n");

  let copies = 0;
  const linkFailure = Object.assign(new Error("unexpected filesystem failure"), { code: "EIO" });
  mock.method(fs, "symlinkSync", () => { throw linkFailure; });
  mock.method(fs, "cpSync", () => { copies++; });
  syncBuiltinESMExports();
  assert.throws(() => writer.syncManagedTarget(target, source), (error: unknown) => error === linkFailure);
  assert.equal(copies, 0);
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "existing managed copy\n");
  mock.restoreAll();
  syncBuiltinESMExports();

  const permissionFailure = Object.assign(new Error("link permission denied"), { code: "EPERM" });
  mock.method(fs, "symlinkSync", () => { throw permissionFailure; });
  syncBuiltinESMExports();
  writer.syncManagedTarget(target, source);
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "new source\n");
  assert.equal(readTargetSource(target), realpathSync(source));
  mock.restoreAll();
  syncBuiltinESMExports();

  const copyFailure = new Error("copy failed");
  mock.method(fs, "symlinkSync", () => { throw permissionFailure; });
  mock.method(fs, "cpSync", () => { throw copyFailure; });
  syncBuiltinESMExports();
  assert.throws(() => writer.syncManagedTarget(target, source), (error: unknown) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [permissionFailure, copyFailure]);
    return true;
  });
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "new source\n");
});

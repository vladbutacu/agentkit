import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pluginFiles } from "../../src/distribution/plugin-files.mts";
import { generatedRuntimeFiles } from "../../src/distribution/runtime-inventory.mts";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { buildPlugin } from "../../src/distribution/build-plugin.mts";

test("rebuild replaces stale files only after successful staging and protects unrelated directories", async t => {
  const root = mkdtempSync(join(tmpdir(), "agentkit build "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, "dist");
  const marker = join(dist, ".agentkit-package");
  const stage = async (target: string) => {
    mkdirSync(target);
    writeFileSync(join(target, ".agentkit-package"), "agentkit\n");
  };
  const missing = async () => {};
  await assert.rejects(buildPlugin(root, missing), /ENOENT/);
  await buildPlugin(root, stage);
  await assert.rejects(buildPlugin(root, missing), /ENOENT/);
  assert.equal(readFileSync(marker, "utf8"), "agentkit\n");
  const stale = join(dist, "obsolete.mjs");
  writeFileSync(stale, "old");
  await assert.rejects(buildPlugin(root, async target => {
    await stage(target);
    throw new Error("broken build");
  }), /broken build/);
  assert.equal(readFileSync(stale, "utf8"), "old");
  assert.deepEqual(readdirSync(root), ["dist"]);
  await buildPlugin(root, stage);
  assert.ok(!existsSync(stale));
  writeFileSync(marker, "foreign");
  await assert.rejects(buildPlugin(root, stage), /Refusing/);
  assert.equal(readFileSync(marker, "utf8"), "foreign");
  rmSync(marker);
  await assert.rejects(buildPlugin(root, stage), /Refusing/);
});

test("the builder assembles a runnable plugin from a checkout without generated files", t => {
  const root = mkdtempSync(join(tmpdir(), "agentkit source only "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of pluginFiles) {
    if (generatedRuntimeFiles.includes(file)) continue;
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
  }
  copyFileSync("package.json", join(root, "package.json"));
  const build = spawnSync(process.execPath, [resolve("src/distribution/build-plugin.mts")], { cwd: root, encoding: "utf8" });
  assert.equal(build.status, 0, build.stderr);
  for (const file of pluginFiles) {
    assert.deepEqual(readFileSync(join(root, "dist", file)), readFileSync(join("dist", file)), file);
  }
});

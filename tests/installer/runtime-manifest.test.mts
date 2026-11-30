import assert from "node:assert/strict";
import { test } from "node:test";
import { installerDependencyManifest, parseInstallerDependencies } from "../../src/installer/updates/runtime-manifest.mts";

test("installer dependency manifests accept shipped package-local modules", () => {
  assert.equal(installerDependencyManifest, "hooks/runtime/install-dependencies.json");
  assert.deepEqual(parseInstallerDependencies('["hooks/runtime/process.mjs","hooks/engineering/mode-policy.mjs"]'), [
    "hooks/runtime/process.mjs", "hooks/engineering/mode-policy.mjs",
  ]);
});

test("installer dependency manifests reject traversal, unsupported extensions, and duplicates", () => {
  for (const text of [
    '["../outside.mjs"]',
    '["hooks/runtime/../outside.mjs"]',
    '["hooks/runtime/helper.ts"]',
    '["hooks/runtime/process.mjs","hooks/runtime/process.mjs"]',
  ]) assert.throws(() => parseInstallerDependencies(text), /Invalid installer runtime dependency manifest/);
});

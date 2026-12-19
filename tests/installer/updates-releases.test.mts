import assert from "node:assert/strict";
import { test } from "node:test";
import { installerDependencyManifest, parseInstallerDependencies } from "../../src/installer/updates/runtime-manifest.mts";

import { compareVersions, shellQuote, version } from "../../src/installer/updates/releases.mts";

test("version parsing accepts only plain numeric triples and compares by part", () => {
  assert.deepEqual(version("1.20.3"), [1, 20, 3]);
  for (const bad of ["1.2", "01.2.3", "1.2.3-rc1", "v1.2.3", "99999999999999999999.0.0", ""]) assert.equal(version(bad), undefined);
  assert.ok(compareVersions([1, 0, 0], [0, 9, 9]) > 0);
  assert.ok(compareVersions([1, 1, 0], [1, 2, 0]) < 0);
  assert.ok(compareVersions([1, 1, 1], [1, 1, 0]) > 0);
  assert.equal(compareVersions([1, 1, 1], [1, 1, 1]), 0);
});

test("shell quoting survives embedded single quotes", () => {
  assert.equal(shellQuote("a b"), "'a b'");
  assert.equal(shellQuote("it's"), "'it'\\''s'");
});

test("the installer dependency manifest lists safe unique runtime modules", () => {
  assert.equal(installerDependencyManifest, "hooks/runtime/install-dependencies.json");
  assert.deepEqual(parseInstallerDependencies('["a.mjs","sub/b.js","x.y/c.cjs"]'), ["a.mjs", "sub/b.js", "x.y/c.cjs"]);
  for (const bad of ["not json", "{}", '[1]', '["../a.mjs"]', '["a/../b.mjs"]', '["a.txt"]', '["a.mjs","a.mjs"]', '["/abs.mjs"]']) {
    assert.throws(() => parseInstallerDependencies(bad), /Invalid installer runtime dependency manifest/, bad);
  }
});

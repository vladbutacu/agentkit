import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const { runtimeArtifacts } = await import(new URL("../../.typescript-build/src/distribution/runtime-inventory.mjs", import.meta.url).href) as
  typeof import("../../src/distribution/runtime-inventory.mjs");

test("CodeQL skips exactly the generated bundles, which inline third-party packages", () => {
  const config = readFileSync(new URL("../../.github/codeql/codeql-config.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const ignored = [...config.matchAll(/^ {2}- (\S+)$/gm)].map(([, path]) => path);
  const bundles = runtimeArtifacts.filter(([, , bundle]) => bundle).map(([, runtime]) => runtime).sort();
  assert.deepEqual(ignored, bundles);
});

test("the CodeQL workflow loads that configuration", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/codeql.yml", import.meta.url), "utf8");
  assert.match(workflow, /config-file: \.github\/codeql\/codeql-config\.yml/);
});

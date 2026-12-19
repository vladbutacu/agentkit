import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("CodeQL leaves authored plugin directories in scope", () => {
  const config = readFileSync(new URL("../../.github/codeql/codeql-config.yml", import.meta.url), "utf8");
  assert.deepEqual([...config.matchAll(/^ {2}- (\S+)$/gm)].map(([, path]) => path), [".typescript-build", "dist"]);
});

test("the CodeQL workflow loads that configuration", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/codeql.yml", import.meta.url), "utf8");
  assert.match(workflow, /config-file: \.github\/codeql\/codeql-config\.yml/);
});

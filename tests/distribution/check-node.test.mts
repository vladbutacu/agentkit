import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../src/distribution/check-node.mts", import.meta.url));

function run(version?: string) {
  const args = version === undefined ? [entry] : [
    "--import", `data:text/javascript,${encodeURIComponent(`Object.defineProperty(process.versions, "node", { value: "${version}" })`)}`, entry,
  ];
  return spawnSync(process.execPath, args, { encoding: "utf8" });
}

test("the authored version check reports the running Node release", () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { node: process.versions.node });
});

test("the authored version check accepts 26.13.1 and later 26 releases only", () => {
  for (const version of ["26.13.1", "26.13.2", "26.14.0", "26.99.0"]) {
    const result = run(version);
    assert.deepEqual([result.status, JSON.parse(result.stdout)], [0, { node: version }], version);
  }
  for (const version of ["22.23.1", "25.99.9", "26.13.0", "26.0.0", "26.13.0-pre", "27.0.0", "not a version"]) {
    const result = run(version);
    assert.deepEqual([result.status, result.stdout], [1, ""], version);
    assert.equal(result.stderr.trim(), "Agentkit requires Node.js 26.13.1 or a newer Node.js 26 release.", version);
  }
});

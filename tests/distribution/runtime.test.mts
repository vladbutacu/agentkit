import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../dist/hooks/runtime/check-node.mjs", import.meta.url));

test("the shipped runtime check runs from an isolated install path without a loader or npm", (t) => {
  const install = mkdtempSync(join(tmpdir(), "agentkit with spaces "));
  t.after(() => rmSync(install, { recursive: true, force: true }));
  const shippedEntry = join(install, "check-node.mjs");
  copyFileSync(entry, shippedEntry);
  const result = spawnSync(process.execPath, [shippedEntry], { cwd: install, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { node: process.versions.node });
});

for (const version of ["22.23.1", "26.13.0", "26.13.0-pre", "27.0.0"]) {
  test(`the shipped runtime check rejects Node ${version}`, () => {
    const setVersion = `Object.defineProperty(process.versions, "node", { value: "${version}" })`;
    const preload = `data:text/javascript,${encodeURIComponent(setVersion)}`;
    const result = spawnSync(process.execPath, ["--import", preload, entry], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Agentkit requires Node\.js 26\.13\.1 or a newer Node\.js 26 release/);
  });
}

test("the release build refuses a stale generated runtime", (t) => {
  const checkout = mkdtempSync(join(tmpdir(), "agentkit runtime build "));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  const output = join(checkout, ".typescript-build", "src", "distribution");
  const runtime = join(checkout, "dist", "hooks", "runtime");
  mkdirSync(output, { recursive: true });
  mkdirSync(runtime, { recursive: true });
  const builder = join(output, "runtime-artifacts.mjs");
  copyFileSync(new URL("../../.typescript-build/src/distribution/runtime-artifacts.mjs", import.meta.url), builder);
  copyFileSync(new URL("../../.typescript-build/src/distribution/runtime-inventory.mjs", import.meta.url), join(output, "runtime-inventory.mjs"));
  const updates = join(checkout, ".typescript-build", "src", "installer", "updates");
  mkdirSync(updates, { recursive: true });
  copyFileSync(new URL("../../.typescript-build/src/installer/updates/runtime-manifest.mjs", import.meta.url), join(updates, "runtime-manifest.mjs"));
  writeFileSync(join(output, "check-node.mjs"), "new runtime");
  writeFileSync(join(runtime, "check-node.mjs"), "old runtime");

  const result = spawnSync(process.execPath, [builder], { encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /hooks\/runtime\/check-node\.mjs.*build:runtime/);
  assert.equal(readFileSync(join(runtime, "check-node.mjs"), "utf8"), "old runtime");
});

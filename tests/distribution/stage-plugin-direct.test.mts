import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateRelativeRuntimeImports } from "../../src/distribution/runtime-dependencies.mts";

const stager = fileURLToPath(new URL("../../src/distribution/stage-plugin.mts", import.meta.url));
const usage = "Usage: npm run package -- <absent-destination>";

test("staging needs exactly one destination", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "agentkit stage usage "));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const args of [[], [join(folder, "a"), join(folder, "b")], [""]]) {
    const result = spawnSync(process.execPath, [stager, ...args], { cwd: folder, encoding: "utf8" });
    assert.deepEqual([result.status, result.stderr.trim()], [1, usage], args.join(" "));
  }
});

test("an import that leaves the package is refused, and so is the package folder's parent", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit runtime escape "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pack = join(root, "pack");
  mkdirSync(pack);
  writeFileSync(join(root, "sibling.mjs"), "export {};\n");
  for (const specifier of ["../sibling.mjs", "../", "../pack/../sibling.mjs"]) {
    writeFileSync(join(pack, "entry.mjs"), `import "${specifier}";\n`);
    assert.throws(() => validateRelativeRuntimeImports(pack, ["entry.mjs"]), /Runtime import escapes package: entry\.mjs/, specifier);
  }
});

test("only source files are scanned, and both static and dynamic relative imports are followed", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit runtime scan "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "notes.md"), 'import "./nothing.mjs";\n');
  writeFileSync(join(root, "ok.mjs"), "export {};\n");
  writeFileSync(join(root, "entry.mjs"), 'import "node:fs";\nimport "./ok";\nexport { x } from "./ok.mjs";\nawait import("./ok.mjs");\nconst v = require("./ok");\n');
  assert.doesNotThrow(() => validateRelativeRuntimeImports(root, ["notes.md", "entry.mjs"]));
  writeFileSync(join(root, "entry.mjs"), 'await import("./gone.mjs");\n');
  assert.throws(() => validateRelativeRuntimeImports(root, ["entry.mjs"]), /Missing runtime dependency: entry\.mjs -> \.\/gone\.mjs \(gone\.mjs\)/);
  writeFileSync(join(root, "entry.mjs"), 'const v = require("./gone.js");\n');
  assert.throws(() => validateRelativeRuntimeImports(root, ["entry.mjs"]), /Missing runtime dependency/);
});

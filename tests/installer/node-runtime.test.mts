import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stableNode } from "../../src/installer/node-runtime.mts";

// A Homebrew-like tree: Cellar/node/<version>/bin/node, the opt/node link, and a bin/node link.
function homebrew(t: { after(fn: () => void): void }) {
  // macOS reaches the temp folder through a /var -> /private/var link; compare real paths.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit node runtime ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cellar = join(root, "Cellar", "node", "26.14.0_2");
  mkdirSync(join(cellar, "bin"), { recursive: true });
  const binary = join(cellar, "bin", "node");
  writeFileSync(binary, "");
  mkdirSync(join(root, "opt"));
  symlinkSync(cellar, join(root, "opt", "node"));
  mkdirSync(join(root, "bin"));
  symlinkSync(binary, join(root, "bin", "node"));
  const other = join(root, "fnm", "node-22", "bin", "node");
  mkdirSync(join(root, "fnm", "node-22", "bin"), { recursive: true });
  writeFileSync(other, "");
  return { root, binary, other };
}

test("services get a Node link that survives a Homebrew upgrade", { skip: process.platform === "win32" }, (t) => {
  const { root, binary, other } = homebrew(t);
  // The node on PATH is this binary: use it.
  assert.equal(stableNode(binary, join(root, "bin", "node")), join(root, "bin", "node"));
  // A version manager puts another Node first on PATH: use Homebrew's opt link, not the versioned Cellar path.
  assert.equal(stableNode(binary, other), join(root, "opt", "node", "bin", "node"));
  assert.equal(stableNode(binary, undefined), join(root, "opt", "node", "bin", "node"));
  // A Node outside Homebrew keeps its own path.
  assert.equal(stableNode(other, undefined), other);
});

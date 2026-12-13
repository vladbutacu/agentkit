import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

// Each ignore hides lines from the 100% gate. Raising this cap is a review decision:
// prefer a test, or deleting the code, over another ignore.
const CAP = 32;

/** Every coverage ignore comment in the counted source, with the reason beside or above it. */
function ignores(): { at: string; reason: string }[] {
  const files = execFileSync("git", ["ls-files", "src", "hooks", "features", "skills"], { cwd: root, encoding: "utf8" })
    .split("\n").filter((path) => /\.(mts|js|ts)$/.test(path) && !path.endsWith(".test.mts"));
  const found: { at: string; reason: string }[] = [];
  for (const path of files) {
    const lines = readFileSync(`${root}${path}`, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (!line.includes("node:coverage ignore")) return;
      const inline = /node:coverage ignore[^*]*\*\/\s*\/\/\s*(\S.*)$/.exec(line)?.[1];
      const above = /^\s*\/\/\s*(\S.*)$/.exec(lines[index - 1] ?? "")?.[1];
      found.push({ at: `${path}:${index + 1}`, reason: inline ?? above ?? "" });
    });
  }
  return found;
}

test("every coverage ignore comment gives its reason", () => {
  const missing = ignores().filter(({ reason }) => reason.length < 20).map(({ at }) => at);
  assert.deepEqual(missing, [], "add a one-line reason beside or above each ignore");
});

test("coverage ignore comments stay under the cap", () => {
  const found = ignores();
  assert.ok(found.length <= CAP, `${found.length} ignores exceed the cap of ${CAP}:\n${found.map(({ at, reason }) => `${at} ${reason}`).join("\n")}`);
});

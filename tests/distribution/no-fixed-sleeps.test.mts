import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// A test that orders events with a fixed sleep passes on a fast machine and flakes on a slow one.
// Poll for the state with a deadline instead. A sleep that is the thing under test goes here, with a reason.
const ALLOWED: readonly { file: string; text: string; reason: string }[] = [
  {
    file: "tests/telemetry/dashboard.test.mts",
    text: "setTimeout(resolve, 50)",
    reason: "Asserts the persistent dashboard outlives its 20 ms idle timer; the elapsed time is the behaviour. A late timer cannot make it fail.",
  },
  {
    file: "tests/engineering/ticket-execution-record.test.mts",
    text: "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)",
    reason: "A child holds the lock for 100 ms so contenders overlap; the test checks the log shows no interleaving, so a slow start cannot fail it.",
  },
  {
    file: "tests/telemetry/record.test.mts",
    text: "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700)",
    reason: "A worker holds the SQLite write lock past the 500 ms busy timeout on purpose; the hold time is the scenario.",
  },
];

const POLL_HEADER = /\b(?:while|for)\s*\(.*(?:Date\.now|deadline|exists)/i;
const SLEEP = [
  /\bawait\s+sleep\(/,
  /\bawait\s+delay\(/,
  /setTimeout\(\s*(?:resolve|done|res|ok|r)\s*,\s*[1-9]/,
  /Atomics\.wait\(\s*new Int32Array\(new SharedArrayBuffer/,
];

/** Lines that sleep for a fixed time and are not part of a loop that polls until a deadline. */
export function fixedSleeps(source: string): { line: number; text: string }[] {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const found: { line: number; text: string }[] = [];
  lines.forEach((text, index) => {
    const code = text.trim();
    if (code.startsWith("//") || code.startsWith("import ")) return;
    // `Promise.race` with a delay is a timeout, not a wait.
    if (code.includes("Promise.race")) return;
    if (!SLEEP.some((pattern) => pattern.test(code))) return;
    const polling = lines.slice(Math.max(0, index - 8), index + 1).some((line) => POLL_HEADER.test(line));
    if (!polling) found.push({ line: index + 1, text: code });
  });
  return found;
}

function testFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "evals" || entry.name === "node_modules" ? [] : testFiles(path);
    return /\.(?:mts|mjs|js)$/.test(entry.name) ? [path] : [];
  });
}

test("no test orders events with a fixed sleep", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const self = relative(root, fileURLToPath(import.meta.url)).replaceAll("\\", "/");
  const used = new Set<number>();
  const offenders: string[] = [];
  for (const path of testFiles(join(root, "tests"))) {
    const file = relative(root, path).replaceAll("\\", "/");
    if (file === self) continue;
    for (const { line, text } of fixedSleeps(readFileSync(path, "utf8"))) {
      const allowed = ALLOWED.findIndex((entry) => entry.file === file && text.includes(entry.text));
      if (allowed === -1) offenders.push(`${file}:${line}: ${text}`);
      else used.add(allowed);
    }
  }
  assert.deepEqual(offenders, [], "Poll for the state with a deadline instead of sleeping, or allow it here with a reason.");
  const stale = ALLOWED.filter((_, index) => !used.has(index)).map((entry) => `${entry.file}: ${entry.text}`);
  assert.deepEqual(stale, [], "Remove allowlist entries that no longer match a sleep.");
  for (const entry of ALLOWED) assert.ok(entry.reason.length > 20, `${entry.file} needs a reason`);
});

test("the scan flags fixed sleeps and accepts deadline polling", () => {
  assert.equal(fixedSleeps("await sleep(50);").length, 1);
  assert.equal(fixedSleeps("await delay(400);").length, 1);
  assert.equal(fixedSleeps("await new Promise((resolve) => setTimeout(resolve, 25));").length, 1);
  assert.equal(fixedSleeps("Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);").length, 1);
  assert.equal(fixedSleeps("await new Promise((resolve) => setTimeout(resolve, 0));").length, 0);
  assert.equal(fixedSleeps("// await sleep(50)").length, 0);
  assert.equal(fixedSleeps("const result = await Promise.race([exited, delay(5_000)]);").length, 0);
  assert.equal(fixedSleeps("const deadline = Date.now() + 5000;\nwhile (Date.now() < deadline) {\n  await delay(20);\n}").length, 0);
  assert.equal(fixedSleeps("while (!existsSync(ready)) await delay(20);").length, 0);
  assert.equal(fixedSleeps("for (let attempt = 0; attempt < 30; attempt++) {\n  await delay(50);\n}").length, 1);
});

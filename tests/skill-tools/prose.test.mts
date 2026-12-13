import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../skills/writing/scripts/prose/unslop_lint.mts", import.meta.url));
const rows = JSON.parse(readFileSync(new URL("./prose-fixtures.json", import.meta.url), "utf8")) as {
  rules: [string, "ERROR" | "WARN", string, string][];
  formulas: Record<string, [string, string]>;
  examples: [string, string][];
};
const { RULE_BY_ID } = await import(new URL("../../skills/writing/scripts/prose/unslop_data.mts", import.meta.url).href) as {
  RULE_BY_ID: ReadonlyMap<string, unknown>;
};
type Finding = { rule: string; severity: string; line: number; column: number; match: string };
const run = (input: string, args = ["--format", "json"]) => spawnSync(process.execPath, [entry, ...args],
  { input, encoding: "utf8" });
const { lint: evaluate } = await import(new URL("../../skills/writing/scripts/prose/unslop_lint.mts", import.meta.url).href) as {
  lint: (input: string) => Finding[];
};
const lint = (input: string) => {
  const findings = evaluate(input);
  const counts = { ERROR: findings.filter((finding) => finding.severity === "ERROR").length,
    WARN: findings.filter((finding) => finding.severity === "WARN").length };
  return { findings, counts };
};
const normalize = (text: string) => text.toLowerCase().trim().replace(/\s+/g, " ");

test("all linter rules trigger on the matching example and ignore its counterexample", () => {
  assert.deepEqual(new Set(rows.rules.map(([rule]) => rule)), new Set(RULE_BY_ID.keys()));
  for (const [rule, severity, positive, negative] of rows.rules) {
    const match = lint(positive).findings.find((finding) => finding.rule === rule);
    assert.ok(match, rule);
    assert.equal(match.severity, severity);
    for (const snippet of match.match.split(" / ")) assert.ok(normalize(positive).includes(normalize(snippet)), snippet);
    assert.ok(!lint(negative).findings.some((finding) => finding.rule === rule), rule);
  }
});

test("flags example wording and common formulas", () => {
  for (const [text, rule] of rows.examples) {
    assert.ok(lint(text).findings.some((finding) => finding.rule === rule), text);
  }
  for (const [formula, [text, rule]] of Object.entries(rows.formulas)) {
    assert.ok(lint(text).findings.some((finding) => finding.rule === rule && finding.severity === "WARN"), formula);
  }
});

test("keeps code and allow markers out of findings while preserving Unicode source coordinates", () => {
  const text = [
    "This is the kind of leverage we need. <!-- unslop: allow banned-word -->",
    "Run `leverage` to test the cache.",
    "```js",
    "We will leverage the queue.",
    "```",
    "🚀 İn conclusion, this matters.",
    "We will leverage the queue.",
  ].join("\n");
  const result = lint(text);
  assert.equal(JSON.parse(run(text).stdout).source, "stdin");
  const phrase = result.findings.find((finding) => finding.rule === "banned-phrase");
  assert.deepEqual([phrase?.line, phrase?.column, phrase?.match], [6, 3, "İn conclusion"]);
  assert.deepEqual(result.findings.filter((finding) => finding.rule === "banned-word").map((finding) => finding.line), [7]);
  assert.ok(result.findings.some((finding) => finding.rule === "banned-filler"));
  assert.equal(lint("We will leverage the cache.").counts.ERROR, 1);
});

test("reports advisory findings as text and rejects invalid arguments or unreadable files", () => {
  assert.match(run("The retry queue had no upper bound.\n", []).stdout, /No findings/);
  const flagged = run("In conclusion, everything is seamless.", []);
  assert.equal(flagged.status, 0);
  assert.match(flagged.stdout, /\[banned-phrase\]/);
  assert.doesNotMatch(flagged.stdout, /Score|PASS|FAIL/);
  assert.equal(run("", ["--invalid"]).status, 2);
  const missing = run("", [entry + ".missing"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /could not read/);
});

const helpers = await import(new URL("../../skills/writing/scripts/prose/unslop_lint.mts", import.meta.url).href) as {
  messageOf: (error: unknown) => string;
};

test("an error prints its message and any other thrown value prints as text", () => {
  assert.equal(helpers.messageOf(new Error("boom")), "boom");
  assert.equal(helpers.messageOf(7), "7");
});

test("empty text has no findings, and bare and dash paths read standard input", () => {
  assert.deepEqual(evaluate(""), []);
  assert.match(run("", []).stdout, /No findings/);
  assert.match(run("We will leverage it.", ["-"]).stdout, /Unslop lint: stdin/);
});

test("the command line prints its usage and rejects extra files or an unknown format", () => {
  const usage = "usage: unslop_lint.mjs [FILE] [--format {text,json}]";
  const help = run("", ["--help"]);
  assert.deepEqual([help.status, help.stdout.trim()], [0, usage]);
  for (const args of [["a", "b"], ["--format", "xml"]]) {
    const result = run("", args);
    assert.deepEqual([result.status, result.stderr.trim()], [2, usage], args.join(" "));
  }
  assert.match(run("", ["--invalid"]).stderr, /Unknown option '--invalid'/);
});

test("text output shortens a long match to 120 characters", () => {
  const result = run(`In recent years, teams have struggled with alerts ${"and more ".repeat(30)}.\n`, []);
  assert.equal(result.status, 0);
  const line = result.stdout.split("\n").find((entry) => entry.includes("[broad-opening]"));
  assert.ok(line);
  assert.match(line, /\.\.\.'$/);
});

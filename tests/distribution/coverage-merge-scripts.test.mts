import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeScriptCoverage, type FunctionCoverage, type MergeableScript } from "../../src/distribution/coverage-merge.mts";

const range = (startOffset: number, endOffset: number, count: number) => ({ startOffset, endOffset, count });
const fn = (functionName: string, ...ranges: ReturnType<typeof range>[]): FunctionCoverage => ({ functionName, ranges, isBlockCoverage: true });
const script = (...functions: FunctionCoverage[]): MergeableScript => ({ scriptId: "9", url: "file:///a.js", functions });
const counts = (merged: MergeableScript) => merged.functions.map((f) => [f.functionName, f.ranges.map((r) => [r.startOffset, r.endOffset, r.count])]);

test("a block one process skipped is covered when another process ran it, in either order", () => {
  // Process A ran `check` but never its fallback block [30, 40).
  const a = script(fn("", range(0, 100, 1)), fn("check", range(20, 60, 1), range(30, 40, 0)));
  // Process B ran the fallback too, so V8 lists no separate block for it.
  const b = script(fn("", range(0, 100, 1)), fn("check", range(20, 60, 2)));
  const expected = [["", [[0, 100, 1]]], ["check", [[20, 60, 1], [30, 40, 1]]]];
  assert.deepEqual(counts(mergeScriptCoverage([a, b])), expected);
  assert.deepEqual(counts(mergeScriptCoverage([b, a])), expected);
});

test("a block no process ran stays uncovered, and an uncalled function stays uncalled", () => {
  const a = script(fn("", range(0, 100, 1)), fn("check", range(20, 60, 1), range(30, 40, 0)), fn("never", range(70, 90, 0)));
  const b = script(fn("", range(0, 100, 1)), fn("check", range(20, 60, 3), range(30, 40, 0)), fn("never", range(70, 90, 0)));
  assert.deepEqual(counts(mergeScriptCoverage([a, b, a])), [
    ["", [[0, 100, 1]]], ["check", [[20, 60, 1], [30, 40, 0]]], ["never", [[70, 90, 0]]],
  ]);
});

test("a function only one process compiled keeps that process's blocks", () => {
  const parent = script(fn("", range(0, 100, 1), range(50, 100, 0)));
  // The child ran the entry block [50, 100) and inside it took the try path, not the catch [80, 95).
  const child = script(fn("", range(0, 100, 1)), fn("main", range(50, 100, 1), range(80, 95, 0)));
  assert.deepEqual(counts(mergeScriptCoverage([parent, child])), [
    ["", [[0, 100, 1], [50, 100, 1]]], ["main", [[50, 100, 1], [80, 95, 0]]],
  ]);
});

test("ranges that share a start nest by length, and siblings do not contain each other", () => {
  // Two functions start at 10; the longer one holds the shorter. A sibling after them stands alone.
  const merged = mergeScriptCoverage([script(
    fn("", range(0, 100, 1)),
    fn("inner", range(10, 20, 0)),
    fn("outer", range(10, 40, 1), range(10, 15, 0)),
    fn("later", range(50, 60, 1)),
  )]);
  assert.deepEqual(counts(merged), [
    ["", [[0, 100, 1]]], ["outer", [[10, 40, 1], [10, 15, 0]]], ["inner", [[10, 20, 0]]], ["later", [[50, 60, 1]]],
  ]);
  assert.equal(merged.scriptId, "9");
});

test("a range outside every range of a process counts as not run there", () => {
  // A process whose script is shorter than the range asked about has no holder for it.
  const short = script(fn("", range(0, 10, 1)));
  const full = script(fn("", range(0, 10, 1)), fn("tail", range(20, 30, 0)));
  assert.deepEqual(counts(mergeScriptCoverage([short, full])), [["", [[0, 10, 1]]], ["tail", [[20, 30, 0]]]]);
});

test("merging nothing is refused", () => {
  assert.throws(() => mergeScriptCoverage([]), /nothing to merge/);
});

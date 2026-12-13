// Merges V8 block coverage of one script from many processes into one entry.
//
// Node's test runner can merge coverage files itself, but its result depends on
// the order it reads them: a block one process never ran can stay uncovered
// even when another process ran it. So the merged gate merges first, here, and
// hands Node a single process.
//
// V8 semantics: each function lists ranges; the first is the function, later
// ones are blocks whose count differs from the range around them. A block a
// process does not list ran exactly as often as the smallest range of that
// process that contains it. A range is covered when any process covered it.

export interface CoverageRange {
  startOffset: number;
  endOffset: number;
  count: number;
}

export interface FunctionCoverage {
  functionName: string;
  ranges: CoverageRange[];
  isBlockCoverage: boolean;
}

export interface MergeableScript {
  scriptId: string;
  url: string;
  functions: FunctionCoverage[];
}

interface Node {
  start: number;
  end: number;
  count: number;
  children: Node[];
}

/** One process's ranges as a containment tree, so the smallest enclosing range is a short walk. */
function rangeTree(script: MergeableScript): Node[] {
  const ranges = script.functions.flatMap((fn) => fn.ranges)
    .map((range) => ({ start: range.startOffset, end: range.endOffset, count: range.count, children: [] as Node[] }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const roots: Node[] = [];
  const stack: Node[] = [];
  for (const node of ranges) {
    while (stack.length && stack[stack.length - 1]!.end < node.end) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent && parent.start <= node.start && node.end <= parent.end) parent.children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  return roots;
}

/** The count of the smallest range in `tree` that holds [start, end), or undefined when none does. */
function countFor(tree: Node[], start: number, end: number): number | undefined {
  let level = tree;
  let count: number | undefined;
  for (;;) {
    const holder = level.find((node) => node.start <= start && end <= node.end);
    if (!holder) return count;
    count = holder.count;
    level = holder.children;
  }
}

const key = (fn: FunctionCoverage): string => `${fn.functionName}\u0000${fn.ranges[0]?.startOffset}\u0000${fn.ranges[0]?.endOffset}`;
const rangeKey = (range: CoverageRange): string => `${range.startOffset}:${range.endOffset}`;

/** Merges every process's coverage of one script; counts become 1 (covered) or 0. */
export function mergeScriptCoverage(scripts: readonly MergeableScript[]): MergeableScript {
  const first = scripts[0];
  if (!first) throw new Error("nothing to merge");
  // Processes with the same covered and uncovered ranges add nothing new.
  const distinct = new Map<string, MergeableScript>();
  for (const script of scripts) {
    const shape = JSON.stringify(script.functions.map((fn) => [key(fn), fn.ranges.map((range) => [range.startOffset, range.endOffset, range.count > 0])]));
    if (!distinct.has(shape)) distinct.set(shape, script);
  }
  const trees = [...distinct.values()].map(rangeTree);
  const covered = (range: CoverageRange): number =>
    trees.some((tree) => (countFor(tree, range.startOffset, range.endOffset) ?? 0) > 0) ? 1 : 0;

  const functions = new Map<string, { functionName: string; ranges: Map<string, CoverageRange> }>();
  for (const script of distinct.values()) {
    for (const fn of script.functions) {
      const entry = functions.get(key(fn)) ?? { functionName: fn.functionName, ranges: new Map<string, CoverageRange>() };
      for (const range of fn.ranges) entry.ranges.set(rangeKey(range), range);
      functions.set(key(fn), entry);
    }
  }
  const merged: FunctionCoverage[] = [...functions.values()].map(({ functionName, ranges }) => {
    // The function's own range first, then its blocks from the outside in.
    const [own, ...blocks] = [...ranges.values()].sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
    return {
      functionName,
      isBlockCoverage: true,
      ranges: [own!, ...blocks].map((range) => ({ startOffset: range.startOffset, endOffset: range.endOffset, count: covered(range) })),
    };
  }).sort((a, b) => a.ranges[0]!.startOffset - b.ranges[0]!.startOffset || b.ranges[0]!.endOffset - a.ranges[0]!.endOffset);
  return { scriptId: first.scriptId, url: first.url, functions: merged };
}

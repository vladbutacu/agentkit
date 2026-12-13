import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The literal text a regular expression matches, when it is plain text with optional anchors and no flags. */
function plainPattern(literal: string): string | undefined {
  const match = /^\/(.*)\/$/s.exec(literal);
  if (!match) return undefined;
  const body = (match[1] as string).replace(/^\^/, "").replace(/(?<!\\)\$$/, "");
  if (/(?<!\\)[.*+?()[\]{}|^$]/.test(body)) return undefined;
  return body.replace(/\\(.)/g, "$1");
}

type Literal = { kind: "text" | "pattern"; raw: string; end: number };

/** Reads one string, template or regular-expression literal starting at `start`, skipping leading spaces. */
function readLiteral(source: string, start: number): Literal | undefined {
  let i = start;
  while (/\s/.test(source[i] ?? "")) i++;
  const open = source[i];
  if (open !== '"' && open !== "'" && open !== "`" && open !== "/") return undefined;
  let inClass = false;
  for (let j = i + 1; j < source.length; j++) {
    const char = source[j];
    if (char === "\\") { j++; continue; }
    if (open === "`" && char === "$" && source[j + 1] === "{") return undefined;
    if (open === "/" && char === "[") inClass = true;
    else if (open === "/" && char === "]") inClass = false;
    else if (char === open && !inClass) {
      let end = j + 1;
      if (open === "/") while (/[a-z]/.test(source[end] ?? "")) end++;
      return { kind: open === "/" ? "pattern" : "text", raw: source.slice(i, end), end };
    } else if (char === "\n" && open !== "`") return undefined;
  }
  return undefined;
}

const unescape = (raw: string): string => raw.slice(1, -1).replace(/\\(.)/g, (_, c: string) => ({ n: "\n", t: "\t", r: "\r" })[c] ?? c);

/** Lines of calls to `replace` or `replaceAll` whose replacement is the text being replaced, so the call does nothing. */
export function identityReplacements(source: string): number[] {
  const lines: number[] = [];
  for (const call of source.matchAll(/\.replace(?:All)?\(/g)) {
    const search = readLiteral(source, call.index + call[0].length);
    if (!search) continue;
    let comma = search.end;
    while (/\s/.test(source[comma] ?? "")) comma++;
    if (source[comma] !== ",") continue;
    const replacement = readLiteral(source, comma + 1);
    if (!replacement || replacement.kind !== "text") continue;
    let close = replacement.end;
    while (/\s/.test(source[close] ?? "")) close++;
    if (source[close] !== ")") continue;
    const from = search.kind === "pattern" ? plainPattern(search.raw) : unescape(search.raw);
    if (from !== undefined && from === unescape(replacement.raw)) lines.push(source.slice(0, call.index).split("\n").length);
  }
  return lines;
}

test("the check finds a replacement of a text with itself, as plain text or a plain pattern", () => {
  assert.deepEqual(identityReplacements('a.replace(".EXE", ".EXE");\nb.replaceAll(`x`, "x");'), [1, 2]);
  assert.deepEqual(identityReplacements('p.replace(/\\.EXE$/, ".EXE");\nq.replace(/^on/, "on");'), [1, 2]);
  // Real replacements, patterns with flags or wildcards, and computed replacements are left alone.
  assert.deepEqual(identityReplacements([
    'a.replace(".exe", ".EXE");',
    'a.replace(/\\.exe$/i, ".exe");',
    'a.replace(/a.c/, "a.c");',
    'a.replace("x", y);',
    'a.replace("x");',
    'a.other("x", "x");',
  ].join("\n")), []);
});

test("no source or test file replaces a text with itself", () => {
  const files = execFileSync("git", ["ls-files", "src", "hooks", "features", "skills", "tests"], { cwd: root, encoding: "utf8" })
    .split("\n").filter((path) => /\.(mts|ts|tsx|js)$/.test(path) && !path.includes("/node_modules/"));
  const found = files.flatMap((path) => identityReplacements(readFileSync(`${root}${path}`, "utf8")).map((line) => `${path}:${line}`));
  assert.deepEqual(found, [], "a replace() whose replacement equals its search text does nothing; remove it or fix it");
});

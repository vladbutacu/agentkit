import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

// A replace() whose replacement equals what it searches for does nothing. CodeQL reports it as
// js/identity-replacement; this check fails first, in make test.

type Literal = { kind: "text" | "pattern"; raw: string; end: number };

/** The character that sits before `index` once spaces and comments are skipped, for telling a regex from a division. */
function previousCode(source: string, index: number): string {
  let i = index - 1;
  while (i >= 0 && /\s/.test(source[i] as string)) i--;
  return i < 0 ? "" : source[i] as string;
}

/**
 * Positions of every `.replace(` / `.replaceAll(` that sits in code, skipping comments and the
 * contents of strings, templates and regular expressions.
 */
function replaceCalls(source: string): number[] {
  const calls: number[] = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i] as string;
    const next = source[i + 1];
    if (char === "/" && next === "/") {
      i = source.indexOf("\n", i);
      if (i === -1) break;
    } else if (char === "/" && next === "*") {
      i = source.indexOf("*/", i + 2);
      if (i === -1) break;
      i += 2;
    } else if (char === '"' || char === "'" || char === "`" || (char === "/" && /^$|[(,=:[!&|?{};]/.test(previousCode(source, i)))) {
      i = (readLiteral(source, i)?.end ?? i + 1);
    } else {
      const call = /^\.replace(?:All)?\(/.exec(source.slice(i, i + 13));
      if (call) calls.push(i + call[0].length);
      i++;
    }
  }
  return calls;
}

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

/** The value of one escape in a string or regex, or undefined when it is not plain text. */
function escapeValue(escape: string, inPattern: boolean): string | undefined {
  const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", v: "\v", f: "\f", 0: "\0" };
  if (escape[0]! in simple && escape.length === 1) return simple[escape[0]!];
  const hex = /^(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]+)\})$/.exec(escape);
  if (hex) return String.fromCodePoint(parseInt(hex[1] ?? hex[2] ?? hex[3] as string, 16));
  // In a pattern a letter or digit escape is a class (\d, \w, \s, \b) or a back-reference.
  if (inPattern && /^[A-Za-z0-9]$/.test(escape)) return undefined;
  return escape.length === 1 ? escape : undefined;
}

/** The text a literal stands for, or undefined when it is a template with substitutions. */
function textValue(raw: string): string | undefined {
  if (raw[0] === "`" && /(?<!\\)\$\{/.test(raw)) return undefined;
  let out = "";
  const body = raw.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== "\\") { out += body[i]; continue; }
    const escape = /^(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|[\s\S])/.exec(body.slice(i + 1))?.[0] ?? "";
    const value = escapeValue(escape, false);
    if (value === undefined) return undefined;
    out += value;
    i += escape.length;
  }
  return out;
}

/** The text a regular expression matches, when it is plain text with optional anchors and only the g or d flags. */
function patternValue(raw: string): string | undefined {
  const match = /^\/([\s\S]*)\/([a-z]*)$/.exec(raw);
  if (!match || /[^gd]/.test(match[2] as string)) return undefined;
  let body = (match[1] as string).replace(/^\^/, "");
  if (/(?<!\\)\$$/.test(body)) body = body.slice(0, -1);
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const char = body[i] as string;
    if (char !== "\\") {
      if (/[.*+?()[\]{}|^$]/.test(char)) return undefined;
      out += char;
      continue;
    }
    const escape = /^(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|[\s\S])/.exec(body.slice(i + 1))?.[0] ?? "";
    const value = escapeValue(escape, true);
    if (value === undefined) return undefined;
    out += value;
    i += escape.length;
  }
  return out;
}

/** Lines of calls to `replace` or `replaceAll` whose replacement is the text being replaced, so the call does nothing. */
export function identityReplacements(source: string): number[] {
  const lines: number[] = [];
  for (const start of replaceCalls(source)) {
    const search = readLiteral(source, start);
    if (!search) continue;
    let comma = search.end;
    while (/\s/.test(source[comma] ?? "")) comma++;
    if (source[comma] !== ",") continue;
    const replacement = readLiteral(source, comma + 1);
    if (!replacement || replacement.kind !== "text") continue;
    let close = replacement.end;
    while (/\s/.test(source[close] ?? "")) close++;
    if (source[close] === ",") close++;
    while (/\s/.test(source[close] ?? "")) close++;
    if (source[close] !== ")") continue;
    const to = textValue(replacement.raw);
    // `$$`, `$&`, `` $` ``, `$'`, `$1` and `$<name>` are replacement patterns, not literal text.
    if (to === undefined || /\$[$&`'0-9<]/.test(to)) continue;
    const from = search.kind === "pattern" ? patternValue(search.raw) : textValue(search.raw);
    if (from !== undefined && from === to) lines.push(source.slice(0, start).split("\n").length);
  }
  return lines;
}

test("the check finds a replacement of a text with itself, as plain text or a plain pattern", () => {
  assert.deepEqual(identityReplacements('a.replace(".EXE", ".EXE");\nb.replaceAll(`x`, "x");'), [1, 2]);
  assert.deepEqual(identityReplacements('p.replace(/\\.EXE$/, ".EXE");\nq.replace(/^on/g, "on");'), [1, 2]);
  assert.deepEqual(identityReplacements('a.replace(\n  "a",\n  "a",\n);'), [1], "a multi-line call with a trailing comma");
  assert.deepEqual(identityReplacements('a.replace("\\u0041", "A"); b.replace(/\\n/, "\\n"); c.replace("it\\\'s", "it\'s");'), [1, 1, 1]);
});

test("the check leaves real replacements, patterns and replacement syntax alone", () => {
  assert.deepEqual(identityReplacements([
    'a.replace(".exe", ".EXE");',
    'a.replace(/\\.exe$/i, ".exe");',
    'a.replace(/a.c/, "a.c");',
    'a.replace(/\\s/, "s"); a.replace(/\\d/, "d"); a.replace(/\\b/, "b"); a.replace(/(a)\\1/, "a1");',
    'a.replace("$$", "$$"); a.replace("x$&", "x$&");',
    'a.replace("x", y); a.replace("x"); a.other("x", "x"); a.replace(`${x}`, "x");',
  ].join("\n")), []);
});

test("the check skips comments and the text of strings, templates and patterns", () => {
  assert.deepEqual(identityReplacements([
    '// x.replace("a", "a")',
    '/* x.replace("a", "a") */',
    "const s = 'x.replace(\"a\", \"a\")';",
    'const t = `x.replace("a", "a")`;',
    'const r = /x.replace("a", "a")/;',
    'const d = 4 / 2; y.replace("a", "a");',
  ].join("\n")), [6]);
});

test("no source or test file replaces a text with itself", () => {
  // The same files CodeQL scans: every tracked script except the generated bundles it ignores.
  const config = readFileSync(`${root}.github/codeql/codeql-config.yml`, "utf8").replaceAll("\r\n", "\n");
  const bundles = new Set([...config.matchAll(/^ {2}- (\S+)$/gm)].map(([, path]) => path));
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "src", "hooks", "features", "skills", "tests"],
    { cwd: root, encoding: "utf8" })
    .split("\0").filter((path) => /\.[mc]?[jt]sx?$/.test(path) && !bundles.has(path) && existsSync(`${root}${path}`));
  assert.ok(files.includes("tests/distribution/no-identity-replace.test.mts"), "this file scans itself");
  const found = files.flatMap((path) => identityReplacements(readFileSync(`${root}${path}`, "utf8")).map((line) => `${path}:${line}`));
  assert.deepEqual(found, [], "a replace() whose replacement equals its search text does nothing; remove it or fix it");
});

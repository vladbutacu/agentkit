import { readFileSync } from "node:fs";
import { inspect, parseArgs } from "node:util";
import {
  ABSTRACT_MARKETING_TERMS, EMOJI_RE, FATAL_PHRASES, FATAL_WORDS, GENERIC_CTA_LINES,
  GENERIC_HEADINGS, HEADING_RE, MECHANICAL_OPENERS, REGEX_RULES, RULE_BY_ID,
  STANDALONE_VERDICTS, STOPWORDS, WORD_RE,
} from "./unslop_data.mts";

const sentencePattern = /(?:e\.g\.|i\.e\.|[^.!?\n]|[.!?](?=\S))+(?:[.!?]+(?=\s|$))?/gu;
const inlineCode = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g;
const fence = /^\s*(`{3,}|~{3,})(.*)/;
const allow = /<!--\s*unslop:\s*allow\s+([\w-]+)\s*-->/g;
const quotedEmphasis = /(?<!\p{L})(['"])([A-Za-z][A-Za-z -]{1,24})\1(?!\p{L})/gu;
const openerExemptions = new Set(["the product", "the app"]);
const structuralQualifiers = /^\s+(?:typing|types?|engineering|steel|beam|integrity|analysis|load|member|damage|component|change|problem|issue|constraint)\b/i;

type Finding = { severity: "ERROR" | "WARN"; rule: string; line: number; column: number; match: string; message: string };
type Sentence = { text: string; start: number; words: string[] };
type Emit = (rule: string, start: number, match: string) => void;

export const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

function lines(text: string): string[] {
  return text.match(/[^\n]+\n?|\n/g) ?? [];
}

function maskCode(text: string, allowed: Map<number, Set<string>>): string {
  const mask = (segment: string) => segment.replace(/[^\n]/g, " ");
  let opening = "";
  return lines(text).map((line, index) => {
    const marker = fence.exec(line);
    if (opening) {
      if (marker?.[1]?.startsWith(opening) && !marker[2]?.trim()) opening = "";
      return mask(line);
    }
    if (marker) {
      opening = marker[1]!;
      return mask(line);
    }
    return line.replace(inlineCode, mask).replace(/https?:\/\/[^\s)<>]+/gi, mask)
      .replace(allow, (directive, rule: string) => {
        const rules = allowed.get(index + 1) ?? new Set<string>();
        rules.add(rule);
        allowed.set(index + 1, rules);
        return mask(directive);
      });
  }).join("");
}

function sentences(text: string, offset: number): Sentence[] {
  return [...text.matchAll(sentencePattern)].flatMap((match) => {
    const raw = match[0];
    const sentence = raw.trim();
    const start = offset + match.index + raw.length - raw.trimStart().length;
    return sentence ? [{ text: sentence, start, words: words(sentence) }] : [];
  });
}

function words(sentence: string): string[] {
  return [...sentence.matchAll(WORD_RE)].map(([word]) => word.toLowerCase());
}

function literalPattern(literals: Set<string>): RegExp {
  const word = "[\\p{L}\\p{N}_-]";
  const alternatives = [...literals].map(literal => literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/i/g, "[iİı]")
    .replace(/'/g, "['’]"));
  return new RegExp(`(?<!${word})(?:${alternatives.join("|")})(?!${word})`, "giu");
}

const bannedWords = literalPattern(FATAL_WORDS);
const bannedPhrases = literalPattern(FATAL_PHRASES);

function findWords(prose: string, emit: Emit): void {
  for (const match of prose.matchAll(bannedWords)) {
    if (/^harness$/i.test(match[0]) && /\btest $/i.test(prose.slice(Math.max(0, match.index - 6), match.index))) continue;
    emit("banned-word", match.index, match[0]);
  }
  for (const match of prose.matchAll(bannedPhrases)) emit("banned-phrase", match.index, match[0]);
  for (const match of prose.matchAll(/\bstructural\b/giu)) {
    if (!structuralQualifiers.test(prose.slice(match.index + match[0].length))) {
      emit("generic-structural", match.index, match[0]);
    }
  }
  for (const match of prose.matchAll(/\bthe kind of\b/giu)) emit("banned-filler", match.index, match[0]);
  for (const match of [...prose.matchAll(/\bin practice\b/giu)].slice(1)) {
    emit("repeated-in-practice", match.index, match[0]);
  }
}

function findLineRules(prose: string, emit: Emit): void {
  let offset = 0;
  let first: [string, number] | undefined;
  for (const line of lines(prose)) {
    const raw = line.trim();
    const stripped = line.replace(/^[#>*\-\s]+/, "").trim().replace(/[.!?]+$/, "");
    if (GENERIC_CTA_LINES.has(stripped.toLowerCase())) {
      emit("generic-cta", offset + Math.max(0, line.indexOf(stripped)), raw);
    }
    const heading = HEADING_RE.exec(line.replace(/\n$/, ""))?.[1];
    if (heading !== undefined) {
      if (EMOJI_RE.test(heading)) emit("emoji-heading", offset, raw);
      if (GENERIC_HEADINGS.has(heading.trim().replace(/[.!?]+$/, "").toLowerCase())) {
        emit("generic-heading", offset, raw);
      }
    } else if (!first && raw && !["```", "- ", "* ", "+ ", ">"].some((prefix) => raw.startsWith(prefix))) {
      first = [raw, offset + line.indexOf(raw)];
    }
    offset += line.length;
  }
  if (first && /^(?:in recent years|today,? |the world of |as technology continues|modern (?:businesses|teams|companies)|businesses today)/i.test(first[0])) {
    emit("broad-opening", first[1], first[0]);
  }
}

function findSentenceRules(spans: Sentence[], emit: Emit): void {
  spans.forEach(({ text: sentence, start, words: sentenceWords }, index) => {
    if (STANDALONE_VERDICTS.has(sentence.replace(/[.!?]+$/, "").toLowerCase())) {
      emit("standalone-verdict", start, sentence);
    }
    const first = sentenceWords[0];
    if (first && MECHANICAL_OPENERS.has(first)) emit("mechanical-transition", start, first);
    const next = spans[index + 1];
    if (sentence.endsWith("?") && next && within(next.words.length, 1, 7)) {
      emit("self-answering-question", start, `${sentence} ${next.text}`);
    }
    if (sentenceWords.length >= 5 && sentenceWords.filter((word) => ABSTRACT_MARKETING_TERMS.has(word)).length >= 3) {
      emit("abstract-density", start, sentence);
    }
  });
}

function within(count: number, minimum: number, maximum: number): boolean {
  return minimum <= count && count <= maximum;
}

function findCadence(spans: Sentence[], openers: Map<string, number[]>, emit: Emit): void {
  spans.forEach(({ text: sentence, start, words: tokens }, index) => {
    const group = spans.slice(index, index + 3);
    if (group.length === 3 && group.every(item => within(item.words.length, 1, 5))) {
      emit("fragment-triplet", start, group.map(item => item.text).join(" "));
    }
    const next = spans[index + 1];
    if (next && within(tokens.length, 1, 6) && within(next.words.length, 1, 10) &&
        tokens.some(word => word.length > 2 && !STOPWORDS.has(word) && next.words.includes(word))) {
      emit("short-restatement", start, `${sentence} ${next.text}`);
    }

    const opener = tokens.slice(0, 2).join(" ");
    if (opener) {
      const starts = openers.get(opener) ?? [];
      starts.push(start);
      openers.set(opener, starts);
    }
  });
}

function findParagraphRules(prose: string, emit: Emit): void {
  const openers = new Map<string, number[]>();
  let start = 0;
  let offset = 0;
  let previous: Sentence | undefined;
  function finish() {
    if (start === offset) return;
    const paragraph = sentences(prose.slice(start, offset).replaceAll("\n", " "), start);
    findSentenceRules(paragraph, emit);
    findCadence(paragraph, openers, emit);
    const last = paragraph.at(-1);
    if (!last) return;
    if (previous && within(previous.words.length, 1, 7) && within(last.words.length, 1, 7)) {
      emit("drumbeat-closers", previous.start, `${previous.text} / ${last.text}`);
    }
    previous = last;
  }
  for (const line of lines(prose)) {
    const block = /^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/.exec(line);
    if (block || !line.trim()) {
      finish();
      if (block) {
        previous = undefined;
        findSentenceRules(sentences(line.slice(block[0].length), offset + block[0].length), emit);
      }
      start = offset + line.length;
    }
    offset += line.length;
  }
  finish();
  for (const [opener, starts] of openers) {
    const first = starts[0];
    if (first !== undefined && starts.length >= 3 && !openerExemptions.has(opener)) emit("repeated-opener", first, opener);
  }
}

export function lint(text: string): Finding[] {
  const allowed = new Map<number, Set<string>>();
  const prose = maskCode(text, allowed);
  const pending: [string, number, string][] = [];
  const emit: Emit = (id, start, match) => pending.push([id, start, match]);
  findWords(prose, emit);
  for (const [id, pattern] of REGEX_RULES) {
    for (const match of prose.matchAll(pattern)) emit(id, match.index, match[0]);
  }
  for (const match of prose.matchAll(quotedEmphasis)) {
    if (match[2]!.trim().split(/\s+/).length <= 3) emit("quoted-emphasis", match.index, match[0]);
  }
  findLineRules(prose, emit);
  findParagraphRules(prose, emit);

  // Regex offsets count UTF-16 units. Walk the source once to report code point columns.
  let position = 0, line = 1, column = 1;
  const unique = new Map<string, Finding>();
  for (const [id, start, matched] of pending.sort((a, b) => a[1] - b[1])) {
    while (position < start) {
      const point = text.codePointAt(position)!;
      if (point === 10) { line++; column = 1; }
      else column++;
      position += point > 0xffff ? 2 : 1;
    }
    if (allowed.get(line)?.has(id)) continue;
    const rule = RULE_BY_ID.get(id)!;
    const match = matched.trim();
    unique.set(JSON.stringify([id, line, column, match]), { severity: rule.severity, rule: id, line, column, match, message: rule.message });
  }
  return [...unique.values()].sort((a, b) => a.line - b.line || a.column - b.column ||
    a.severity.localeCompare(b.severity, "en") || a.rule.localeCompare(b.rule, "en"));
}

function main(args: string[]): number {
  const usage = "usage: unslop_lint.mjs [FILE] [--format {text,json}]";
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: {
      format: { type: "string", default: "text" }, help: { type: "boolean", short: "h" },
    } });
  } catch (error) { console.error(messageOf(error)); return 2; }
  const { positionals: [file, ...extra], values: { format, help } } = parsed;
  if (help) { console.log(usage); return 0; }
  if (extra.length || format !== "text" && format !== "json") { console.error(usage); return 2; }
  const stdin = !file || file === "-";
  const source = stdin ? "stdin" : file;
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
      .decode(readFileSync(stdin ? 0 : source)).replace(/\r\n?/g, "\n");
  } catch (error) {
    console.error(`unslop_lint: could not read ${source}: ${messageOf(error)}`);
    return 2;
  }
  const findings = lint(text);
  const counts = { ERROR: 0, WARN: 0 };
  for (const { severity } of findings) counts[severity] += 1;
  if (format === "json") console.log(JSON.stringify({ source, counts, findings }, null, 2));
  else {
    console.log(`Unslop lint: ${source}`);
    if (!findings.length) console.log("No findings.");
    else {
      console.log(Object.entries(counts).filter(([, count]) => count).map(([kind, count]) => `${kind}=${count}`).join(", ") + "\n");
      for (const { severity, line, column, rule, message, match } of findings) {
        const snippet = [...match.replace(/\s+/g, " ")];
        const preview = snippet.length > 120 ? snippet.slice(0, 117).join("") + "..." : snippet.join("");
        console.log(`${severity} ${line}:${column} [${rule}] ${message} Match: ${inspect(preview)}`);
      }
    }
  }
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));

import { readFileSync } from "node:fs";
import { inspect, parseArgs } from "node:util";
import { ABSTRACT_MARKETING_TERMS, EMOJI_RE, FATAL_PHRASES, FATAL_WORDS, GENERIC_CTA_LINES, GENERIC_HEADINGS, HEADING_RE, MECHANICAL_OPENERS, REGEX_RULES, RULE_BY_ID, STANDALONE_VERDICTS, STOPWORDS, WORD_RE, } from "./unslop_data.mjs";
const sentencePattern = /(?:e\.g\.|i\.e\.|[^.!?\n]|[.!?](?=\S))+(?:[.!?]+(?=\s|$))?/gu;
const inlineCode = /`[^`\n]*`/g;
const fence = /^\s*(?:```|~~~)/;
const allow = /unslop:\s*allow\s+([\w-]+)/g;
const quotedEmphasis = /['"]([A-Za-z][A-Za-z -]{1,24})['"]/g;
const openerExemptions = new Set(["the product", "the app"]);
const structuralQualifiers = /^\s+(?:engineering|steel|beam|integrity|analysis|load|member|damage|component|change|problem|issue|constraint)\b/;
function lines(text) {
    return text.match(/[^\n]+\n?|\n/g) ?? [];
}
function maskCode(text) {
    const mask = (segment) => segment.replace(/[^\n]/g, " ");
    let inFence = false;
    return lines(text).map((line) => {
        if (fence.test(line)) {
            inFence = !inFence;
            return mask(line);
        }
        return inFence ? mask(line) : line.replace(inlineCode, mask);
    }).join("");
}
function sentences(text) {
    return [...text.matchAll(sentencePattern)].flatMap((match) => {
        const raw = match[0];
        const sentence = raw.trim();
        return sentence ? [[sentence, match.index + raw.length - raw.trimStart().length]] : [];
    });
}
function words(sentence) {
    return [...sentence.matchAll(WORD_RE)].map(([word]) => word.toLowerCase());
}
function contentWords(sentence) {
    return words(sentence).filter((word) => word.length > 2 && !STOPWORDS.has(word));
}
function literalPattern(literal, bounded) {
    const word = "[\\p{L}\\p{N}_-]";
    const escaped = literal.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&").replace(/i/g, "[iİı]");
    return new RegExp(bounded ? `(?<!${word})${escaped}(?!${word})` : escaped, "giu");
}
function findWords(prose, emit) {
    for (const word of FATAL_WORDS) {
        for (const match of prose.matchAll(literalPattern(word, true)))
            emit("banned-word", match.index, match[0]);
    }
    for (const match of prose.matchAll(/\bstructural\b/giu)) {
        if (!structuralQualifiers.test(prose.slice(match.index + match[0].length))) {
            emit("generic-structural", match.index, match[0]);
        }
    }
    for (const match of prose.matchAll(/\bthe kind of\b/giu))
        emit("banned-filler", match.index, match[0]);
    for (const match of [...prose.matchAll(/\bin practice\b/giu)].slice(1)) {
        emit("repeated-in-practice", match.index, match[0]);
    }
}
function findLineRules(prose, emit) {
    let offset = 0;
    let first;
    for (const line of lines(prose)) {
        const raw = line.trim();
        const stripped = line.replace(/^[#>*\-\s]+/, "").trim().replace(/[.!?]+$/, "");
        if (GENERIC_CTA_LINES.has(stripped.toLowerCase())) {
            emit("generic-cta", offset + Math.max(0, line.indexOf(stripped)), raw);
        }
        const heading = HEADING_RE.exec(line.replace(/\n$/, ""))?.[1];
        if (heading !== undefined) {
            if (EMOJI_RE.test(heading))
                emit("emoji-heading", offset, raw);
            if (GENERIC_HEADINGS.has(heading.trim().replace(/[.!?]+$/, "").toLowerCase())) {
                emit("generic-heading", offset, raw);
            }
        }
        else if (!first && raw && !["```", "- ", "* ", "+ ", ">"].some((prefix) => raw.startsWith(prefix))) {
            first = [raw, offset];
        }
        offset += line.length;
    }
    if (first && /^(?:in recent years|today,? |the world of |as technology continues|modern (?:businesses|teams|companies)|businesses today)/i.test(first[0])) {
        emit("broad-opening", first[1], first[0]);
    }
}
function findSentenceRules(prose, emit) {
    const spans = sentences(prose);
    spans.forEach(([sentence, start], index) => {
        if (STANDALONE_VERDICTS.has(sentence.replace(/[.!?]+$/, "").toLowerCase())) {
            emit("standalone-verdict", start, sentence);
        }
        const sentenceWords = words(sentence);
        const first = sentenceWords[0];
        if (first && MECHANICAL_OPENERS.has(first))
            emit("mechanical-transition", start, first);
        const next = spans[index + 1]?.[0];
        if (sentence.endsWith("?") && next && within(words(next).length, 1, 7)) {
            emit("self-answering-question", start, `${sentence} ${next}`);
        }
        if (sentenceWords.length >= 5 && sentenceWords.filter((word) => ABSTRACT_MARKETING_TERMS.has(word)).length >= 3) {
            emit("abstract-density", start, sentence);
        }
    });
}
function within(count, minimum, maximum) {
    return minimum <= count && count <= maximum;
}
function findCadence(prose, emit) {
    const spans = sentences(prose);
    const openers = new Map();
    spans.forEach(([sentence, start], index) => {
        const group = spans.slice(index, index + 3);
        if (group.length === 3 && group.every(([item]) => within(words(item).length, 1, 5))) {
            emit("fragment-triplet", start, group.map(([item]) => item).join(" "));
        }
        const next = spans[index + 1]?.[0];
        if (next && within(words(sentence).length, 1, 6) && within(words(next).length, 1, 10)) {
            const nextWords = contentWords(next);
            if (contentWords(sentence).some((word) => nextWords.includes(word))) {
                emit("short-restatement", start, `${sentence} ${next}`);
            }
        }
        const opener = words(sentence).slice(0, 2).join(" ");
        if (opener) {
            const starts = openers.get(opener) ?? [];
            starts.push(start);
            openers.set(opener, starts);
        }
    });
    for (const [opener, starts] of openers) {
        const first = starts[0];
        if (first !== undefined && starts.length >= 3 && !openerExemptions.has(opener))
            emit("repeated-opener", first, opener);
    }
    const endings = [];
    for (const match of prose.matchAll(/(?:^|\n\s*\n)([^\n][\s\S]*?)(?=\n\s*\n|(?![\s\S]))/gm)) {
        const body = match[1];
        if (body === undefined)
            continue;
        const paragraph = body.trim();
        if (!paragraph || paragraph.startsWith("#") || paragraph.startsWith("```"))
            continue;
        if (lines(paragraph).filter((line) => line.trim()).every((line) => /^[-*+] /.test(line.trimStart())))
            continue;
        const last = sentences(paragraph).at(-1)?.[0];
        if (last)
            endings.push([last, match.index + match[0].length - body.length]);
    }
    endings.forEach(([first, start], index) => {
        const next = endings[index + 1]?.[0];
        if (next && within(words(first).length, 1, 7) && within(words(next).length, 1, 7)) {
            emit("drumbeat-closers", start, `${first} / ${next}`);
        }
    });
}
export function lint(text) {
    const prose = maskCode(text);
    const allowed = text.split("\n").map((line) => new Set([...line.matchAll(allow)].map((match) => match[1])));
    const unique = new Map();
    const emit = (id, start, matched) => {
        const rule = RULE_BY_ID.get(id);
        if (!rule)
            throw new Error(`unknown rule ${id}`);
        const prefix = text.slice(0, start);
        const line = prefix.split("\n").length;
        if (allowed[line - 1]?.has(id))
            return;
        const column = [...prefix.slice(prefix.lastIndexOf("\n") + 1)].length + 1;
        const match = matched.trim();
        unique.set(JSON.stringify([id, line, column, match]), { severity: rule.severity, rule: id, line, column, match, message: rule.message });
    };
    findWords(prose, emit);
    for (const phrase of FATAL_PHRASES) {
        for (const match of prose.matchAll(literalPattern(phrase, false)))
            emit("banned-phrase", match.index, match[0]);
    }
    for (const [id, pattern] of REGEX_RULES) {
        for (const match of prose.matchAll(pattern))
            emit(id, match.index, match[0]);
    }
    for (const match of prose.matchAll(quotedEmphasis)) {
        const body = match[1];
        if (body !== undefined && body.trim().split(/\s+/).length <= 3)
            emit("quoted-emphasis", match.index, match[0]);
    }
    findLineRules(prose, emit);
    findSentenceRules(prose, emit);
    findCadence(prose, emit);
    return [...unique.values()].sort((a, b) => a.line - b.line || a.column - b.column ||
        a.severity.localeCompare(b.severity, "en") || a.rule.localeCompare(b.rule, "en"));
}
function main(args) {
    const usage = "usage: unslop_lint.mjs [FILE] [--format {text,json}]";
    let parsed;
    try {
        parsed = parseArgs({ args, allowPositionals: true, options: {
                format: { type: "string", default: "text" }, help: { type: "boolean", short: "h" },
            } });
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        return 2;
    }
    const { positionals: [file, ...extra], values: { format, help } } = parsed;
    if (help) {
        console.log(usage);
        return 0;
    }
    if (extra.length || format !== "text" && format !== "json") {
        console.error(usage);
        return 2;
    }
    const stdin = !file || file === "-";
    const source = stdin ? "stdin" : file;
    let text;
    try {
        text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
            .decode(readFileSync(stdin ? 0 : source)).replace(/\r\n?/g, "\n");
    }
    catch (error) {
        console.error(`unslop_lint: could not read ${source}: ${error instanceof Error ? error.message : String(error)}`);
        return 2;
    }
    const findings = lint(text);
    const counts = { ERROR: 0, WARN: 0 };
    for (const { severity } of findings)
        counts[severity] += 1;
    if (format === "json")
        console.log(JSON.stringify({ source, counts, findings }, null, 2));
    else {
        console.log(`Unslop lint: ${source}`);
        if (!findings.length)
            console.log("No findings.");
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
if (import.meta.main)
    process.exitCode = main(process.argv.slice(2));

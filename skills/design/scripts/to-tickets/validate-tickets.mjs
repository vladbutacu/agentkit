import { createRequire as requireForBundle } from "node:module"; const require = requireForBundle(import.meta.url);

// .typescript-build/skills/design/scripts/to-tickets/validate-tickets.mjs
import { readFileSync as readFileSync2 } from "node:fs";

// .typescript-build/src/engineering/ticket-schema.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
var NONE = "None (can start immediately)";
var FILE_NAME = /^(\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
var HEADING = /(?:^|\n)# (\d{2}): \S/;
var BLOCKED_BY = /(?:^|\n)\*\*Blocked by:\*\* ([^\n]+)/;
var STATUS = /(?:^|\n)\*\*Status:\*\* \S/;
var CRITERION = /(?:^|\n)- \[[ xX]\] \S/;
var FENCE = /(?:^|\n)\s*```/;
var PATH = /(?<![\p{L}\p{N}_.])(?:\.{1,2}\/|\/)?[\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+)+\.[A-Za-z0-9]{1,5}(?![\p{L}\p{N}_])/u;
var BLOCKER_SEPARATOR = /,|;|\band\b/;
var BLOCKER_NUMBER = /^[0-9]{2}$/;
function ticketBody(text) {
  const lines = text.split("\n");
  const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
  return lines.slice(0, done < 0 ? lines.length : done).join("\n");
}
function ticketProblems(number, text, body) {
  if (text === null)
    return ["could not read as UTF-8"];
  if (text.includes("\0"))
    return ["contains a NUL character"];
  if (body === null)
    return ["could not read as UTF-8"];
  const problems = [];
  const heading = HEADING.exec(body)?.[1];
  if (heading === void 0) {
    problems.push("heading must be '# NN: title'");
  } else if (Number(heading) !== number) {
    problems.push(`heading number ${heading} does not match file number ${String(number).padStart(2, "0")}`);
  }
  if (!STATUS.test(body))
    problems.push("missing **Status:** line");
  if (!CRITERION.test(body))
    problems.push("needs at least one acceptance criterion as '- [ ] ...'");
  const path = PATH.exec(text)?.[0];
  if (path !== void 0)
    problems.push(`contains a file path: ${path}`);
  if (FENCE.test(text))
    problems.push("contains a code fence; tickets describe behaviour, not code");
  return problems;
}
function validateTickets(texts) {
  const tickets = Object.entries(texts).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).flatMap(([name, text]) => {
    const number = FILE_NAME.exec(name)?.[1];
    return number === void 0 ? [] : [{ name, text, number: Number(number) }];
  });
  if (!tickets.length)
    return { problems: ["no tickets found"], tickets: [] };
  const parsed = tickets.map((ticket) => ({ ...ticket, body: ticket.text === null ? null : ticketBody(ticket.text) }));
  const problems = parsed.flatMap(({ name, number, text, body }) => ticketProblems(number, text, body).map((problem) => `${name}: ${problem}`));
  const numbers = tickets.map(({ number }) => number);
  if (numbers.some((number, index) => number !== index + 1)) {
    problems.push("ticket numbers must be consecutive from 01");
  }
  const known = new Set(numbers);
  const validated = [];
  for (const { name, number, text, body } of parsed) {
    if (text === null)
      continue;
    if (body === null)
      continue;
    const field = BLOCKED_BY.exec(body)?.[1];
    if (field === void 0) {
      problems.push(`${name}: missing **Blocked by:** line`);
      continue;
    }
    const blockers = field.trim() === NONE ? [] : field.split(BLOCKER_SEPARATOR).map((piece) => piece.trim());
    for (const blocker of blockers) {
      if (!BLOCKER_NUMBER.test(blocker)) {
        problems.push(`${name}: blocker '${blocker}' must be a two-digit ticket number`);
      } else if (!known.has(Number(blocker))) {
        problems.push(`${name}: blocker ${blocker} does not exist`);
      } else if (Number(blocker) >= number) {
        problems.push(`${name}: blocker ${blocker} must come before ticket ${String(number).padStart(2, "0")}`);
      }
    }
    validated.push({ name, body, blockers });
  }
  return { problems, tickets: problems.length ? [] : validated };
}
function readTicketMarkdown(folder, onSkip) {
  let names;
  try {
    names = readdirSync(folder).sort();
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT" && error.code !== "ENOTDIR") {
      throw error;
    }
    return {};
  }
  const texts = {};
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const name of names) {
    if (!name.endsWith(".md"))
      continue;
    if (FILE_NAME.test(name)) {
      try {
        const path = join(folder, name);
        texts[name] = statSync(path).isFile() ? decoder.decode(readFileSync(path)).replace(/\r\n?/g, "\n") : null;
      } catch {
        texts[name] = null;
      }
    } else {
      onSkip?.(name);
    }
  }
  return texts;
}

// .typescript-build/skills/design/scripts/to-tickets/validate-tickets.mjs
function isSnapshot(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((text) => text === null || typeof text === "string");
}
function main(args) {
  if (args.length === 1 && args[0] === "--snapshot") {
    let snapshot;
    try {
      snapshot = JSON.parse(readFileSync2(0, "utf8"));
    } catch {
      console.error("snapshot must be valid JSON");
      return 2;
    }
    if (!isSnapshot(snapshot)) {
      console.error("snapshot must map file names to strings or null");
      return 2;
    }
    console.log(JSON.stringify(validateTickets(snapshot)));
    return 0;
  }
  const usage = "usage: validate-tickets.mjs [-h] FOLDER";
  if (args.length === 1 && (args[0] === "-h" || args[0] === "--help")) {
    console.log(`${usage}

Check local tickets against the to-tickets template.`);
    return 0;
  }
  const [folder, extra] = args[0] === "--" ? args.slice(1) : args;
  if (folder === void 0 || extra !== void 0 || args[0] !== "--" && folder.startsWith("-")) {
    console.error(usage);
    return 2;
  }
  const { problems, tickets } = validateTickets(readTicketMarkdown(folder, (name) => console.log(`skipped ${name}`)));
  for (const problem of problems)
    console.log(problem);
  if (problems.length)
    return 1;
  console.log(`${tickets.length} ticket(s) OK`);
  return 0;
}
if (import.meta.main)
  process.exitCode = main(process.argv.slice(2));

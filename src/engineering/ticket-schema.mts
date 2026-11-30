import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const NONE = "None (can start immediately)";
const FILE_NAME = /^(\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const HEADING = /(?:^|\n)# (\d{2}): \S/;
const BLOCKED_BY = /(?:^|\n)\*\*Blocked by:\*\* ([^\n]+)/;
const STATUS = /(?:^|\n)\*\*Status:\*\* \S/;
const CRITERION = /(?:^|\n)- \[[ xX]\] \S/;
const FENCE = /(?:^|\n)\s*```/;
// A path needs a slash and a short extension, so prose such as "and/or" passes.
const PATH = /(?<![\p{L}\p{N}_.])(?:\.{1,2}\/|\/)?[\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+)+\.[A-Za-z0-9]{1,5}(?![\p{L}\p{N}_])/u;
const BLOCKER_SEPARATOR = /,|;|\band\b/;
const BLOCKER_NUMBER = /^[0-9]{2}$/;

function ticketBody(text: string): string {
  const lines = text.split("\n");
  const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
  return lines.slice(0, done < 0 ? lines.length : done).join("\n");
}

function ticketProblems(number: number, text: string | null, body: string | null): string[] {
  if (text === null) return ["could not read as UTF-8"];
  if (text.includes("\0")) return ["contains a NUL character"];
  if (body === null) return ["could not read as UTF-8"];
  const problems: string[] = [];
  const heading = HEADING.exec(body)?.[1];
  if (heading === undefined) {
    problems.push("heading must be '# NN: title'");
  } else if (Number(heading) !== number) {
    problems.push(`heading number ${heading} does not match file number ${String(number).padStart(2, "0")}`);
  }
  if (!STATUS.test(body)) problems.push("missing **Status:** line");
  if (!CRITERION.test(body)) problems.push("needs at least one acceptance criterion as '- [ ] ...'");
  const path = PATH.exec(text)?.[0];
  if (path !== undefined) problems.push(`contains a file path: ${path}`);
  if (FENCE.test(text)) problems.push("contains a code fence; tickets describe behaviour, not code");
  return problems;
}

type Ticket = { name: string; body: string; blockers: string[] };
export type Snapshot = Readonly<Record<string, string | null>>;

export function validateTickets(texts: Snapshot): { problems: string[]; tickets: Ticket[] } {
  const tickets = Object.entries(texts).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .flatMap(([name, text]) => {
      const number = FILE_NAME.exec(name)?.[1];
      return number === undefined ? [] : [{ name, text, number: Number(number) }];
    });
  if (!tickets.length) return { problems: ["no tickets found"], tickets: [] };

  const parsed = tickets.map((ticket) => ({ ...ticket, body: ticket.text === null ? null : ticketBody(ticket.text) }));
  const problems = parsed.flatMap(({ name, number, text, body }) =>
    ticketProblems(number, text, body).map((problem) => `${name}: ${problem}`));
  const numbers = tickets.map(({ number }) => number);
  if (numbers.some((number, index) => number !== index + 1)) {
    problems.push("ticket numbers must be consecutive from 01");
  }
  const known = new Set(numbers);
  const validated: Ticket[] = [];
  for (const { name, number, text, body } of parsed) {
    if (text === null) continue;
    if (body === null) continue;
    const field = BLOCKED_BY.exec(body)?.[1];
    if (field === undefined) {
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


export function readTicketMarkdown(folder: string, onSkip?: (name: string) => void): Snapshot {
  let names: string[];
  try {
    names = readdirSync(folder).sort();
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || (error.code !== "ENOENT" && error.code !== "ENOTDIR")) {
      throw error;
    }
    return {};
  }
  const texts: Record<string, string | null> = {};
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const name of names) {
    if (!name.endsWith(".md")) continue;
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

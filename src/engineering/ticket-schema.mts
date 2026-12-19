import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const NONE = "None (can start immediately)";
const FILE_NAME = /^(\d+)-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const HEADING = /(?:^|\n)# (\d+): \S/;

const CRITERION = /(?:^|\n)- \[[ xX]\] \S/;
const FENCE = /(?:^|\n)\s*```/;
// A path needs a slash and a short extension, so prose such as "and/or" passes.
const PATH = /(?<![\p{L}\p{N}_.])(?:\.{1,2}\/|\/)?[\p{L}\p{N}_.-]+(?:\/[\p{L}\p{N}_.-]+)+\.[A-Za-z0-9]{1,5}(?![\p{L}\p{N}_])/u;
const BLOCKER_SEPARATOR = /,|;|\band\b/;
const ID = /^(?:0[1-9]|[1-9][0-9]+)$/;
const TICKET_LIKE = /^\s*[+-]?\p{N}|^(?!README\.md$|notes\.md$).*\.md$/iu;

function compareIds(left: string, right: string): number {
  return left.length - right.length || (left < right ? -1 : left > right ? 1 : 0);
}

function ticketBody(text: string): string {
  const lines = text.split("\n");
  const done = lines.findIndex((line) => /^\*\*Done:\*\*/.test(line));
  return lines.slice(0, done < 0 ? lines.length : done).join("\n");
}

function ticketProblems(number: string, text: string | null, body: string | null): string[] {
  if (text === null || body === null) return ["could not read as UTF-8"];
  if (text.includes("\0")) return ["contains a NUL character"];
  const problems: string[] = [];
  const heading = HEADING.exec(body)?.[1];
  if (body.split("\n").filter((line) => line.startsWith("# ")).length > 1) problems.push("multiple ticket headings");
  if (heading === undefined) {
    problems.push("heading must be '# NN: title'");
  } else if (heading !== number) {
    problems.push(`heading number ${heading} does not match file number ${number}`);
  }
  if (!fieldValue(body, "Status", problems)) problems.push("missing **Status:** line");
  const completion = text.slice(body.length).trimStart();
  if (/\n[ \t]*(?:# |\*\*|[-*+]\s+\[[ xX]\])/.test(completion)) {
    problems.push("ticket fields and criteria must precede **Done:**");
  }
  if (!CRITERION.test(body)) problems.push("needs at least one acceptance criterion as '- [ ] ...'");
  const path = PATH.exec(text)?.[0];
  if (path !== undefined) problems.push(`contains a file path: ${path}`);
  if (FENCE.test(text)) problems.push("contains a code fence; tickets describe behaviour, not code");
  return problems;
}

type Ticket = { id: string; name: string; body: string; blockers: string[]; integrateAfter: string[]; priority?: string };
export type Snapshot = Readonly<Record<string, string | null>>;

// JSON.parse keeps only the last occurrence. These inputs are flat objects, so
// each colon outside a quoted string must correspond to one surviving key.
export function parseFlatJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const keys = text.replace(/"(?:[^"\\]|\\.)*"/g, "").split(":").length - 1;
    if (keys !== Object.keys(value).length) throw new Error("duplicate or nested JSON fields");
  }
  return value;
}

function fieldValue(body: string, label: string, problems: string[]): string | undefined {
  const prefix = `**${label}:**`;
  const lines = body.split("\n").filter((line) => line.startsWith(prefix));
  if (lines.length > 1) problems.push(`duplicate ${prefix} line`);
  return lines[0]?.slice(prefix.length).trim();
}

function dependencies(name: string, field: string | undefined, kind: string, known: Set<string>, problems: string[]): string[] {
  if (field === undefined || (kind === "blocker" && field === NONE)) return [];
  const seen = new Set<string>();
  for (const piece of field.split(BLOCKER_SEPARATOR)) {
    const id = piece.trim();
    if (!ID.test(id)) problems.push(`${name}: ${kind} '${id}' must be a canonical ticket number`);
    else if (!known.has(id)) problems.push(`${name}: ${kind} ${id} does not exist`);
    else if (seen.has(id)) problems.push(`${name}: duplicate ${kind} ${id}`);
    else seen.add(id);
  }
  return [...seen];
}

function checkCycles(tickets: Ticket[], problems: string[]): void {
  const graph = new Map(tickets.map(({ id, blockers, integrateAfter }) => [id, [...blockers, ...integrateAfter]]));
  const done = new Set<string>();
  const path = new Set<string>();
  for (const root of graph.keys()) {
    if (done.has(root)) continue;
    const stack = [root];
    while (stack.length) {
      const id = stack.at(-1)!;
      if (path.has(id)) {
        stack.pop();
        path.delete(id);
        done.add(id);
        continue;
      }
      if (done.has(id)) {
        stack.pop();
        continue;
      }
      path.add(id);
      for (const next of graph.get(id)!) {
        if (path.has(next)) {
          const cycle = [...path];
          problems.push(`dependency cycle: ${cycle.slice(cycle.indexOf(next)).concat(next).join(" -> ")}`);
        } else stack.push(next);
      }
    }
  }
}

export function validateTickets(texts: Snapshot): { problems: string[]; tickets: Ticket[] } {
  const problems: string[] = [];
  const known = new Set<string>();
  const parsed = Object.keys(texts).sort().flatMap((name) => {
    if (!TICKET_LIKE.test(name)) return [];
    const number = FILE_NAME.exec(name)?.[1];
    if (!number || !ID.test(number)) {
      problems.push(`${name}: expected a canonical ticket filename such as 01-example.md or 100-example.md`);
      return [];
    }
    if (known.has(number)) problems.push(`${name}: duplicate ticket ${number}`);
    known.add(number);
    const text = texts[name] ?? null;
    return [{ name, number, text, body: text === null ? null : ticketBody(text) }];
  }).sort((a, b) => compareIds(a.number, b.number));
  if (!parsed.length) problems.push("no tickets found");
  for (const { name, number, text, body } of parsed) {
    for (const problem of ticketProblems(number, text, body)) problems.push(`${name}: ${problem}`);
  }
  const validated: Ticket[] = [];
  for (const { name, number, text, body } of parsed) {
    if (text === null || body === null) continue;
    const fields: string[] = [];
    const blocked = fieldValue(body, "Blocked by", fields);
    if (blocked === undefined) problems.push(`${name}: missing **Blocked by:** line`);
    const after = fieldValue(body, "Integrate after", fields);
    const blockers = dependencies(name, blocked, "blocker", known, problems);
    const integrateAfter = dependencies(name, after, "integration predecessor", known, problems);
    for (const id of integrateAfter) {
      if (blockers.includes(id)) problems.push(`${name}: duplicate dependency ${id} across both lists`);
    }
    const priority = fieldValue(body, "Priority", fields);
    for (const problem of fields) problems.push(`${name}: ${problem}`);
    if (priority !== undefined && !/^P(?:0|[1-9]\d*)$/.test(priority)) problems.push(`${name}: invalid priority '${priority}'`);
    validated.push({ id: number, name, body, blockers, integrateAfter, priority });
  }
  if (validated.length === parsed.length) checkCycles(validated, problems);
  return { problems, tickets: problems.length ? [] : validated };
}

export type Completion = "completed" | "integrated";

export function readiness(tickets: readonly Ticket[], evidence: ReadonlyMap<string, Completion>) {
  const implement: string[] = [];
  const integrate: string[] = [];
  const ordered = tickets.toSorted((a, b) => {
    if (a.priority === b.priority) return compareIds(a.id, b.id);
    if (!a.priority || !b.priority) return a.priority ? -1 : 1;
    return compareIds(a.priority, b.priority);
  });
  const integrated = (id: string) => evidence.get(id) === "integrated";
  for (const { id, blockers, integrateAfter } of ordered) {
    if (!evidence.has(id) && blockers.every((key) => evidence.has(key))) implement.push(id);
    if (evidence.get(id) === "completed" && blockers.every(integrated) && integrateAfter.every(integrated)) integrate.push(id);
  }
  return { implement, integrate };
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
    if (TICKET_LIKE.test(name)) {
      try {
        const path = join(folder, name);
        texts[name] = statSync(path).isFile() ? decoder.decode(readFileSync(path)).replace(/\r\n?/g, "\n") : null;
      } catch {
        texts[name] = null;
      }
    } else if (name.endsWith(".md")) {
      onSkip?.(name);
    }
  }
  return texts;
}

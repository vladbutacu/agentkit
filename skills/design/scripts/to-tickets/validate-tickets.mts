import { readFileSync } from "node:fs";
import { parseFlatJson, readiness, type Completion, readTicketMarkdown, validateTickets, type Snapshot } from "../../../../src/engineering/ticket-schema.mts";

function isSnapshot(value: unknown): value is Snapshot {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.values(value).every((text) => text === null || typeof text === "string");
}

function main(args: string[]): number {
  if (args.length === 1 && args[0] === "--snapshot") {
    let snapshot: unknown;
    try {
      snapshot = parseFlatJson(readFileSync(0, "utf8"));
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

  if (args[0] === "--ready" && args.length === 2) {
    const { problems, tickets } = validateTickets(readTicketMarkdown(args[1]!));
    if (problems.length) {
      console.error(problems.join("\n"));
      return 1;
    }
    let input: unknown;
    try {
      input = parseFlatJson(readFileSync(0, "utf8"));
    } catch {
      console.error("expected a JSON object of reconciled ticket states");
      return 2;
    }
    if (!isSnapshot(input)) {
      console.error("expected a JSON object of reconciled ticket states");
      return 2;
    }
    const ids = new Set(tickets.map(({ id }) => id));
    const evidence = new Map<string, Completion>();
    for (const [id, state] of Object.entries(input)) {
      if (!ids.has(id) || (state !== "completed" && state !== "integrated")) {
        console.error(`expected a known ticket with completed or integrated evidence: ${id}`);
        return 2;
      }
      evidence.set(id, state);
    }
    console.log(JSON.stringify(readiness(tickets, evidence)));
    return 0;
  }
  const usage = "usage: validate-tickets.mjs [-h] FOLDER";
  if (args.length === 1 && (args[0] === "-h" || args[0] === "--help")) {
    console.log(`${usage}\n\nCheck local tickets against the to-tickets template.`);
    return 0;
  }
  const [folder, extra] = args[0] === "--" ? args.slice(1) : args;
  if (folder === undefined || extra !== undefined || (args[0] !== "--" && folder.startsWith("-"))) {
    console.error(usage);
    return 2;
  }

  const { problems, tickets } = validateTickets(readTicketMarkdown(folder, (name) => console.log(`skipped ${name}`)));
  for (const problem of problems) console.log(problem);
  if (problems.length) return 1;
  console.log(`${tickets.length} ticket(s) OK`);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));

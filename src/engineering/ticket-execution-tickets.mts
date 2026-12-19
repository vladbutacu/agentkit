import { lstatSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { readTicketMarkdown, validateTickets } from "./ticket-schema.mts";

export function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function ticketScope(directory: string) {
  const { tickets, problems } = validateTickets(readTicketMarkdown(directory));
  if (problems.length) throw new Error(`ticket graph is invalid: ${problems.join("; ")}`);
  for (const ticket of tickets) {
    if (!lstatSync(resolve(directory, ticket.name)).isFile()) {
      throw new Error(`${ticket.name}: ticket must be a regular file`);
    }
  }
  const scope = tickets.map((ticket) => {
    // The body already stops before a **Done:** block.
    const approvedText = ticket.body.split("\n")
      .filter((line) => !/^\*\*Status:\*\*/.test(line))
      .map((line) => line.replace(/^([ \t]*[-*+][ \t]+)\[[ xX]\]/, "$1[ ]"))
      .join("\n");
    return { file: ticket.name, text: approvedText };
  });
  return { hash: fingerprint(JSON.stringify(scope)), ids: tickets.map(({ id }) => id) };
}

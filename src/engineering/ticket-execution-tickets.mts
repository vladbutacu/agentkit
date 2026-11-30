import { createHash } from "node:crypto";
import { readTicketMarkdown, validateTickets } from "./ticket-schema.mjs";

export function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type Ticket = { file: string; body: string; blockers: string[] };

export function readTickets(directory: string): { tickets: Ticket[]; problems: string[] } {
  const texts = readTicketMarkdown(directory);
  const { problems, tickets: validated } = validateTickets(texts);
  const tickets = validated.map(({ name, body, blockers }) => ({ file: name, body, blockers }));
  return { tickets, problems };
}

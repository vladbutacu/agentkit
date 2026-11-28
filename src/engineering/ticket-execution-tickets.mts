import { createHash } from "node:crypto";
import { createRequire } from "node:module";

// Keep the validator's CLI main module outside the ticket runner bundle.
const { readFolder, validateTickets } = createRequire(import.meta.url)("../../skills/design/scripts/to-tickets/validate-tickets.mjs") as
  typeof import("../../skills/design/scripts/to-tickets/validate-tickets.mjs");

export function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type Ticket = { file: string; text: string; blockers: string[]; status: "pending" };

export function readTickets(directory: string): { tickets: Record<string, Ticket>; problems: string[]; digest: string } {
  const texts = readFolder(directory);
  const { problems, tickets: validated } = validateTickets(texts);
  const tickets: Record<string, Ticket> = {};
  const payload: string[] = [];
  for (const { name, blockers } of validated) {
    const text = texts[name];
    if (typeof text !== "string") throw new Error("Ticket validator returned unreadable input");
    tickets[name.slice(0, 2)] = { file: name, text, blockers, status: "pending" };
    payload.push(`${name}\0${text}`);
  }
  return { tickets, problems, digest: fingerprint(payload.join("\n")) };
}

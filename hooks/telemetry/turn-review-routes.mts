import type { IncomingMessage } from "node:http";
import { sampleTurn, saveTurnExpectation, revealTurn, assessTurn, turnReviewSummary, resumeTurn, ReviewError } from "./turn-review-store.mts";
import { cohorts } from "./turn-review.mts";

type BodyReader = (request: IncomingMessage, limit?: number) => Promise<unknown>;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const reply = (status: number, body: unknown) => ({ status, body });

export async function turnReviewRoute(request: IncomingMessage, location: URL, origin: string, readBody: BodyReader,
  catalog: readonly string[], directory?: string) {
  const path = location.pathname;
  if (!path.startsWith("/api/turn-review")) return;
  if (request.method === "GET" && path === "/api/turn-review/catalog") return reply(200, catalog);
  if (request.method === "GET" && path === "/api/turn-review/summary") return reply(200, turnReviewSummary(directory));
  if (request.method === "GET" && path === "/api/turn-review/resume") {
    try {
      const result = resumeTurn(location.searchParams.get("id") ?? "", directory);
      return reply(200, {...result, evidence:result.evidence.map(e => ({...e, reference:e.reference && catalog.includes(e.reference) ? e.reference : null})) });
    }
    catch (error) { return reviewFailure(error); }
  }
  if (request.method !== "POST" && request.method !== "PUT") return reply(404, { error: "Review route not found." });
  if (request.headers.origin !== origin) return reply(403, { error: "This request must come from the local dashboard." });
  const body = await readBody(request, 65_536);
  if (!object(body)) return reply(400, { error: "Invalid review request." });
  const exact = (...keys: string[]) => Object.keys(body).every(k => keys.includes(k)) && Object.keys(body).length === keys.length;
  const identity = typeof body.id === "string" && Number.isSafeInteger(body.revision) && Number(body.revision) >= 0;
  try {
    if (path === "/api/turn-review/sample" && request.method === "POST" && exact("cohort") &&
        cohorts.some(c => c === body.cohort)) return reply(200, sampleTurn(body.cohort as typeof cohorts[number], directory));
    if (identity && path === "/api/turn-review/expectation" && request.method === "PUT" && exact("id","revision","expectation"))
      return reply(200, saveTurnExpectation(String(body.id),Number(body.revision),body.expectation,catalog,directory));
    if (identity && path === "/api/turn-review/reveal" && request.method === "POST" && exact("id","revision")) {
      const result = revealTurn(String(body.id),Number(body.revision),directory);
      return reply(200, {...result, evidence: result.evidence.map(e => ({...e, reference: e.reference && catalog.includes(e.reference) ? e.reference : null})) });
    }
    if (identity && path === "/api/turn-review/assessment" && request.method === "PUT" && exact("id","revision","assessment")) {
      if (!object(body.assessment) || body.assessment.reads !== undefined && (!Array.isArray(body.assessment.reads) ||
          body.assessment.reads.some(r => !object(r) || typeof r.reference !== "string" || !catalog.includes(r.reference))))
        return reply(400, { error: "Choose valid review values." });
      return reply(200, assessTurn(String(body.id),Number(body.revision),body.assessment,directory));
    }
    return reply(400, { error: "Invalid review request." });
  } catch (error) { return reviewFailure(error); }
}
function reviewFailure(error: unknown) {
  if (!(error instanceof ReviewError)) throw error;
  const status = { invalid: 400, expired: 410, conflict: 409, missing: 404, blind: 409 }[error.code];
  return reply(status, { error: { invalid: "Choose valid review values.", expired: "This review expired.",
    conflict: "This review changed. Open it again.", missing: "This turn is no longer retained.",
    blind: "Save expectations before revealing activity." }[error.code] });
}

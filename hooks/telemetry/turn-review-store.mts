import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { withReviewStore } from "./store.mts";
import { reviewReadLimit, cohorts, validExpectation, validAssessment, reviewSummaries, reviewReadSummaries, reviewCohorts, type Expectation, type Assessment } from "./turn-review.mts";

type Cohort = typeof cohorts[number];
type Row = { id: string; host: string; session: string; turn_key: string; cohort: Cohort; revision: number;
  expires: number; revealed: number; blind: number; actor_key: string | null; expectation: string | null; assessment: string | null };
type Failure = "invalid" | "expired" | "conflict" | "missing" | "blind";
export class ReviewError extends Error {
  code: Failure;
  constructor(code: Failure) { super(code); this.code = code; }
}
const fail = (code: Failure): never => { throw new ReviewError(code); };
const lifetime = 12 * 60 * 60_000;

function schema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS turn_reviews (
    id TEXT PRIMARY KEY, host TEXT NOT NULL, session TEXT NOT NULL, turn_key TEXT NOT NULL,
    cohort TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL,
    revealed INTEGER NOT NULL DEFAULT 0, blind INTEGER NOT NULL DEFAULT 1, actor_key TEXT,
    expectation TEXT, assessment TEXT, UNIQUE(host,session,turn_key,cohort)
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS expire_turn_review AFTER DELETE ON events
  WHEN OLD.kind='turn' AND OLD.phase='end' AND OLD.attribution='native'
  AND NOT EXISTS (SELECT 1 FROM events WHERE host=OLD.host AND session=OLD.session
    AND turn_key=OLD.turn_key AND kind='turn' AND phase='end' AND attribution='native')
  BEGIN DELETE FROM turn_reviews WHERE host=OLD.host AND session=OLD.session AND turn_key=OLD.turn_key; END;`);
  // A revealed turn must never enter the blind sample again, even if its assessment was interrupted.
  db.prepare("DELETE FROM turn_reviews WHERE expires <= ? AND revealed=0").run(Date.now());
}
function retained(db: DatabaseSync, id: string, revision: number): Row {
  if (!/^[a-f0-9]{64}$/.test(id) || !Number.isSafeInteger(revision) || revision < 0) return fail("invalid");
  const row = db.prepare("SELECT * FROM turn_reviews WHERE id=?").get(id) as Row | undefined;
  if (!row) return fail("missing");
  if (row.expires <= Date.now()) return fail("expired");
  if (row.revision !== revision) return fail("conflict");
  if (!db.prepare(`SELECT 1 FROM events WHERE host=? AND session=? AND turn_key=?
    AND kind='turn' AND phase='end' AND attribution='native' LIMIT 1`).get(row.host,row.session,row.turn_key)) return fail("missing");
  return row;
}
function bounds(db: DatabaseSync, row: Row): { start: number; end: number } | null {
  const events = db.prepare(`SELECT phase,at FROM events WHERE host=? AND session=? AND turn_key=?
    AND kind='turn' AND attribution='native' AND phase IN ('start','end')`).all(row.host,row.session,row.turn_key);
  const starts = events.filter(e => e.phase === "start"), ends = events.filter(e => e.phase === "end");
  if (starts.length !== 1 || ends.length !== 1 || Number(starts[0]!.at) > Number(ends[0]!.at)) return null;
  return {start:Number(starts[0]!.at),end:Number(ends[0]!.at)};
}
function tokenFor(row: Row, key: string) {
  return createHash("sha256").update(JSON.stringify([row.id,key])).digest("hex");
}
function actors(db: DatabaseSync, row: Row): Record<string,string | null> {
  const b = bounds(db,row);
  const parents = b ? db.prepare(`SELECT DISTINCT actor_key FROM events WHERE host=? AND session=? AND turn_key=?
    AND attribution='native' AND role='parent' AND actor_key IS NOT NULL AND at BETWEEN ? AND ?`)
    .all(row.host,row.session,row.turn_key,b.start,b.end) : [];
  return {parent:parents.length === 1 ? String(parents[0]!.actor_key) : null};
}
function blindRow(db: DatabaseSync, row: Row) {
  const end = db.prepare(`SELECT at FROM events WHERE host=? AND session=? AND turn_key=? AND kind='turn'
    AND phase='end' AND attribution='native' ORDER BY at LIMIT 1`).get(row.host,row.session,row.turn_key)!;
  const ordinal = db.prepare(`SELECT count(DISTINCT turn_key) AS n FROM events WHERE host=? AND session=?
    AND kind='turn' AND phase='end' AND attribution='native' AND at<=?`).get(row.host,row.session,end.at!)!;
  return { id: row.id, client: row.host, cohort: row.cohort, localTime: Number(end.at), ordinal: Number(ordinal.n), revision: row.revision };
}
export function sampleTurn(cohort: Cohort, directory?: string) {
  if (!cohorts.includes(cohort)) return fail("invalid");
  return withReviewStore(directory, db => {
    schema(db);
    const candidate = db.prepare(`SELECT e.host,e.session,e.turn_key FROM events e
      WHERE e.kind='turn' AND e.phase='end' AND e.attribution='native' AND e.turn_key IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM turn_reviews r WHERE r.host=e.host AND r.session=e.session
        AND r.turn_key=e.turn_key)
      GROUP BY e.host,e.session,e.turn_key ORDER BY random() LIMIT 1`).get();
    if (!candidate) return null;
    const id = randomBytes(32).toString("hex");
    db.prepare(`INSERT INTO turn_reviews(id,host,session,turn_key,cohort,expires) VALUES (?,?,?,?,?,?)`)
      .run(id,String(candidate.host),String(candidate.session),String(candidate.turn_key),cohort,Date.now()+lifetime);
    return blindRow(db, retained(db,id,0));
  });
}
export function saveTurnExpectation(id: string, revision: number, value: unknown, catalog: readonly string[], directory?: string) {
  if (!validExpectation(value,catalog)) return fail("invalid");
  return withReviewStore(directory, db => {
    schema(db);
    const row = retained(db,id,revision);
    const actorKey = JSON.stringify(actors(db,row));
    db.prepare(`UPDATE turn_reviews SET expectation=?,actor_key=?,assessment=NULL,revision=revision+1,
      blind=CASE WHEN revealed=1 THEN 0 ELSE blind END WHERE id=?`).run(JSON.stringify(value),actorKey,id);
    return { revision: revision+1, blind: !row.revealed && !!row.blind };
  });
}
function evidence(db: DatabaseSync, row: Row) {
  const mapping = actors(db,row);
  if (row.actor_key !== JSON.stringify(mapping)) return fail("conflict");
  const b = bounds(db,row);
  if (!b) return [];
  const events = db.prepare(`SELECT name,read_evidence,plugin_version,actor_key,role,at,attribution FROM events
    WHERE host=? AND session=? AND turn_key=? AND kind='reference-read' AND at BETWEEN ? AND ?
    ORDER BY at,id LIMIT ${reviewReadLimit}`).all(row.host,row.session,row.turn_key,b.start,b.end);
  return events.map(e => ({
    reference: typeof e.name === "string" && /^[a-z-]+\/[a-z0-9/-]+$/.test(e.name) ? e.name : null,
    actor: e.attribution !== "native" || !e.actor_key ? "unknown" :
      e.role === "parent" && e.actor_key === mapping.parent ? "parent" :
      e.role === "subagent" ? tokenFor(row,String(e.actor_key)) : "unknown",
    evidence: ["access","mention","unverified","unresolved"].includes(String(e.read_evidence)) ? String(e.read_evidence) : "unverified",
    version: typeof e.plugin_version === "string" && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(e.plugin_version) ? e.plugin_version : null }));
}
function truncated(db: DatabaseSync, row: Row) {
  return !!db.prepare(`SELECT 1 FROM events WHERE host=? AND session=? AND turn_key=? AND kind='reference-read' LIMIT 1 OFFSET ${reviewReadLimit}`)
    .get(row.host,row.session,row.turn_key);
}
export function revealTurn(id: string, revision: number, directory?: string) {
  return withReviewStore(directory, db => {
    schema(db);
    const row = retained(db,id,revision);
    if (!row.expectation) return fail("blind");
    const result = evidence(db,row);
    const changed = !row.revealed;
    if (changed) db.prepare("UPDATE turn_reviews SET revealed=1,revision=revision+1 WHERE id=?").run(id);
    return { revision: revision + Number(changed), blind: !!row.blind, evidence: result, actorVerified: Object.values(actors(db,row)).some(Boolean), boundaryKnown: !!bounds(db,row), truncated: truncated(db,row),
      expectation: JSON.parse(row.expectation) as Expectation, assessment: row.assessment ? JSON.parse(row.assessment) as Assessment : null };
  });
}
export function assessTurn(id: string, revision: number, value: unknown, directory?: string) {
  return withReviewStore(directory, db => {
    schema(db);
    const row = retained(db,id,revision);
    if (!row.revealed || !row.expectation) return fail("blind");
    const expectation = JSON.parse(row.expectation) as Expectation;
    if (!validAssessment(value,expectation.groups.length)) return fail("invalid");
    const observed = evidence(db,row);
    const mapping = actors(db,row);
    const bound = new Map<string,string>();
    for (const binding of value.bindings ?? []) {
      if (!value.verifiedActors?.includes(binding.actor) || !observed.some(e => e.actor === binding.token)) return fail("invalid");
      bound.set(binding.actor,binding.token);
    }
    const roles = new Map([...bound].map(([role, token]) => [token, role]));
    const accesses = new Map<string, { reference: string; actor: string; repeats: number }>();
    const key = (actor: string, reference: string) => JSON.stringify([actor, reference]);
    for (const event of observed) {
      if (!event.reference || event.evidence !== "access" || (expectation.version && event.version !== expectation.version)) continue;
      const actor = event.actor === "parent" ? "parent" : roles.get(event.actor);
      if (!actor) continue;
      const id = key(actor, event.reference);
      const prior = accesses.get(id);
      if (prior) prior.repeats++;
      else accesses.set(id, { reference: event.reference, actor, repeats: 0 });
    }
    const required = new Set<string>();
    for (const [i, check] of value.checks.entries()) {
      const group = expectation.groups[i]!, role = group.actor ?? expectation.actor;
      const independentlyVerified = value.verifiedActors?.includes(role) && role !== "unknown";
      if (!mapping[role] && check !== "unknown" && !independentlyVerified) return fail("invalid");
      // Only the first matching access discharges an alternative group.
      const match = [...accesses.values()].find(e => e.actor === role && group.refs.includes(e.reference));
      if (check === "observed") {
        if (match) required.add(key(role, match.reference));
        else if (!value.defects?.includes(i)) return fail("invalid");
      }
      if (check === "missing" && (!value.complete?.includes(i) || match)) return fail("invalid");
      if (check === "reuse" && !value.reused?.includes(i)) return fail("invalid");
    }
    const judgments = new Map<string, "required" | "helpful" | "optional" | "unnecessary">();
    for (const id of required) judgments.set(id, "required");
    for (const read of value.reads ?? []) {
      const id = key(read.actor, read.reference);
      if (!accesses.has(id) || required.has(id) ||
          (read.judgment === "unnecessary" && expectation.optional.includes(read.reference))) return fail("invalid");
      judgments.set(id, read.judgment);
    }
    const readCounts = [...judgments].map(([id, judgment]) => ({ ...accesses.get(id)!, judgment }));
    db.prepare("UPDATE turn_reviews SET assessment=?,revision=revision+1 WHERE id=?").run(JSON.stringify({...value,readCounts}),id);
    return { revision: revision+1 };
  });
}
export function turnReviewSummary(directory?: string) {
  return withReviewStore(directory, db => {
    schema(db);
    const rows = db.prepare("SELECT * FROM turn_reviews WHERE assessment IS NOT NULL AND revealed=1 AND blind=1").all() as Row[];
    const data = rows.map(r => ({ id:r.id,client:r.host,cohort:r.cohort,expectation:JSON.parse(r.expectation!) as Expectation,
      assessment:JSON.parse(r.assessment!) }));
    const excluded = db.prepare("SELECT count(*) AS n FROM turn_reviews WHERE assessment IS NOT NULL AND blind=0").get();
    const pending = (db.prepare("SELECT * FROM turn_reviews WHERE assessment IS NULL ORDER BY expires,id").all() as Row[])
      .map(row => ({ ...blindRow(db,row), phase: row.revealed ? "assessment" as const :
        row.expectation ? "reveal" as const : "expectation" as const, expired: row.expires <= Date.now() }));
    return { references:reviewSummaries(data), reads:reviewReadSummaries(data), cohorts:reviewCohorts(data),
      excluded:Number(excluded!.n), pending };
  });
}
export function resumeTurn(id: string, directory?: string) {
  return withReviewStore(directory, db => {
    schema(db);
    if (!/^[a-f0-9]{64}$/.test(id)) return fail("invalid");
    const row = db.prepare("SELECT * FROM turn_reviews WHERE id=?").get(id) as Row | undefined;
    if (!row) return fail("missing");
    const available = !!db.prepare(`SELECT 1 FROM events WHERE host=? AND session=? AND turn_key=?
      AND kind='turn' AND phase='end' AND attribution='native'`).get(row.host,row.session,row.turn_key);
    if (!available) return fail("missing");
    return { ...blindRow(db,row), blind: !!row.blind, revealed: !!row.revealed, expired: row.expires <= Date.now(),
      expectation: row.expectation ? JSON.parse(row.expectation) as Expectation : null,
      assessment: row.assessment ? JSON.parse(row.assessment) as Assessment : null,
      ...(row.revealed ? {boundaryKnown:!!bounds(db,row),truncated:truncated(db,row)} : {}), evidence: row.revealed && row.expectation ? evidence(db,row) : [] };
  });
}

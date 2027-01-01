export const reviewReadLimit = 200;
export const cohorts = ["random", "targeted"] as const;
export const reviewActors = ["parent", ...Array.from({length: 64}, (_,i) => `subagent-${i+1}`), "unknown"];
export const duties = ["written", "intended", "pending"] as const;
export const checks = ["observed", "reuse", "missing", "unknown"] as const;
export const causes = ["skipped", "trigger", "link", "ignored", "unknown"] as const;
export const outcomes = ["passed", "failed", "unclear"] as const;
export const usefulness = ["helpful", "neutral", "harmful", "unknown"] as const;
export type Expectation = {
  certainty: "known" | "uncertain";
  actor: typeof reviewActors[number];
  version: string | null;
  groups: { duty: typeof duties[number]; refs: string[]; entry?: string; actor?: typeof reviewActors[number] }[];
  optional: string[];
};
export type Assessment = {
  checks: (typeof checks[number])[];
  cause: typeof causes[number];
  outcome: typeof outcomes[number];
  usefulness: typeof usefulness[number];
  defects?: number[];
  verifiedActors?: string[];
  bindings?: { actor: string; token: string }[];
  complete?: number[];
  reused?: number[];
  readCounts?: { reference: string; actor: string; judgment: "required" | "helpful" | "unnecessary" | "optional"; repeats: number }[];
  groupCauses?: (typeof causes[number])[];
  reads?: { reference: string; actor: typeof reviewActors[number]; judgment: "helpful" | "unnecessary" | "optional" }[];
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const member = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && list.includes(v as T);
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
export function validExpectation(v: unknown, catalog: readonly string[]): v is Expectation {
  const ref = (r: unknown): r is string => typeof r === "string" && catalog.includes(r);
  const refs = (r: unknown): r is string[] => Array.isArray(r) && r.length <= 16 && r.every(ref) && new Set(r).size === r.length;
  if (!record(v) || !keys(v, ["certainty","actor","version","groups","optional"]) ||
      !member(["known","uncertain"], v.certainty) || !member(reviewActors, v.actor) ||
      !(v.version === null || typeof v.version === "string" && /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:[-+][\w.-]{1,32})?$/.test(v.version)) ||
      !Array.isArray(v.groups) || v.groups.length > 16 || !refs(v.optional)) return false;
  const used = new Set<string>();
  for (const g of v.groups) {
    if (!record(g) || !keys(g, ["duty","refs","entry","actor"]) || !member(duties,g.duty) || !refs(g.refs) || !g.refs.length ||
        (g.duty !== "written" && !ref(g.entry)) || (g.entry !== undefined && !ref(g.entry)) || (g.actor !== undefined && !member(reviewActors,g.actor))) return false;
    for (const r of g.refs) { const k = JSON.stringify([g.actor ?? v.actor,r]); if (used.has(k)) return false; used.add(k); }
  }
  return !v.optional.some(r => v.groups instanceof Array && v.groups.some(g => g.refs.includes(r))) && (v.certainty === "known" || !v.groups.length);
}
export function validAssessment(v: unknown, n: number): v is Assessment {
  return record(v) && keys(v, ["checks","cause","outcome","usefulness","defects","groupCauses","reads","verifiedActors","complete","reused","bindings"]) &&
    Array.isArray(v.checks) && v.checks.length === n && v.checks.every(c => member(checks,c)) &&
    member(causes,v.cause) && member(outcomes,v.outcome) && member(usefulness,v.usefulness) &&
    (v.bindings === undefined || Array.isArray(v.bindings) && v.bindings.length <= 64 &&
      v.bindings.every(b => record(b) && keys(b,["actor","token"]) && typeof b.actor === "string" &&
        /^subagent-\d{1,2}$/.test(b.actor) && member(reviewActors,b.actor) && typeof b.token === "string" && /^[a-f0-9]{64}$/.test(b.token)) &&
      new Set(v.bindings.map(b => b.actor)).size === v.bindings.length && new Set(v.bindings.map(b => b.token)).size === v.bindings.length) &&
    (v.verifiedActors === undefined || Array.isArray(v.verifiedActors) && v.verifiedActors.length < reviewActors.length && new Set(v.verifiedActors).size === v.verifiedActors.length &&
      v.verifiedActors.every(a => member(reviewActors,a) && a !== "unknown")) &&
    [v.complete, v.reused].every(a => a === undefined || Array.isArray(a) && new Set(a).size === a.length &&
      a.every(i => Number.isSafeInteger(i) && i >= 0 && i < n)) &&
    (v.groupCauses === undefined || Array.isArray(v.groupCauses) && v.groupCauses.length === n && v.groupCauses.every(c => member(causes,c))) &&
    (v.reads === undefined || Array.isArray(v.reads) && v.reads.length <= reviewReadLimit && v.reads.every(r => record(r) &&
      keys(r,["reference","actor","judgment"]) && typeof r.reference === "string" && member(reviewActors,r.actor) &&
      member(["helpful","unnecessary","optional"],r.judgment)) &&
      new Set(v.reads.map(r => JSON.stringify([r.actor,r.reference]))).size === v.reads.length) &&
    (v.defects === undefined || Array.isArray(v.defects) && new Set(v.defects).size === v.defects.length &&
      v.defects.every(i => Number.isSafeInteger(i) && i >= 0 && i < n && v.checks instanceof Array &&
        (v.checks[i] === "observed" || v.checks[i] === "reuse")));
}
export function reviewScore(values: readonly typeof checks[number][]) {
  const found = values.filter(v => v === "observed" || v === "reuse").length;
  const missing = values.filter(v => v === "missing").length;
  const unknown = values.filter(v => v === "unknown").length;
  const total = found + missing + unknown;
  return { found, missing, unknown, resolved: found + missing ? found / (found + missing) : null,
    min: total ? found / total : null, max: total ? (found + unknown) / total : null };
}
type ReviewRow = { id: string; client: string; cohort: typeof cohorts[number]; expectation: Expectation; assessment: Assessment & {readCounts: NonNullable<Assessment["readCounts"]>} };
const roleOf = (actor: string) => actor.startsWith("subagent-") ? "subagent" : actor;
export function reviewSummaries(rows: readonly ReviewRow[]) {
  const groups = new Map<string, { reference: string; alternatives: string[]; entry: string; duty: string; cohort: string;
    client:string; role:string; version: string | null; turns: string[]; values: typeof checks[number][];
    causeTurns: Record<string,string[]>; defects:number; outcomes: Record<string,number>; usefulness: Record<string,number> }>();
  const increment = (map: Record<string,number>, key: string) => { map[key] = (map[key] ?? 0) + 1; };
  for (const row of rows) row.expectation.groups.forEach((g, i) => {
    const value = row.assessment.checks[i]!;
    const refs = [...g.refs].sort(), reference = refs[0]!, entry = g.entry ?? reference, role = roleOf(g.actor ?? row.expectation.actor);
    const key = JSON.stringify([refs,entry,g.duty,row.client,role,row.cohort,row.expectation.version]);
    const item = groups.get(key) ?? { reference, alternatives: refs.slice(1), entry, duty:g.duty, cohort:row.cohort,
      client:row.client,role,version:row.expectation.version,turns:[],values:[],causeTurns:{},defects:0,outcomes:{},usefulness:{} };
    item.turns.push(row.id); item.values.push(value);
    if (value === "missing") {
      const cause = row.assessment.groupCauses?.[i] ?? row.assessment.cause;
      (item.causeTurns[cause] ??= []).push(row.id);
    }
    if (row.assessment.defects?.includes(i)) item.defects++;
    increment(item.outcomes,row.assessment.outcome); increment(item.usefulness,row.assessment.usefulness);
    groups.set(key,item);
  });
  return [...groups.values()].map(({values,...row}) => ({...row, score: reviewScore(values),
    fresh: values.filter(v => v === "observed").length, reuse: values.filter(v => v === "reuse").length }));
}
export function reviewReadSummaries(rows: readonly ReviewRow[]) {
  const groups = new Map<string, { reference: string; cohort: string; client:string; role:string; version: string | null;
    required: number; helpful: number; unnecessary: number; optional: number; repeats: number }>();
  for (const row of rows) for (const read of row.assessment.readCounts) {
    const key = JSON.stringify([read.reference,row.client,roleOf(read.actor),row.cohort,row.expectation.version]);
    const item = groups.get(key) ?? {reference:read.reference,client:row.client,role:roleOf(read.actor),cohort:row.cohort,version:row.expectation.version,
      required:0,helpful:0,unnecessary:0,optional:0,repeats:0};
    item[read.judgment]++; item.repeats += read.repeats; groups.set(key,item);
  }
  return [...groups.values()].map(item => ({...item, unnecessaryRate: item.required + item.helpful + item.unnecessary
    ? item.unnecessary / (item.required + item.helpful + item.unnecessary) : null}));
}
export function reviewCohorts(rows: readonly ReviewRow[]) {
  const groups = new Map<string, { cohort: string; client: string; role: string; version: string | null;
    duty: string; values: typeof checks[number][]; tasks: number; turns: string[] }>();
  for (const { id, cohort, client, expectation, assessment } of rows) {
    const { version, actor, certainty } = expectation;
    const add = (duty: string, role: string, result?: typeof checks[number]) => {
      const key = JSON.stringify([cohort, client, version, duty, role]);
      const item = groups.get(key) ?? { cohort, client, version, duty, role, values: [], tasks: 0, turns: [] };
      if (item.turns.at(-1) !== id) {
        item.tasks++;
        item.turns.push(id);
      }
      if (result) item.values.push(result);
      groups.set(key, item);
    };
    if (!expectation.groups.length) add(certainty === "uncertain" ? "uncertain" : "none", roleOf(actor));
    expectation.groups.forEach((g, i) => {
      const role = roleOf(g.actor ?? actor);
      add(g.duty, role, assessment.checks[i]);
      if (g.duty !== "pending") add("task-need", role, assessment.checks[i]);
    });
  }
  return [...groups.values()].map(({ values, ...row }) => ({ ...row, score: reviewScore(values) }));
}

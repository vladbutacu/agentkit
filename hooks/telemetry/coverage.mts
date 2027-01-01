import { type Coverage, type CoverageCounts, type CoverageRatio, type TelemetryEvent } from "./contracts.mts";

type Scope = { host: TelemetryEvent["host"]; session: string; turnKey: string };
const key = (...parts: string[]) => JSON.stringify(parts);
const ratio = (): CoverageRatio => ({ matched: 0, total: 0 });
const empty = (): CoverageCounts => ({
  session: ratio(), turn: ratio(), historical: ratio(),
  reads: { direct: 0, earlier: 0, unmatched: 0, unknown: 0, unverified: 0, unresolved: 0 },
  excluded: { incomplete: 0, inferred: 0, unknown: 0 },
});
const scopeKey = (e: TelemetryEvent) => e.turnKey && key(e.host, e.session, e.turnKey);
const actorKey = (e: TelemetryEvent) => e.attribution === "native" && e.turnKey && e.actorKey &&
  (e.role === "parent" || e.role === "subagent") ? key(e.host, e.session, e.turnKey, e.actorKey) : undefined;
const sessionKey = (e: TelemetryEvent, skill: string) => key(e.host, e.session, skill);
export const isRecordedRead = (e: TelemetryEvent) => !!e.name && (!e.readEvidence || e.readEvidence === "access" || e.readEvidence === "mention");
const skillOf = (e: TelemetryEvent) => e.kind === "reference-read" ? e.name?.split("/", 1)[0] : e.name;
const activation = (e: TelemetryEvent) => e.kind === "skill" && e.phase === "start" && !!e.name;

// Keep only the events needed to join activity. The caller supplies retained evidence for boundary turns in one batch.
export class CoverageActivity {
  private events: TelemetryEvent[] = [];
  private since: number | undefined;
  private until: number | undefined;
  private skill: string | undefined;
  constructor(since: number | undefined, until: number | undefined, skill?: string) {
    this.since = since; this.until = until; this.skill = skill;
  }
  add(e: TelemetryEvent) {
    if (e.kind !== "turn" && e.kind !== "reference-read" && !activation(e)) return;
    if (e.kind !== "turn" && this.skill && skillOf(e) !== this.skill) return;
    this.events.push(e);
  }
  boundaryScopes(): Scope[] {
    if (this.since === undefined) return [];
    const scopes = new Map<string, Scope>();
    const starts = new Set(this.events.filter(e => e.kind === "turn" && e.phase === "start" &&
      e.attribution === "native" && e.turnKey).map(e => scopeKey(e)!));
    for (const e of this.events) {
      if (e.kind === "turn" && e.phase === "end" && e.turnKey && !starts.has(scopeKey(e)!) && e.at >= this.since && e.at < (this.until ?? Infinity)) {
        scopes.set(scopeKey(e)!, { host: e.host, session: e.session, turnKey: e.turnKey });
      }
    }
    return [...scopes.values()];
  }
  finish(bucketFor: (at: number) => { routeStarts: number; routed: number; coverage?: { session: CoverageRatio; turn: CoverageRatio } } | undefined): Coverage {
    const total = empty();
    const skills = new Map<string, CoverageCounts>(), roles = new Map<string, CoverageCounts>(), versions = new Map<string, CoverageCounts>();
    const row = (map: Map<string, CoverageCounts>, id: string) => {
      let r = map.get(id); if (!r) { r = empty(); map.set(id, r); } return r;
    };
    const inRange = (e: TelemetryEvent) => e.at >= (this.since ?? 0) && e.at < (this.until ?? Infinity);
    const groups = (e: TelemetryEvent, skill: string) => [total, row(skills, skill), row(roles, e.role ?? "unknown"), row(versions, e.pluginVersion ?? "unknown")];
    const bounds = new Map<string, { start?: number; end?: number; ambiguous?: boolean }>();
    for (const e of this.events) {
      if (e.kind !== "turn" || e.attribution !== "native" || !e.turnKey || !e.phase) continue;
      const k = scopeKey(e)!;
      const b = bounds.get(k) ?? {};
      if (b[e.phase] !== undefined && b[e.phase] !== e.at) b.ambiguous = true;
      b[e.phase] = e.at; bounds.set(k, b);
    }
    const eligible = (e: TelemetryEvent) => {
      const b = e.turnKey ? bounds.get(scopeKey(e)!) : undefined;
      return !!actorKey(e) && !!b && !b.ambiguous && b.start !== undefined && b.end !== undefined &&
        b.start <= e.at && e.at <= b.end && b.end >= (this.since ?? 0) && b.end < (this.until ?? Infinity);
    };
    const sessionReads = new Set<string>(), exactReads = new Set<string>(), exactCalls = new Set<string>();
    const bucketSessions = new Map<NonNullable<ReturnType<typeof bucketFor>>, { calls: Set<string>; reads: Set<string> }>();
    const bucketSession = (e: TelemetryEvent) => {
      const bucket = bucketFor(e.at);
      if (!bucket) return;
      let activity = bucketSessions.get(bucket);
      if (!activity) { activity = { calls: new Set(), reads: new Set() }; bucketSessions.set(bucket, activity); }
      return activity;
    };
    const sessionCalls = new Map<string, TelemetryEvent[]>(), calls = new Map<string, TelemetryEvent>();
    const lastCall = new Map<string, number>();
    const versionReads = new Set<string>(), roleReads = new Set<string>();
    const cohortCalls = new Map<string, CoverageCounts>();
    const cohortReads = new Set<string>();
    const cohortKey = (e: TelemetryEvent, skill: string, dimension: string, id: string) => key(e.host, e.session, skill, dimension, id);
    const actorSession = (e: TelemetryEvent, skill: string) => key(e.host, e.session, e.actorKey!, skill);
    for (const e of this.events) {
      const skill = skillOf(e);
      if (!skill) continue;
      if (e.kind === "reference-read" && isRecordedRead(e)) {
        if (inRange(e)) {
          sessionReads.add(sessionKey(e, skill));
          bucketSession(e)?.reads.add(sessionKey(e, skill));
          cohortReads.add(cohortKey(e, skill, "role", e.role ?? "unknown"));
          cohortReads.add(cohortKey(e, skill, "version", e.pluginVersion ?? "unknown"));
        }
        if (eligible(e)) {
          const k = key(actorKey(e)!, skill);
          exactReads.add(k);
          versionReads.add(key(k, e.pluginVersion ?? "unknown"));
          roleReads.add(key(k, e.role!));
        }
      }
      if (!activation(e)) continue;
      if (inRange(e)) {
        const sk = sessionKey(e, skill);
        bucketSession(e)?.calls.add(sk);
        const list = sessionCalls.get(sk) ?? []; list.push(e); sessionCalls.set(sk, list);
        for (const [dimension, id, map] of [["role", e.role ?? "unknown", roles], ["version", e.pluginVersion ?? "unknown", versions]] as const) {
          cohortCalls.set(cohortKey(e, skill, dimension, id), row(map, id));
        }
      }
      if (eligible(e)) {
        calls.set(key(actorKey(e)!, skill), e);
        const ak = actorSession(e, skill);
        lastCall.set(ak, Math.max(lastCall.get(ak) ?? 0, e.at));
      }
    }
    for (const [sk, list] of sessionCalls) {
      const first = list.reduce((a, b) => a.at <= b.at ? a : b);
      const skill = skillOf(first)!;
      const matched = Number(sessionReads.has(sk));
      for (const r of [total, row(skills, skill)]) { r.session.total++; r.session.matched += matched; }
      for (const e of list) {
        const historical = bucketFor(e.at);
        if (historical) { historical.routeStarts++; historical.routed += matched; }
        for (const r of [total, row(skills, skill)]) { r.historical.total++; r.historical.matched += matched; }
        for (const [dimension, id, map] of [["role", e.role ?? "unknown", roles], ["version", e.pluginVersion ?? "unknown", versions]] as const) {
          const r = row(map, id); r.historical.total++; r.historical.matched += Number(cohortReads.has(cohortKey(e, skill, dimension, id)));
        }
      }

    }
    for (const [bucket, activity] of bucketSessions) {
      if (!activity.calls.size) continue;
      bucket.coverage ??= { session: ratio(), turn: ratio() };
      bucket.coverage.session.total += activity.calls.size;
      for (const call of activity.calls) if (activity.reads.has(call)) bucket.coverage.session.matched++;
    }
    for (const [ck, r] of cohortCalls) {
      r.session.total++; r.session.matched += Number(cohortReads.has(ck));
    }
    for (const [k, e] of calls) {
      exactCalls.add(k);
      const skill = skillOf(e)!;
      const matched = Number(exactReads.has(k));
      for (const r of [total, row(skills, skill)]) { r.turn.total++; r.turn.matched += matched; }
      const role = row(roles, e.role!), version = row(versions, e.pluginVersion ?? "unknown");
      role.turn.total++; role.turn.matched += Number(roleReads.has(key(k, e.role!)));
      version.turn.total++; version.turn.matched += Number(versionReads.has(key(k, e.pluginVersion ?? "unknown")));
      const end = bounds.get(scopeKey(e)!)!.end!;
      const bucket = bucketFor(end);
      if (bucket) { bucket.coverage ??= { session: ratio(), turn: ratio() }; bucket.coverage.turn.total++; bucket.coverage.turn.matched += matched; }
    }
    for (const e of this.events) {
      if (!inRange(e) && !(e.kind === "reference-read" && eligible(e))) continue;
      const skill = skillOf(e);
      if (!skill) {
        if (e.kind === "reference-read" && e.readEvidence === "unresolved") total.reads.unresolved++;
        continue;
      }
      if (activation(e) && !eligible(e)) {
        const reason = e.attribution === "inferred" ? "inferred" : actorKey(e) ? "incomplete" : "unknown";
        for (const r of groups(e, skill)) r.excluded[reason]++;
      }
      if (e.kind !== "reference-read") continue;
      const rs = groups(e, skill);
      if (e.readEvidence === "unverified" || e.readEvidence === "unresolved") {
        for (const r of rs) r.reads[e.readEvidence]++;
      } else if (!actorKey(e) || !eligible(e)) {
        for (const r of rs) r.reads.unknown++;
      } else if (!exactCalls.has(key(actorKey(e)!, skill))) {
        const later = (lastCall.get(actorSession(e, skill)) ?? 0) > e.at;
        for (const r of rs) { r.reads.direct++; r.reads[later ? "earlier" : "unmatched"]++; }
      }
    }
    const rows = (map: Map<string, CoverageCounts>) => [...map].sort(([a], [b]) => a.localeCompare(b)).map(([id, r]) => ({ id, ...r }));
    return { ...total, skills: rows(skills), roles: rows(roles), versions: rows(versions) };
  }
}

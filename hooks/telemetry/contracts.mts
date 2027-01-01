export const skillNames = ["audit", "capabilities", "design", "engineering", "frontend", "inquiry", "game-development", "repo-ops", "vault", "writing"] as const;
export const hosts = ["claude", "codex", "cursor", "kiro", "crew", "pi", "opencode", "kilo", "vibe", "freehand"] as const;
export const kinds = ["session", "turn", "skill", "skill-access", "command", "tool", "subagent", "reference-read", "subagent-reference", "plugin-version"] as const;
export const phases = ["start", "end"] as const;
export const outcomes = ["success", "failure"] as const;
export const origins = ["manual", "agent"] as const;

export const roles = ["parent", "subagent", "unknown"] as const;
export const attributions = ["native", "inferred", "unknown"] as const;
export const readEvidenceKinds = ["access", "mention", "unverified", "unresolved"] as const;
export type EventContext = {
  turnKey?: string;
  actorKey?: string;
  role?: typeof roles[number];
  attribution?: typeof attributions[number];
  readEvidence?: typeof readEvidenceKinds[number];
  pluginVersion?: string;
};

export type Host = typeof hosts[number];
export type TelemetryEvent = EventContext & {
  at: number;
  host: Host;
  session: string;
  kind: typeof kinds[number];
  name?: string;
  phase?: typeof phases[number];
  key?: string;
  outcome?: typeof outcomes[number];
  origin?: typeof origins[number];
  durationMs?: number;
  tokens?: number;
};

export type DashboardEvent = Pick<TelemetryEvent, "at" | "kind"> &
  Partial<Pick<TelemetryEvent, "name" | "phase" | "outcome" | "origin" | "durationMs" | "tokens" | "turnKey" | "actorKey" | "role" | "attribution" | "readEvidence" | "pluginVersion">>;
export type SkillOrigins = { manual: number; agent: number; unknown: number };
export type Action = { kind: TelemetryEvent["kind"]; name: string; count: number; origins?: SkillOrigins };
export type SessionReview = { reason: "skill-expected" | "unnecessary" | "unobservable" | "uncertain"; skill: string | null };
export function isSessionReview(value: unknown): value is SessionReview {
  return object(value) && (value.reason === "skill-expected"
    ? typeof value.skill === "string" && skillNames.some(name => name === value.skill)
    : (value.reason === "unnecessary" || value.reason === "unobservable" || value.reason === "uncertain") && value.skill === null);
}
export type SessionSummary = { calls: number; reads: number; tools: number; review?: SessionReview; host: Host; session: string; first: number; last: number; turns: number; actions: number; medianTurnMs: number | null };
export type CoverageRatio = { matched: number; total: number };
export type CoverageCounts = {
  session: CoverageRatio; turn: CoverageRatio; historical: CoverageRatio;
  reads: { direct: number; earlier: number; unmatched: number; unknown: number; unverified: number; unresolved: number };
  excluded: { incomplete: number; inferred: number; unknown: number };
};
export type Coverage = CoverageCounts & {
  skills: (CoverageCounts & { id: string })[];
  roles: (CoverageCounts & { id: string })[];
  versions: (CoverageCounts & { id: string })[];
};
export type ActivityBucket = { coverage?: { session: CoverageRatio; turn: CoverageRatio }; at: number; count: number; sessions: number; invokingSessions: number; calls: number; reads: number; hostSessions: Record<Host, number>; routeStarts: number; routed: number };

export type DelegationWeek = {
  at: number; partial: boolean; sessions: number; replySessions: number; attempts: number; failures: number;
  incomplete: number; unlinked: number; medianMs: number | null;
};
export function formatPiRate(replies: number, sessions: number): string {
  if (!sessions) return "Unavailable";
  const percent = 100 * replies / sessions;
  if (percent > 0 && percent < 0.01) return "<0.01%";
  return `${Number(percent.toFixed(2))}%`;
}
export type OverviewResponse = {
  delegationWeeks?: DelegationWeek[];
  delegationModels?: { delegate: "pi" | "native"; requested: string | null; observed: string | null; count: number;
    successes: number; failures: number; endedUnknown: number; incomplete: number; medianMs: number | null; historical?: true }[];
  partialHistory?: boolean;
  availableClients: Host[];
  sessionHosts: Record<Host, number>;
  coverage: Coverage;
  routing: { skill: string; invocations: number; followed: number }[];
  references: { id: string; count: number }[];
  subagentReads: { id: string; count: number }[];
  versions: { id: string; count: number }[];
  assessments: { reviewed: number; expected: Record<string, number>; unnecessary: number; unobservable: number; uncertain: number };
  workEvidence: { readsOnly: number; noEvidence: number };
  counts: { sessions: number; skills: number; commands: number; subagents: number };
  skillOrigins: SkillOrigins;
  reportsAgentSelections: boolean;
  performance: {
    turns: number; timedTurns: number; tools: number; failures: number; knownToolOutcomes: number;
    tokens: number | null; tokenSamples: number; medianTurnMs: number | null;
  };
  invokingSessions: number;
  series: ActivityBucket[];
  heatmap: { at: number; bands: [number, number, number, number, number, number] }[];
  heatmapIntervalMs: number;
  intervalDays: number;
  /** Width of each series bucket: one hour for a single day, otherwise `intervalDays` days. */
  seriesIntervalMs: number;
  page: number;
  pageSize: number;
  hasOlder: boolean;
  hasNewer: boolean;
  sessions: SessionSummary[];
  actions: Action[];
};
export type SessionResponse = { events: DashboardEvent[]; page: number; pageSize: number; hasOlder: boolean; hasNewer: boolean };
export type RetentionSettings = { retentionDays: number | null };

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function number(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isNonnegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

export function isTelemetryTimestamp(value: unknown): value is number {
  return isNonnegativeSafeInteger(value) && value <= 8_640_000_000_000_000;
}

function safeInteger(value: unknown, minimum = 0): value is number {
  return isNonnegativeSafeInteger(value) && value >= minimum;
}

function oneOf(values: readonly string[], value: unknown): boolean {
  return typeof value === "string" && values.includes(value);
}

function validOrigins(value: unknown): value is SkillOrigins {
  return object(value) && ["manual", "agent", "unknown"].every((key) => safeInteger(value[key]));
}

export function isTelemetryHost(value: unknown): value is Host {
  return oneOf(hosts, value);
}

export function isRetentionSettings(value: unknown): value is RetentionSettings {
  return object(value) && isRetentionDays(value.retentionDays);
}

export function isRetentionDays(value: unknown): value is number | null {
  return value === null || safeInteger(value, 1);
}

function validRatio(value: unknown): value is CoverageRatio {
  return object(value) && safeInteger(value.matched) && safeInteger(value.total) && value.matched <= value.total;
}

function validCoverage(value: unknown): value is CoverageCounts {
  return object(value) && [value.session, value.turn, value.historical].every(validRatio) &&
    object(value.reads) && ["direct", "earlier", "unmatched", "unknown", "unverified", "unresolved"].every(key => safeInteger((value.reads as Record<string, unknown>)[key])) &&
    object(value.excluded) && ["incomplete", "inferred", "unknown"].every(key => safeInteger((value.excluded as Record<string, unknown>)[key]));
}

function validCoverageRows(value: unknown): boolean {
  return Array.isArray(value) && value.every(row => object(row) && typeof row.id === "string" && validCoverage(row));
}

export function isOverviewResponse(value: unknown): value is OverviewResponse {
  if (!object(value)) return false;
  if (value.delegationModels !== undefined && (!Array.isArray(value.delegationModels) ||
      !value.delegationModels.every(row => object(row) && (row.delegate === "pi" || row.delegate === "native") &&
        (row.historical === undefined || row.historical === true && row.delegate === "native") &&
        (row.requested === null || typeof row.requested === "string") &&
        (row.observed === null || typeof row.observed === "string") &&
        ["count", "successes", "failures", "endedUnknown", "incomplete"].every(key => safeInteger(row[key])) &&
        (row.medianMs === null || number(row.medianMs) && row.medianMs >= 0)))) return false;
  if (value.delegationWeeks !== undefined && (!Array.isArray(value.delegationWeeks) ||
      !value.delegationWeeks.every(row => object(row) && isTelemetryTimestamp(row.at) && typeof row.partial === "boolean" &&
        ["sessions", "replySessions", "attempts", "failures", "incomplete", "unlinked"].every(key => safeInteger(row[key])) &&
        Number(row.replySessions) <= Number(row.sessions) && (row.medianMs === null || number(row.medianMs) && row.medianMs >= 0)))) return false;
  if (!object(value.coverage) || ![value.coverage.skills, value.coverage.roles, value.coverage.versions].every(validCoverageRows) || !validCoverage(value.coverage)) return false;
  const counts = value.counts;
  const performance = value.performance;
  if (value.partialHistory !== undefined && typeof value.partialHistory !== "boolean") return false;
  if (!Array.isArray(value.availableClients) || !value.availableClients.every(isTelemetryHost)) return false;
  if (!object(value.sessionHosts) || !Object.values(value.sessionHosts).every(n => safeInteger(n))) return false;
  if (!Array.isArray(value.routing) || !value.routing.every(row => object(row) && typeof row.skill === "string" &&
      safeInteger(row.invocations) && safeInteger(row.followed) && row.followed <= row.invocations)) return false;
  for (const list of [value.references, value.subagentReads, value.versions]) {
    if (!Array.isArray(list) || !list.every(row => object(row) && typeof row.id === "string" && safeInteger(row.count))) return false;
  }
  if (!object(value.assessments) || !object(value.assessments.expected) || !Object.values(value.assessments.expected).every(n => safeInteger(n)) ||
      ![value.assessments.reviewed, value.assessments.unnecessary, value.assessments.unobservable, value.assessments.uncertain].every(n => safeInteger(n))) return false;
  if (!object(value.workEvidence) || !safeInteger(value.workEvidence.readsOnly) || !safeInteger(value.workEvidence.noEvidence) || !object(counts) || !["sessions", "skills", "commands", "subagents"].every((key) => safeInteger(counts[key])) ||
      !validOrigins(value.skillOrigins) || typeof value.reportsAgentSelections !== "boolean" ||
      !object(performance) || !["turns", "timedTurns", "tools", "failures", "knownToolOutcomes", "tokenSamples"]
        .every((key) => safeInteger(performance[key])) || !(performance.tokens === null || safeInteger(performance.tokens)) ||
      !(performance.medianTurnMs === null || (number(performance.medianTurnMs) && performance.medianTurnMs >= 0)) ||
      !safeInteger(value.invokingSessions) || value.invokingSessions > Number(counts.sessions) ||
      !Array.isArray(value.series) || value.series.length > 30 || !value.series.every((point) => object(point) && isTelemetryTimestamp(point.at) &&
        (point.coverage === undefined || object(point.coverage) && validRatio(point.coverage.session) && validRatio(point.coverage.turn)) &&
        [point.count, point.sessions, point.invokingSessions, point.calls, point.reads, point.routeStarts, point.routed].every(n => safeInteger(n)) &&
        object(point.hostSessions) && Object.values(point.hostSessions).every(n => safeInteger(n)) &&
        Number(point.invokingSessions) <= Number(point.sessions)) ||
      !Array.isArray(value.heatmap) || value.heatmap.length > 30 ||
      !safeInteger(value.heatmapIntervalMs, 1) ||
      (value.heatmap.length > 0 && value.series.length > 0 &&
        value.heatmap[0]?.at !== (value.series as { at: number }[])[0]?.at) ||
      !value.heatmap.every((point, index) => object(point) && isTelemetryTimestamp(point.at) &&
        (index === 0 || point.at - (value.heatmap as { at: number }[])[index - 1]!.at === value.heatmapIntervalMs) &&
        Array.isArray(point.bands) && point.bands.length === 6 && point.bands.every((count) => safeInteger(count))) ||
      !Array.isArray(value.sessions) || !value.sessions.every((session) => object(session) && isTelemetryHost(session.host) &&
        typeof session.session === "string" && isTelemetryTimestamp(session.first) && isTelemetryTimestamp(session.last) &&
        safeInteger(session.calls) && safeInteger(session.reads) && safeInteger(session.tools) && (session.review === undefined || isSessionReview(session.review)) && safeInteger(session.turns) && safeInteger(session.actions) &&
        (session.medianTurnMs === null || (number(session.medianTurnMs) && session.medianTurnMs >= 0))) || !Array.isArray(value.actions) ||
      !value.actions.every((action) => object(action) && oneOf(kinds, action.kind) && typeof action.name === "string" &&
        safeInteger(action.count) && (action.origins === undefined || validOrigins(action.origins))) ||
      !safeInteger(value.intervalDays, 1) || !safeInteger(value.seriesIntervalMs, 1) || !safeInteger(value.page) || !safeInteger(value.pageSize, 1) ||
      typeof value.hasOlder !== "boolean" || typeof value.hasNewer !== "boolean") return false;
  return true;
}

export function isSessionResponse(value: unknown): value is SessionResponse {
  return object(value) && Array.isArray(value.events) && safeInteger(value.page) && safeInteger(value.pageSize, 1) &&
    typeof value.hasOlder === "boolean" && typeof value.hasNewer === "boolean" && value.events.every((event) =>
      object(event) && isTelemetryTimestamp(event.at) && oneOf(kinds, event.kind) &&
      (event.name === undefined || typeof event.name === "string") &&
      (event.phase === undefined || oneOf(phases, event.phase)) &&
      (event.outcome === undefined || oneOf(outcomes, event.outcome)) &&
      (event.origin === undefined || oneOf(origins, event.origin)) &&
      (event.turnKey === undefined || typeof event.turnKey === "string") &&
      (event.actorKey === undefined || typeof event.actorKey === "string") &&
      (event.role === undefined || oneOf(roles, event.role)) &&
      (event.attribution === undefined || oneOf(attributions, event.attribution)) &&
      (event.readEvidence === undefined || oneOf(readEvidenceKinds, event.readEvidence)) &&
      (event.pluginVersion === undefined || typeof event.pluginVersion === "string") &&
      (event.durationMs === undefined || safeInteger(event.durationMs)) &&
      (event.tokens === undefined || safeInteger(event.tokens)));
}

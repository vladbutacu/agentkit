export const hosts = ["claude", "codex", "cursor"] as const;
export const kinds = ["session", "turn", "skill", "skill-access", "command", "tool", "subagent"] as const;
export const phases = ["start", "end"] as const;
export const outcomes = ["success", "failure"] as const;
export const origins = ["manual", "agent"] as const;

export type Host = typeof hosts[number];
export type TelemetryEvent = {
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
  Partial<Pick<TelemetryEvent, "name" | "phase" | "outcome" | "origin" | "durationMs" | "tokens">>;
export type SkillOrigins = { manual: number; agent: number; unknown: number };
export type Action = { kind: TelemetryEvent["kind"]; name: string; count: number; origins?: SkillOrigins };
export type SessionSummary = { host: Host; session: string; first: number; last: number; turns: number; actions: number };
export type OverviewResponse = {
  counts: { sessions: number; skills: number; commands: number; subagents: number };
  skillOrigins: SkillOrigins;
  agentSkillHost: Host | null;
  performance: {
    turns: number; timedTurns: number; tools: number; failures: number; knownToolOutcomes: number;
    tokens: number | null; tokenSamples: number; medianTurnMs: number | null;
  };
  series: { at: number; count: number }[];
  intervalDays: number;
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

export function isOverviewResponse(value: unknown): value is OverviewResponse {
  if (!object(value)) return false;
  const counts = value.counts;
  const performance = value.performance;
  if (!object(counts) || !["sessions", "skills", "commands", "subagents"].every((key) => safeInteger(counts[key])) ||
      !validOrigins(value.skillOrigins) || !(value.agentSkillHost === null || isTelemetryHost(value.agentSkillHost)) ||
      !object(performance) || !["turns", "timedTurns", "tools", "failures", "knownToolOutcomes", "tokenSamples"]
        .every((key) => safeInteger(performance[key])) || !(performance.tokens === null || safeInteger(performance.tokens)) ||
      !(performance.medianTurnMs === null || (number(performance.medianTurnMs) && performance.medianTurnMs >= 0)) ||
      !Array.isArray(value.series) || !value.series.every((point) => object(point) && isTelemetryTimestamp(point.at) && safeInteger(point.count)) ||
      !Array.isArray(value.sessions) || !value.sessions.every((session) => object(session) && isTelemetryHost(session.host) &&
        typeof session.session === "string" && isTelemetryTimestamp(session.first) && isTelemetryTimestamp(session.last) &&
        safeInteger(session.turns) && safeInteger(session.actions)) || !Array.isArray(value.actions) ||
      !value.actions.every((action) => object(action) && oneOf(kinds, action.kind) && typeof action.name === "string" &&
        safeInteger(action.count) && (action.origins === undefined || validOrigins(action.origins))) ||
      !safeInteger(value.intervalDays, 1) || !safeInteger(value.page) || !safeInteger(value.pageSize, 1) ||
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
      (event.durationMs === undefined || safeInteger(event.durationMs)) &&
      (event.tokens === undefined || safeInteger(event.tokens)));
}

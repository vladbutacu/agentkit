import { hash, iterateEvents, openExistingStore, withReviewStore } from "./store.mts";
import { isNonnegativeSafeInteger, isTelemetryTimestamp, type Host, type DelegationWeek } from "./contracts.mts";

const models = [
  "splash/qwen4-pi", "anthropic/claude-opus-4-6", "anthropic/claude-sonnet-4-6",
  "openai/gpt-5.4", "openai/gpt-5.3-codex",
  "gpt-6", "gpt-6-luna", "gpt-5.4", "gpt-5.3-codex",
  "gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6.1-sol",
  "gpt-6-astra", "gpt-6-sol", "gpt-5.6-luna",
  "claude-sonnet-4-20250514",
] as const;
export type DelegationModel = typeof models[number];
export function delegationModel(value: unknown): DelegationModel | undefined {
  return typeof value === "string" ? models.find(model => model === value) : undefined;
}

export type DelegationInput = {
  host: Host; session: string; key: string; delegate: "pi" | "native"; phase: "start" | "end";
  requestedModel?: string; observedModel?: string; linkKey?: string;
  outcome?: "success" | "failure"; durationMs?: number; at?: number; reply?: boolean; turn?: string;
};

export function recordingEnabled(): boolean {
  return process.env.AGENTKIT_TELEMETRY !== "0" && process.env.DO_NOT_TRACK !== "1";
}

export function recordDelegation(input: DelegationInput, directory?: string): void {
  if (!recordingEnabled()) return;
  const { host, session, key, delegate, phase, outcome } = input;
  const at = input.at ?? Date.now();
  if (!session || !key || !["pi", "native"].includes(delegate) || !["start", "end"].includes(phase) ||
      !isTelemetryTimestamp(at) || (outcome !== undefined && outcome !== "success" && outcome !== "failure") ||
      (input.durationMs !== undefined && !isNonnegativeSafeInteger(input.durationMs))) throw new TypeError("Invalid delegation");
  const sessionKey = hash(host, session);
  const runKey = hash(host, session, key);
  const link = input.linkKey ? hash("codex", input.linkKey) : null;
  const requested = delegationModel(input.requestedModel) ?? null;
  const observed = delegationModel(input.observedModel) ?? null;
  withReviewStore(directory, db => {
    db.exec(`CREATE TABLE IF NOT EXISTS delegations (
      host TEXT NOT NULL, session TEXT NOT NULL, run TEXT NOT NULL, delegate TEXT NOT NULL,
      at INTEGER NOT NULL, link TEXT, requested TEXT, observed TEXT, ended INTEGER,
      outcome TEXT, duration INTEGER, reply INTEGER NOT NULL DEFAULT 0, resumed INTEGER, last_request TEXT, PRIMARY KEY (host, session, run)
    ) STRICT;
      CREATE INDEX IF NOT EXISTS delegations_by_time ON delegations(at)`);
    if (delegate === "native" && host === "codex") {
      const columns = db.prepare("SELECT name FROM pragma_table_info('delegations')").all();
      if (!columns.some(row => row.name === "resumed")) db.exec("ALTER TABLE delegations ADD COLUMN resumed INTEGER");
      if (!columns.some(row => row.name === "last_request")) db.exec("ALTER TABLE delegations ADD COLUMN last_request TEXT");
    }
    if (delegate === "pi" && phase === "start" && !input.reply) {
      db.exec("CREATE TABLE IF NOT EXISTS delegation_enablement (id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER NOT NULL) STRICT");
      db.prepare(`INSERT INTO delegation_enablement VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET at=min(at, excluded.at)`).run(at);
    }
    if (phase === "start" && input.reply && delegate === "native" && host === "codex") {
      // Codex exposes a turn ID, but no per-attempt ID. Treat repeat model evidence within a turn as one request.
      const request = hash(runKey, input.turn ?? "", observed ?? "");
      db.prepare(`UPDATE delegations SET observed=CASE WHEN ended IS NOT NULL THEN ? ELSE coalesce(observed, ?) END,
        resumed=CASE WHEN ended IS NOT NULL THEN ? ELSE resumed END,
        ended=NULL, outcome=NULL, duration=NULL, reply=1, last_request=?
        WHERE host=? AND session=? AND run=? AND (ended IS NULL OR (ended < ? AND last_request IS NOT ?)) AND ? >= coalesce(resumed, 0)`)
        .run(observed, observed, at, request, host, sessionKey, runKey, at, request, at);
    } else if (phase === "start" && input.reply) {
      db.prepare(`UPDATE delegations SET observed=coalesce(observed, ?), reply=1
        WHERE host=? AND session=? AND run=? AND ended IS NULL`)
        .run(observed, host, sessionKey, runKey);
    } else if (phase === "start") {
      db.prepare(`INSERT INTO delegations(host, session, run, delegate, at, link, requested, observed, reply)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(host, session, run)
        DO UPDATE SET observed=coalesce(delegations.observed, excluded.observed), reply=max(delegations.reply, excluded.reply)`)
        .run(host, sessionKey, runKey, delegate, at, link, requested, observed, input.reply ? 1 : 0);
    } else if (delegate === "native" && host === "codex") {
      db.prepare(`UPDATE delegations SET ended=?, outcome=?,
        duration=CASE WHEN resumed IS NOT NULL THEN max(0, ?-at) ELSE coalesce(?, max(0, ?-at)) END,
        observed=coalesce(?, observed), requested=coalesce(requested, ?)
        WHERE host=? AND session=? AND run=? AND ended IS NULL AND ? >= coalesce(resumed, 0)`)
        .run(at, outcome ?? null, at, input.durationMs ?? null, at, observed, requested, host, sessionKey, runKey, at);
    } else {
      db.prepare(`UPDATE delegations SET ended=?, outcome=?, duration=coalesce(?, max(0, ?-at)),
        observed=coalesce(?, observed), requested=coalesce(requested, ?)
        WHERE host=? AND session=? AND run=? AND ended IS NULL`)
        .run(at, outcome ?? null, input.durationMs ?? null, at, observed, requested, host, sessionKey, runKey);
    }
  });
}

export type Delegation = {
  host: string; session: string; run: string; delegate: "pi" | "native"; at: number; resumedAt?: number;
  link?: string; requestedModel?: string; observedModel?: string; reply: boolean; ended?: boolean; outcome?: "success" | "failure"; durationMs?: number; historical?: true;
};
export function readDelegations(filters: { since?: number; until?: number; hosts?: readonly Host[] } = {}, directory?: string): Delegation[] {
  using db = openExistingStore(directory);
  if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'delegations'").get()) return [];
  const retention = db.prepare("SELECT retention_days FROM settings WHERE id=1").get()?.retention_days;
  const cutoff = typeof retention === "number" ? Math.max(0, Date.now() - retention * 86400000) : 0;
  const hostClause = filters.hosts ? " AND host IN (SELECT value FROM json_each(?))" : "";
  const args = [Math.max(cutoff, filters.since ?? 0), filters.until ?? Number.MAX_SAFE_INTEGER];
  return db.prepare("SELECT * FROM delegations WHERE at >= ? AND at < ?" + hostClause + " ORDER BY at, run")
    .all(...args, ...(filters.hosts ? [JSON.stringify(filters.hosts)] : []))
    .map(row => ({
      host: String(row.host), session: String(row.session), run: String(row.run), delegate: row.delegate as Delegation["delegate"],
      at: Number(row.at), reply: row.reply === 1, link: typeof row.link === "string" ? row.link : undefined,
      requestedModel: delegationModel(row.requested), observedModel: delegationModel(row.observed),
      outcome: row.outcome === "success" || row.outcome === "failure" ? row.outcome : undefined,
      ended: row.ended !== null,
      resumedAt: typeof row.resumed === "number" ? row.resumed : undefined,
      durationMs: typeof row.duration === "number" ? row.duration : undefined,
    }));
}

/** Read only one row per recorded Codex session and UTC week. */
export function recordedCodexWeeks(filters: { since?: number; until?: number }, directory?: string): { session: string; at: number }[] {
  using db = openExistingStore(directory);
  if (!db) return [];
  const retention = db.prepare("SELECT retention_days FROM settings WHERE id=1").get()?.retention_days;
  const cutoff = typeof retention === "number" ? Math.max(0, Date.now() - retention * 86400000) : 0;
  return db.prepare(`SELECT session, min(at) AS at FROM events WHERE host='codex' AND at >= ? AND at < ?
    GROUP BY session, CAST((at + 259200000) / 604800000 AS INTEGER)`)
    .all(Math.max(cutoff, filters.since ?? 0), filters.until ?? Number.MAX_SAFE_INTEGER)
    .map(row => ({ session: String(row.session), at: Number(row.at) }));
}

export function firstPiDelegation(directory?: string): number | undefined {
  using db = openExistingStore(directory);
  if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE name='delegations'").get()) return;
  const enabled = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='delegation_enablement'").get()
    ? db.prepare("SELECT at FROM delegation_enablement WHERE id=1").get()?.at : undefined;
  if (typeof enabled === "number") return enabled;
  const at = db.prepare("SELECT min(at) AS at FROM delegations WHERE delegate='pi'").get()?.at;
  return typeof at === "number" ? at : undefined;
}

export type DelegationModels = { delegate: "pi" | "native"; requested: string | null; observed: string | null; count: number;
  successes: number; failures: number; endedUnknown: number; incomplete: number; medianMs: number | null; historical?: true };
export function delegationModels(runs: readonly Delegation[]): DelegationModels[] {
  const groups = new Map<string, DelegationModels>();
  const durations = new Map<DelegationModels, number[]>();
  for (const run of runs) {
    const labels = { delegate: run.delegate, requested: run.requestedModel ?? null, observed: run.observedModel ?? null,
      ...(run.historical ? { historical: true as const } : {}) };
    const key = JSON.stringify(labels);
    const row: DelegationModels = { ...labels, count: 0, successes: 0, failures: 0, endedUnknown: 0, incomplete: 0, medianMs: null };
    const group = groups.get(key) ?? row;
    group.count++;
    if (run.outcome === "success") group.successes++;
    else if (run.outcome === "failure") group.failures++;
    else if (run.ended) group.endedUnknown++;
    else group.incomplete++;
    if (run.durationMs !== undefined) {
      const values = durations.get(group) ?? [];
      values.push(run.durationMs);
      durations.set(group, values);
    }
    groups.set(key, group);
  }
  for (const [group, values] of durations) {
    values.sort((a, b) => a - b);
    group.medianMs = (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

/** Recover older native lifecycles without assigning a model from unrelated events. */
export function withHistoricalNative(runs: Delegation[], filters: { since?: number; until?: number; host?: Host }, directory?: string): Delegation[] {
  const known = new Map(runs.filter(run => run.delegate === "native").map(run => [run.run, { ...run }]));
  const historical = new Map<string, Delegation>();
  for (const event of iterateEvents({ ...filters, kind: "subagent" }, directory)) {
    if (event.host === "pi" || !event.key || (event.phase !== "start" && event.phase !== "end")) continue;
    const session = hash(event.host, event.session);
    const run = hash(event.host, event.session, event.key);
    let row = known.get(run) ?? historical.get(run);
    if (!row) {
      if (event.phase !== "start") continue;
      row = { host: event.host, session, run, delegate: "native", at: event.at, reply: false, historical: true };
      historical.set(run, row);
    }
    if (event.phase === "end") {
      if (row.resumedAt !== undefined && event.at < row.resumedAt) continue;
      row.ended = true;
      row.outcome ??= event.outcome;
      row.durationMs ??= event.durationMs;
    }
  }
  return [...runs.map(run => run.delegate === "native" ? known.get(run.run) ?? run : run), ...historical.values()];
}

const weekMs = 7 * 86400000;
function week(at: number): number {
  return Math.max(0, Math.floor((at + 3 * 86400000) / weekMs) * weekMs - 3 * 86400000);
}

export function weeklyDelegations(runs: readonly Delegation[], sessions: Iterable<{ session: string; at: number }>, firstPi?: number, range: { since?: number; until?: number } = {}): DelegationWeek[] {
  const firstRun = firstPi ?? runs.find(run => run.delegate === "pi")?.at;
  if (firstRun === undefined) return [];
  const enabledAt: number = firstRun;
  const first = week(enabledAt);
  const buckets = new Map<number, { data: DelegationWeek; sessions: Set<string>; replies: Set<string>; durations: number[] }>();
  function bucket(at: number) {
    const key = week(at);
    let b = buckets.get(key);
    if (!b) {
      b = { data: { at: key, partial: key < enabledAt || key + weekMs > Math.min(range.until ?? Infinity, Date.now()) || (range.since ?? 0) > key, sessions: 0, replySessions: 0, attempts: 0, failures: 0, incomplete: 0, unlinked: 0, medianMs: null },
        sessions: new Set(), replies: new Set(), durations: [] };
      buckets.set(key, b);
    }
    return b;
  }
  for (const session of sessions) if (week(session.at) >= first) bucket(session.at).sessions.add(session.session);
  for (const run of runs) {
    if (run.delegate !== "pi") continue;
    const b = bucket(run.at);
    b.data.attempts++;
    if (run.outcome === "failure") b.data.failures++;
    if (!run.outcome) b.data.incomplete++;
    if (!run.link || !b.sessions.has(run.link)) b.data.unlinked++;
    else if (run.reply) b.replies.add(run.link);
    if (run.durationMs !== undefined) b.durations.push(run.durationMs);
  }
  return [...buckets.values()].map(({ data, sessions, replies, durations }) => {
    data.sessions = sessions.size;
    data.replySessions = replies.size;
    durations.sort((a, b) => a - b);
    if (durations.length) data.medianMs = (durations[Math.floor((durations.length - 1) / 2)]! + durations[Math.floor(durations.length / 2)]!) / 2;
    return data;
  }).sort((a, b) => b.at - a.at);
}

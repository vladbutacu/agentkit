import { createHash, randomBytes } from "node:crypto";
import { closeSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { cleanupAfterFailure, isRecord } from "../runtime/value.mts";
import { isSessionReview, type SessionReview, hosts, kinds, outcomes, origins, phases, isNonnegativeSafeInteger, isRetentionDays, isTelemetryHost, isTelemetryTimestamp, type Host, type TelemetryEvent } from "./contracts.mts";

export function hash(...values: string[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

type Filters = { since?: number; until?: number; host?: Host; session?: string; kind?: TelemetryEvent["kind"]; descending?: boolean };
type EventRow = Pick<TelemetryEvent, "at" | "host" | "session" | "kind"> & {
  [K in Exclude<keyof TelemetryEvent, "at" | "host" | "session" | "kind">]-?: NonNullable<TelemetryEvent[K]> | null;
};
const day = 86_400_000;
const sqliteBusy = 5;
const openBudgetMs = 1_000; // Leave time for the event write within the hook's two-second timeout.
const readBudgetMs = 3_000;
const writeTimeoutMs = 500;
const writeBudgetMs = 900; // Retries after busy_timeout runs out, so a write can wait up to about 1.4 seconds.
const retryWait = new Int32Array(new SharedArrayBuffer(4));

function includes<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && values.includes(value as T);
}


function requirePrivateState(path: string, directory: boolean): void {
  const state = lstatSync(path);
  if (state.isSymbolicLink() || (directory ? !state.isDirectory() : !state.isFile()) ||
      (process.platform !== "win32" && (state.uid !== process.getuid?.() || (state.mode & 0o077) !== 0))) {
    throw new Error(`unsafe telemetry state permissions: ${path}`);
  }
}

function lstatIfPresent(path: string) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function isBusy(error: unknown): boolean {
  const sqliteError = error as { code?: string; errcode?: number };
  return sqliteError.code === "ERR_SQLITE_ERROR" && (sqliteError.errcode! & 0xff) === sqliteBusy;
}

function transaction(db: DatabaseSync, apply: () => void): void {
  // busy_timeout can run out while several first hooks write at once on a slow disk, so retry within a budget.
  const deadline = performance.now() + writeBudgetMs;
  for (;;) {
    try {
      db.exec("BEGIN IMMEDIATE");
      break;
    } catch (error) {
      const remaining = Math.floor(deadline - performance.now());
      if (!isBusy(error) || remaining <= 0) throw error;
      Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
    }
  }
  try {
    apply();
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) cleanupAfterFailure(error, "telemetry transaction", () => db.exec("ROLLBACK"));
    throw error;
  }
}

function openStore(directory = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "agentkit", "telemetry")): DatabaseSync {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  requirePrivateState(directory, true);
  const path = join(directory, "telemetry.sqlite");
  try {
    closeSync(openSync(path, "wx", 0o600));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  requirePrivateState(path, false);

  const deadline = performance.now() + openBudgetMs;
  let timeout = 100;
  for (;;) {
    try {
      return connectStore(path, timeout);
    } catch (error) {
      if (!isBusy(error)) throw error;
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) throw error;
      Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
      timeout = Math.max(0, Math.min(100, Math.floor(deadline - performance.now())));
    }
  }
}

function connectStore(path: string, timeout: number): DatabaseSync {
  const db = new DatabaseSync(path, { timeout });
  try {
    db.exec("PRAGMA secure_delete = ON");
    const version = () => db.prepare("PRAGMA user_version").get()?.user_version;
    if (version() === 0) {
      db.exec("PRAGMA journal_mode = WAL");
      transaction(db, () => {
        // Another process created the schema while this one waited for the write lock.
        /* node:coverage ignore next */
        if (version() !== 0) return;
        db.exec(`
          CREATE TABLE events (
            id INTEGER PRIMARY KEY,
            at INTEGER NOT NULL,
            host TEXT NOT NULL,
            session TEXT NOT NULL,
            kind TEXT NOT NULL,
            name TEXT,
            phase TEXT,
            key TEXT,
            outcome TEXT,
            origin TEXT,
            duration_ms INTEGER,
            tokens INTEGER
          ) STRICT;
          CREATE INDEX events_by_time ON events (at);
          CREATE INDEX events_by_session ON events (session, at);
          CREATE UNIQUE INDEX events_by_operation ON events (host, session, kind, key, coalesce(phase, '')) WHERE key IS NOT NULL;
          CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK (id = 1), retention_days INTEGER) STRICT;
          INSERT INTO settings (id) VALUES (1);
          PRAGMA user_version = 1;
        `);
      });
    }
    if (version() !== 1) throw new Error("Unsupported telemetry database version");
    db.exec(`PRAGMA busy_timeout = ${writeTimeoutMs}`);
    return db;
  } catch (error) {
    cleanupAfterFailure(error, "telemetry database initialization", () => db.close());
  }
}

function openExistingStore(directory = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "agentkit", "telemetry")):
  DatabaseSync | undefined {
  if (!lstatIfPresent(directory)) return undefined;
  requirePrivateState(directory, true);
  const path = join(directory, "telemetry.sqlite");
  if (!lstatIfPresent(path)) return undefined;
  requirePrivateState(path, false);
  const deadline = performance.now() + readBudgetMs;
  for (;;) {
    const db = new DatabaseSync(path, { readOnly: true, timeout: writeTimeoutMs });
    let version: unknown;
    try {
      version = db.prepare("PRAGMA user_version").get()?.user_version;
    } catch (error) {
      db.close();
      throw error;
    }
    if (version === 1) return db;
    db.close();
    if (version !== 0) throw new Error("Unsupported telemetry database version");
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0) throw new Error("Telemetry database initialization did not finish before the read deadline");
    Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
  }
}

function retentionDays(db: DatabaseSync): number | null {
  const value: unknown = db.prepare("SELECT retention_days FROM settings WHERE id = 1").get()?.retention_days;
  if (isRetentionDays(value)) return value;
  throw new Error("Telemetry retention setting is missing or invalid");
}

function prune(db: DatabaseSync): void {
  if (retentionDays(db) === null) return;
  db.prepare(`DELETE FROM events WHERE at < max(0, ? - (SELECT retention_days FROM settings WHERE id = 1) * ${day})`).run(Date.now());
}

export function writeEvents(events: readonly TelemetryEvent[], stateDirectory?: string): void {
  if (!events.length) return;
  for (const [index, event] of events.entries()) {
    if (!isRecord(event)) throw new TypeError(`Invalid telemetry event ${index}: expected an object`);
    if (!includes(hosts, event.host) || !includes(kinds, event.kind)) {
      throw new TypeError(`Invalid telemetry event ${index}: host or kind is unsupported`);
    }
    if (typeof event.session !== "string" ||
        (event.name !== undefined && typeof event.name !== "string") ||
        (event.key !== undefined && typeof event.key !== "string")) {
      throw new TypeError(`Invalid telemetry event ${index}: session, name, and key must be strings`);
    }
    for (const [field, values] of [["phase", phases], ["outcome", outcomes], ["origin", origins]] as const) {
      const value: unknown = event[field];
      if (value !== undefined && !includes(values, value)) {
        throw new TypeError(`Invalid telemetry event ${index}: ${field} is unsupported`);
      }
    }
    for (const field of ["at", "durationMs", "tokens"] as const) {
      const value: unknown = event[field];
      const valid = field === "at" ? isTelemetryTimestamp(value) : value === undefined || isNonnegativeSafeInteger(value);
      if (!valid) {
        const expectation = field === "at" ? "a valid timestamp" : "a safe integer >= 0";
        throw new TypeError(`Invalid telemetry event ${index}: ${field} must be ${expectation}`);
      }
    }
  }
  using db = openStore(stateDirectory);
  transaction(db, () => {
    const insert = db.prepare(`INSERT INTO events (at, host, session, kind, name, phase, key, outcome, origin, duration_ms, tokens)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`);
    const lastTurn = db.prepare(`SELECT key FROM events WHERE session = ? AND host = 'claude'
      AND kind = 'turn' AND phase = 'start' AND at <= ? ORDER BY at DESC, id DESC LIMIT 1`);
    for (const { at, host, session, kind, name, phase, key, outcome, origin, durationMs, tokens } of events) {
      // Claude's command hooks do not include a turn ID. Use the latest observed prompt in that chat.
      const operation = key ?? (host === "claude" && kind === "turn"
        ? phase === "start" ? randomBytes(32).toString("hex") : lastTurn.get(session, at)?.key
        : null);
      insert.run(at, host, session, kind, name ?? null, phase ?? null, operation ?? null, outcome ?? null,
        origin ?? null, durationMs ?? null, tokens ?? null);
    }
    prune(db);
  });
}

export function recordCodexActivation(session: string, turnKey: string, name: string, at: number, version?: string): void {
  using db = openStore();
  transaction(db, () => {
    prune(db);
    const activation = db.prepare(`INSERT INTO events (at, host, session, kind, name, key, origin, phase)
      SELECT ?, 'codex', ?, 'skill', ?, ?, 'agent', 'start'
      WHERE EXISTS (SELECT 1 FROM events WHERE host='codex' AND session=? AND kind='turn' AND phase='start' AND key=?)
      AND NOT EXISTS (SELECT 1 FROM events WHERE host='codex' AND session=? AND kind='skill' AND key=? AND name=?)
      ON CONFLICT DO NOTHING`).run(at, session, name, turnKey + ":" + name, session, turnKey, session, turnKey, name);
    if (version && activation.changes) {
      db.prepare(`INSERT INTO events(at, host, session, kind, name) VALUES (?, 'codex', ?, 'plugin-version', ?)`)
        .run(at, session, version);
    }
  });
}

/** Key of the newest turn a session opened at or before `at`, so a host that sends no turn ID can still close its own turns. */
export function latestTurnKey(host: string, session: string, at: number, stateDirectory?: string): string | undefined {
  try {
    using db = openExistingStore(stateDirectory);
    const key: unknown = db?.prepare(`SELECT key FROM events WHERE host = ? AND session = ? AND kind = 'turn' AND phase = 'start'
      AND key IS NOT NULL AND at <= ? ORDER BY at DESC, id DESC LIMIT 1`).get(host, session, at)?.key;
    return typeof key === "string" ? key : undefined;
  } catch {
    // The turn simply stays unkeyed when the store cannot be read.
    return undefined;
  }
}

/** Turns a session has finished so far. Freehand has no turn id, so this numbers its turns. */
export function completedTurns(host: string, session: string, stateDirectory?: string): number {
  try {
    using db = openExistingStore(stateDirectory);
    const count: unknown = db?.prepare(`SELECT count(*) AS count FROM events WHERE host = ? AND session = ? AND kind = 'turn' AND phase = 'end'`).get(host, session)?.count;
    return typeof count === "number" ? count : 0;
  } catch {
    // The turn is numbered from zero when the store cannot be read.
    return 0;
  }
}

const formerGameSkill = "playable-3d-worlds";

function eventName(kind: TelemetryEvent["kind"], name?: string): string | undefined {
  if ((kind === "skill" || kind === "skill-access") && name === formerGameSkill) return "game-development";
  if ((kind === "reference-read" || kind === "subagent-reference") && name?.startsWith(formerGameSkill + "/")) {
    return "game-development" + name.slice(formerGameSkill.length);
  }
  return name;
}

export function* iterateEvents(filters: Filters = {}, stateDirectory?: string): Generator<TelemetryEvent> {
  using db = openExistingStore(stateDirectory);
  if (!db) return;
  const retention = retentionDays(db);
  const columns = [
    ["at >= ?", filters.since],
    ["at < ?", filters.until],
    ["host = ?", filters.host],
    ["session = ?", filters.session],
    ["kind = ?", filters.kind],
    ["at >= ?", retention === null ? undefined : Math.max(0, Date.now() - retention * day)],
  ] as const;
  const where: string[] = [];
  const values: SQLInputValue[] = [];
  for (const [clause, value] of columns) {
    if (value === undefined) continue;
    where.push(`event.${clause}`);
    values.push(value);
  }
  const order = filters.descending ? "DESC" : "ASC";
  const rows = db.prepare(`SELECT event.at, event.host, event.session, event.kind, event.name, event.phase, event.key, event.outcome,
    event.origin, event.tokens, coalesce(event.duration_ms, CASE WHEN event.phase = 'end' AND event.key IS NOT NULL THEN (
      SELECT CASE WHEN event.at - start.at <= 9007199254740991 THEN event.at - start.at END
      FROM events AS start WHERE start.host = event.host AND start.session = event.session
        AND start.kind = event.kind AND start.key = event.key AND start.key IS NOT NULL
        AND coalesce(start.phase, '') = 'start' AND start.at <= event.at
    ) END) AS durationMs FROM events AS event ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY event.at ${order}, event.id ${order}`)
    .iterate(...values) as IterableIterator<Record<string, unknown>>;
  for (const row of rows) {
    if (!isTelemetryTimestamp(row.at)) continue;
    // A newer Agentkit may record hosts or kinds this build does not know yet; skip them so its Analytics keeps working.
    if (typeof row.host === "string" && !includes(hosts, row.host) || typeof row.kind === "string" && !includes(kinds, row.kind)) continue;
    if (!includes(hosts, row.host) || typeof row.session !== "string" || !includes(kinds, row.kind)) {
      throw new Error("Invalid telemetry event row in database");
    }
    const optional = (key: string): string | undefined => {
      const value = row[key];
      if (value === null || value === undefined) return undefined;
      if (typeof value !== "string") throw new Error(`Invalid telemetry event ${key} in database`);
      return value;
    };
    const phase = optional("phase");
    const outcome = optional("outcome");
    const origin = optional("origin");
    if ((phase !== undefined && !includes(phases, phase)) || (outcome !== undefined && !includes(outcomes, outcome)) ||
        (origin !== undefined && !includes(origins, origin))) throw new Error("Invalid telemetry event enum in database");
    const number = (key: "durationMs" | "tokens"): number | undefined => {
      const value = row[key];
      return isNonnegativeSafeInteger(value) ? value : undefined;
    };
    yield {
      host: row.host, session: row.session, kind: row.kind, at: row.at,
      name: eventName(row.kind, optional("name")), phase: phase as TelemetryEvent["phase"], key: optional("key"),
      outcome: outcome as TelemetryEvent["outcome"], origin: origin as TelemetryEvent["origin"],
      durationMs: number("durationMs"), tokens: number("tokens"),
    };
  }
}

export function readEvents(filters: Filters = {}, stateDirectory?: string): TelemetryEvent[] {
  return [...iterateEvents(filters, stateDirectory)];
}

export function recordedSessions(host: Host, ids: string[], cutoff: number, directory?: string) {
  const result = new Set<string>();
  if (!ids.length) return result;
  using db = openExistingStore(directory);
  if (!db) return result;
  const rows = db.prepare(`SELECT value FROM json_each(?) AS candidates WHERE EXISTS (
    SELECT 1 FROM events WHERE session = candidates.value AND host = ? AND kind = 'session' AND at >= ?
  )`).iterate(JSON.stringify(ids), host, cutoff);
  for (const row of rows) result.add(String(row.value));
  return result;
}

export function readClients(stateDirectory?: string): Host[] {
  using db = openExistingStore(stateDirectory);
  if (!db) return [];
  const retention = retentionDays(db);
  const cutoff = retention === null ? 0 : Math.max(0, Date.now() - retention * day);
  return db.prepare("SELECT DISTINCT host FROM events WHERE at >= ? ORDER BY host").all(cutoff)
    .map(row => row.host).filter(isTelemetryHost);
}

export function readRetention(stateDirectory?: string): number | null {
  using db = openExistingStore(stateDirectory);
  if (!db) return null;
  return retentionDays(db);
}

export function setRetention(days: number | null, stateDirectory?: string): void {
  if (!isRetentionDays(days)) throw new RangeError("Retention must be a positive whole number of days");
  using db = openStore(stateDirectory);
  transaction(db, () => {
    db.prepare("UPDATE settings SET retention_days = ? WHERE id = 1").run(days);
    prune(db);
  });
}

export function readReviews(directory?: string): Map<string, SessionReview> {
  const reviews = new Map<string, SessionReview>();
  using db = openExistingStore(directory);
  if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'skill_reviews'").get()) return reviews;
  for (const row of db.prepare("SELECT host, session, reason, skill FROM skill_reviews").iterate()) {
    const key = `${row.host}:${row.session}`;
    if (row.skill === formerGameSkill) row.skill = "game-development";
    if (isSessionReview(row)) reviews.set(key, { reason: row.reason, skill: row.skill });
  }
  return reviews;
}

export function saveReview(host: Host, session: string, review: SessionReview, directory?: string): boolean {
  const db = openStore(directory);
  let saved = false;
  try {
    transaction(db, () => {
      prune(db);
      if (!db.prepare("SELECT 1 FROM events WHERE host = ? AND session = ? LIMIT 1").get(host, session)) return;
      db.exec(`CREATE TABLE IF NOT EXISTS skill_reviews (host TEXT, session TEXT, reason TEXT NOT NULL, skill TEXT,
        PRIMARY KEY (host, session)) STRICT;
        CREATE TRIGGER IF NOT EXISTS expire_skill_review AFTER DELETE ON events
        WHEN EXISTS (SELECT 1 FROM skill_reviews WHERE host=OLD.host AND session=OLD.session)
        AND NOT EXISTS (SELECT 1 FROM events WHERE host=OLD.host AND session=OLD.session)
        BEGIN DELETE FROM skill_reviews WHERE host=OLD.host AND session=OLD.session; END;`);
      db.prepare(`INSERT INTO skill_reviews VALUES (?, ?, ?, ?) ON CONFLICT(host, session)
        DO UPDATE SET reason=excluded.reason, skill=excluded.skill`).run(host, session, review.reason, review.skill);
      saved = true;
    });
  } finally { db.close(); }
  return saved;
}

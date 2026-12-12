var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { randomBytes } from "node:crypto";
import { closeSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cleanupAfterFailure, isRecord } from "../runtime/value.mjs";
import { isSessionReview, hosts, kinds, outcomes, origins, phases, isNonnegativeSafeInteger, isRetentionDays, isTelemetryHost, isTelemetryTimestamp } from "./contracts.mjs";
const day = 86_400_000;
const sqliteBusy = 5;
const openBudgetMs = 1_000; // Leave time for the event write within the hook's two-second timeout.
const readBudgetMs = 3_000;
const writeTimeoutMs = 500;
const writeBudgetMs = 900; // Retries after busy_timeout runs out, so a write can wait up to about 1.4 seconds.
const retryWait = new Int32Array(new SharedArrayBuffer(4));
function includes(values, value) {
    return typeof value === "string" && values.includes(value);
}
function requirePrivateState(path, directory) {
    const state = lstatSync(path);
    if (state.isSymbolicLink() || (directory ? !state.isDirectory() : !state.isFile()) ||
        (process.platform !== "win32" && (state.uid !== process.getuid?.() || (state.mode & 0o077) !== 0))) {
        throw new Error(`unsafe telemetry state permissions: ${path}`);
    }
}
function lstatIfPresent(path) {
    try {
        return lstatSync(path);
    }
    catch (error) {
        if (isRecord(error) && error.code === "ENOENT")
            return undefined;
        throw error;
    }
}
function isBusy(error) {
    const sqliteError = error;
    return sqliteError.code === "ERR_SQLITE_ERROR" && (sqliteError.errcode & 0xff) === sqliteBusy;
}
function transaction(db, apply) {
    // busy_timeout can run out while several first hooks write at once on a slow disk, so retry within a budget.
    const deadline = performance.now() + writeBudgetMs;
    for (;;) {
        try {
            db.exec("BEGIN IMMEDIATE");
            break;
        }
        catch (error) {
            const remaining = Math.floor(deadline - performance.now());
            if (!isBusy(error) || remaining <= 0)
                throw error;
            Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
        }
    }
    try {
        apply();
        db.exec("COMMIT");
    }
    catch (error) {
        if (db.isTransaction)
            cleanupAfterFailure(error, "telemetry transaction", () => db.exec("ROLLBACK"));
        throw error;
    }
}
function openStore(directory = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "agentkit", "telemetry")) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    requirePrivateState(directory, true);
    const path = join(directory, "telemetry.sqlite");
    try {
        closeSync(openSync(path, "wx", 0o600));
    }
    catch (error) {
        if (error.code !== "EEXIST")
            throw error;
    }
    requirePrivateState(path, false);
    const deadline = performance.now() + openBudgetMs;
    let timeout = 100;
    for (;;) {
        try {
            return connectStore(path, timeout);
        }
        catch (error) {
            if (!isBusy(error))
                throw error;
            const remaining = Math.floor(deadline - performance.now());
            if (remaining <= 0)
                throw error;
            Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
            timeout = Math.max(0, Math.min(100, Math.floor(deadline - performance.now())));
        }
    }
}
function connectStore(path, timeout) {
    const db = new DatabaseSync(path, { timeout });
    try {
        db.exec("PRAGMA secure_delete = ON");
        const version = () => db.prepare("PRAGMA user_version").get()?.user_version;
        if (version() === 0) {
            db.exec("PRAGMA journal_mode = WAL");
            transaction(db, () => {
                // Another process created the schema while this one waited for the write lock.
                /* node:coverage ignore next */
                if (version() !== 0)
                    return;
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
        if (version() !== 1)
            throw new Error("Unsupported telemetry database version");
        db.exec(`PRAGMA busy_timeout = ${writeTimeoutMs}`);
        return db;
    }
    catch (error) {
        cleanupAfterFailure(error, "telemetry database initialization", () => db.close());
    }
}
function openExistingStore(directory = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "agentkit", "telemetry")) {
    if (!lstatIfPresent(directory))
        return undefined;
    requirePrivateState(directory, true);
    const path = join(directory, "telemetry.sqlite");
    if (!lstatIfPresent(path))
        return undefined;
    requirePrivateState(path, false);
    const deadline = performance.now() + readBudgetMs;
    for (;;) {
        const db = new DatabaseSync(path, { readOnly: true, timeout: writeTimeoutMs });
        let version;
        try {
            version = db.prepare("PRAGMA user_version").get()?.user_version;
        }
        catch (error) {
            db.close();
            throw error;
        }
        if (version === 1)
            return db;
        db.close();
        if (version !== 0)
            throw new Error("Unsupported telemetry database version");
        const remaining = Math.floor(deadline - performance.now());
        if (remaining <= 0)
            throw new Error("Telemetry database initialization did not finish before the read deadline");
        Atomics.wait(retryWait, 0, 0, Math.min(25, remaining));
    }
}
function retentionDays(db) {
    const value = db.prepare("SELECT retention_days FROM settings WHERE id = 1").get()?.retention_days;
    if (isRetentionDays(value))
        return value;
    throw new Error("Telemetry retention setting is missing or invalid");
}
function prune(db) {
    if (retentionDays(db) === null)
        return;
    db.prepare(`DELETE FROM events WHERE at < max(0, ? - (SELECT retention_days FROM settings WHERE id = 1) * ${day})`).run(Date.now());
}
export function writeEvents(events, stateDirectory) {
    const env_1 = { stack: [], error: void 0, hasError: false };
    try {
        if (!events.length)
            return;
        for (const [index, event] of events.entries()) {
            if (!isRecord(event))
                throw new TypeError(`Invalid telemetry event ${index}: expected an object`);
            if (!includes(hosts, event.host) || !includes(kinds, event.kind)) {
                throw new TypeError(`Invalid telemetry event ${index}: host or kind is unsupported`);
            }
            if (typeof event.session !== "string" ||
                (event.name !== undefined && typeof event.name !== "string") ||
                (event.key !== undefined && typeof event.key !== "string")) {
                throw new TypeError(`Invalid telemetry event ${index}: session, name, and key must be strings`);
            }
            for (const [field, values] of [["phase", phases], ["outcome", outcomes], ["origin", origins]]) {
                const value = event[field];
                if (value !== undefined && !includes(values, value)) {
                    throw new TypeError(`Invalid telemetry event ${index}: ${field} is unsupported`);
                }
            }
            for (const field of ["at", "durationMs", "tokens"]) {
                const value = event[field];
                const valid = field === "at" ? isTelemetryTimestamp(value) : value === undefined || isNonnegativeSafeInteger(value);
                if (!valid) {
                    const expectation = field === "at" ? "a valid timestamp" : "a safe integer >= 0";
                    throw new TypeError(`Invalid telemetry event ${index}: ${field} must be ${expectation}`);
                }
            }
        }
        const db = __addDisposableResource(env_1, openStore(stateDirectory), false);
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
                insert.run(at, host, session, kind, name ?? null, phase ?? null, operation ?? null, outcome ?? null, origin ?? null, durationMs ?? null, tokens ?? null);
            }
            prune(db);
        });
    }
    catch (e_1) {
        env_1.error = e_1;
        env_1.hasError = true;
    }
    finally {
        __disposeResources(env_1);
    }
}
export function recordCodexActivation(session, turnKey, name, at, version) {
    const env_2 = { stack: [], error: void 0, hasError: false };
    try {
        const db = __addDisposableResource(env_2, openStore(), false);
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
    catch (e_2) {
        env_2.error = e_2;
        env_2.hasError = true;
    }
    finally {
        __disposeResources(env_2);
    }
}
/** Key of the newest turn a session opened at or before `at`, so a host that sends no turn ID can still close its own turns. */
export function latestTurnKey(host, session, at, stateDirectory) {
    try {
        const env_3 = { stack: [], error: void 0, hasError: false };
        try {
            const db = __addDisposableResource(env_3, openExistingStore(stateDirectory), false);
            const key = db?.prepare(`SELECT key FROM events WHERE host = ? AND session = ? AND kind = 'turn' AND phase = 'start'
      AND key IS NOT NULL AND at <= ? ORDER BY at DESC, id DESC LIMIT 1`).get(host, session, at)?.key;
            return typeof key === "string" ? key : undefined;
        }
        catch (e_3) {
            env_3.error = e_3;
            env_3.hasError = true;
        }
        finally {
            __disposeResources(env_3);
        }
    }
    catch {
        // The turn simply stays unkeyed when the store cannot be read.
        return undefined;
    }
}
/** Turns a session has finished so far. Freehand has no turn id, so this numbers its turns. */
export function completedTurns(host, session, stateDirectory) {
    try {
        const env_4 = { stack: [], error: void 0, hasError: false };
        try {
            const db = __addDisposableResource(env_4, openExistingStore(stateDirectory), false);
            const count = db?.prepare(`SELECT count(*) AS count FROM events WHERE host = ? AND session = ? AND kind = 'turn' AND phase = 'end'`).get(host, session)?.count;
            return typeof count === "number" ? count : 0;
        }
        catch (e_4) {
            env_4.error = e_4;
            env_4.hasError = true;
        }
        finally {
            __disposeResources(env_4);
        }
    }
    catch {
        // The turn is numbered from zero when the store cannot be read.
        return 0;
    }
}
export function* iterateEvents(filters = {}, stateDirectory) {
    const env_5 = { stack: [], error: void 0, hasError: false };
    try {
        const db = __addDisposableResource(env_5, openExistingStore(stateDirectory), false);
        if (!db)
            return;
        const retention = retentionDays(db);
        const columns = [
            ["at >= ?", filters.since],
            ["at < ?", filters.until],
            ["host = ?", filters.host],
            ["session = ?", filters.session],
            ["kind = ?", filters.kind],
            ["at >= ?", retention === null ? undefined : Math.max(0, Date.now() - retention * day)],
        ];
        const where = [];
        const values = [];
        for (const [clause, value] of columns) {
            if (value === undefined)
                continue;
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
            .iterate(...values);
        for (const row of rows) {
            if (!isTelemetryTimestamp(row.at))
                continue;
            // A newer Agentkit may record hosts or kinds this build does not know yet; skip them so its Analytics keeps working.
            if (typeof row.host === "string" && !includes(hosts, row.host) || typeof row.kind === "string" && !includes(kinds, row.kind))
                continue;
            if (!includes(hosts, row.host) || typeof row.session !== "string" || !includes(kinds, row.kind)) {
                throw new Error("Invalid telemetry event row in database");
            }
            const optional = (key) => {
                const value = row[key];
                if (value === null || value === undefined)
                    return undefined;
                if (typeof value !== "string")
                    throw new Error(`Invalid telemetry event ${key} in database`);
                return value;
            };
            const phase = optional("phase");
            const outcome = optional("outcome");
            const origin = optional("origin");
            if ((phase !== undefined && !includes(phases, phase)) || (outcome !== undefined && !includes(outcomes, outcome)) ||
                (origin !== undefined && !includes(origins, origin)))
                throw new Error("Invalid telemetry event enum in database");
            const number = (key) => {
                const value = row[key];
                return isNonnegativeSafeInteger(value) ? value : undefined;
            };
            yield {
                host: row.host, session: row.session, kind: row.kind, at: row.at,
                name: optional("name"), phase: phase, key: optional("key"),
                outcome: outcome, origin: origin,
                durationMs: number("durationMs"), tokens: number("tokens"),
            };
        }
    }
    catch (e_5) {
        env_5.error = e_5;
        env_5.hasError = true;
    }
    finally {
        __disposeResources(env_5);
    }
}
export function readEvents(filters = {}, stateDirectory) {
    return [...iterateEvents(filters, stateDirectory)];
}
export function readClients(stateDirectory) {
    const env_6 = { stack: [], error: void 0, hasError: false };
    try {
        const db = __addDisposableResource(env_6, openExistingStore(stateDirectory), false);
        if (!db)
            return [];
        const retention = retentionDays(db);
        const cutoff = retention === null ? 0 : Math.max(0, Date.now() - retention * day);
        return db.prepare("SELECT DISTINCT host FROM events WHERE at >= ? ORDER BY host").all(cutoff)
            .map(row => row.host).filter(isTelemetryHost);
    }
    catch (e_6) {
        env_6.error = e_6;
        env_6.hasError = true;
    }
    finally {
        __disposeResources(env_6);
    }
}
export function readRetention(stateDirectory) {
    const env_7 = { stack: [], error: void 0, hasError: false };
    try {
        const db = __addDisposableResource(env_7, openExistingStore(stateDirectory), false);
        if (!db)
            return null;
        return retentionDays(db);
    }
    catch (e_7) {
        env_7.error = e_7;
        env_7.hasError = true;
    }
    finally {
        __disposeResources(env_7);
    }
}
export function setRetention(days, stateDirectory) {
    const env_8 = { stack: [], error: void 0, hasError: false };
    try {
        if (!isRetentionDays(days))
            throw new RangeError("Retention must be a positive whole number of days");
        const db = __addDisposableResource(env_8, openStore(stateDirectory), false);
        transaction(db, () => {
            db.prepare("UPDATE settings SET retention_days = ? WHERE id = 1").run(days);
            prune(db);
        });
    }
    catch (e_8) {
        env_8.error = e_8;
        env_8.hasError = true;
    }
    finally {
        __disposeResources(env_8);
    }
}
export function readReviews(directory) {
    const env_9 = { stack: [], error: void 0, hasError: false };
    try {
        const reviews = new Map();
        const db = __addDisposableResource(env_9, openExistingStore(directory), false);
        if (!db?.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'skill_reviews'").get())
            return reviews;
        for (const row of db.prepare("SELECT host, session, reason, skill FROM skill_reviews").iterate()) {
            const key = `${row.host}:${row.session}`;
            if (isSessionReview(row))
                reviews.set(key, { reason: row.reason, skill: row.skill });
        }
        return reviews;
    }
    catch (e_9) {
        env_9.error = e_9;
        env_9.hasError = true;
    }
    finally {
        __disposeResources(env_9);
    }
}
export function saveReview(host, session, review, directory) {
    const db = openStore(directory);
    let saved = false;
    try {
        transaction(db, () => {
            prune(db);
            if (!db.prepare("SELECT 1 FROM events WHERE host = ? AND session = ? LIMIT 1").get(host, session))
                return;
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
    }
    finally {
        db.close();
    }
    return saved;
}

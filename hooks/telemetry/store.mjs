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
import { closeSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
const day = 86_400_000;
const sqliteBusy = 5;
const openBudgetMs = 1_000; // Leave time for the event write within the hook's two-second timeout.
const writeTimeoutMs = 500;
const retryWait = new Int32Array(new SharedArrayBuffer(4));
function transaction(db, apply) {
    db.exec("BEGIN IMMEDIATE");
    try {
        apply();
        db.exec("COMMIT");
    }
    catch (error) {
        if (db.isTransaction)
            db.exec("ROLLBACK");
        throw error;
    }
}
function openStore(directory = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "agentkit", "telemetry")) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, "telemetry.sqlite");
    try {
        closeSync(openSync(path, "wx", 0o600));
    }
    catch (error) {
        if (error.code !== "EEXIST")
            throw error;
    }
    const deadline = performance.now() + openBudgetMs;
    let timeout = 100;
    for (;;) {
        try {
            return connectStore(path, timeout);
        }
        catch (error) {
            const sqliteError = error;
            if (sqliteError.code !== "ERR_SQLITE_ERROR" || ((sqliteError.errcode ?? 0) & 0xff) !== sqliteBusy)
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
        db.close();
        throw error;
    }
}
function retentionDays(db) {
    return db.prepare("SELECT retention_days FROM settings WHERE id = 1").get()?.retention_days;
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
export function* iterateEvents(filters = {}, stateDirectory) {
    const env_2 = { stack: [], error: void 0, hasError: false };
    try {
        const db = __addDisposableResource(env_2, openStore(stateDirectory), false);
        prune(db);
        const columns = [["at >= ?", filters.since], ["at < ?", filters.until], ["host = ?", filters.host], ["session = ?", filters.session]];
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
    event.origin, event.tokens, coalesce(event.duration_ms, CASE WHEN event.phase = 'end' AND event.key IS NOT NULL THEN event.at - (
      SELECT start.at FROM events AS start WHERE start.host = event.host AND start.session = event.session
        AND start.kind = event.kind AND start.key = event.key AND start.phase = 'start' AND start.at <= event.at
    ) END) AS durationMs FROM events AS event ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY event.at ${order}, event.id ${order}`)
            .iterate(...values);
        for (const { host, session, kind, at, name, phase, key, outcome, origin, durationMs, tokens } of rows) {
            yield { host, session, kind, at, name: name ?? undefined, phase: phase ?? undefined,
                key: key ?? undefined, outcome: outcome ?? undefined, origin: origin ?? undefined, durationMs: durationMs ?? undefined, tokens: tokens ?? undefined };
        }
    }
    catch (e_2) {
        env_2.error = e_2;
        env_2.hasError = true;
    }
    finally {
        __disposeResources(env_2);
    }
}
export function readEvents(filters = {}, stateDirectory) {
    return [...iterateEvents(filters, stateDirectory)];
}
export function readRetention(stateDirectory) {
    const env_3 = { stack: [], error: void 0, hasError: false };
    try {
        const db = __addDisposableResource(env_3, openStore(stateDirectory), false);
        return retentionDays(db);
    }
    catch (e_3) {
        env_3.error = e_3;
        env_3.hasError = true;
    }
    finally {
        __disposeResources(env_3);
    }
}
export function setRetention(days, stateDirectory) {
    const env_4 = { stack: [], error: void 0, hasError: false };
    try {
        if (days !== null && (!Number.isSafeInteger(days) || days < 1))
            throw new RangeError("Retention must be a positive whole number of days");
        const db = __addDisposableResource(env_4, openStore(stateDirectory), false);
        transaction(db, () => {
            db.prepare("UPDATE settings SET retention_days = ? WHERE id = 1").run(days);
            prune(db);
        });
    }
    catch (e_4) {
        env_4.error = e_4;
        env_4.hasError = true;
    }
    finally {
        __disposeResources(env_4);
    }
}

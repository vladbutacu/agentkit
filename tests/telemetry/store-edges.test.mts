import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import {
  completedTurns, iterateEvents, latestTurnKey, readClients, readEvents, readRetention, readReviews, recordCodexActivation,
  saveReview, setRetention, writeEvents,
} from "../../hooks/telemetry/store.mts";
import { fakeHome } from "./managed-install.mts";

const posix = process.platform !== "win32";
const skipWindows = posix ? false : "File modes and ownership do not exist on Windows";
const now = Date.now();
const session = "0123456789abcdef";

function folder(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), "agentkit store edges "));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

/** A state folder that already holds a store with one Codex session. */
function seeded(t: TestContext) {
  const directory = join(folder(t), "telemetry");
  writeEvents([{ host: "codex", session, kind: "session", phase: "start", at: now - 1000 }], directory);
  return directory;
}

function raw<T>(directory: string, run: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(join(directory, "telemetry.sqlite"));
  try { return run(db); } finally { db.close(); }
}

test("reads of a store that was never written are empty and create nothing", (t) => {
  const directory = join(folder(t), "telemetry");
  assert.deepEqual(readEvents({}, directory), []);
  assert.deepEqual(readClients(directory), []);
  assert.equal(readRetention(directory), null);
  assert.equal(readReviews(directory).size, 0);
  mkdirSync(directory, { mode: 0o700 });
  assert.deepEqual(readEvents({}, directory), []);
  assert.equal(readReviews(directory).size, 0);
});

test("a store others can reach, or that is not a plain file in a plain folder, is refused", { skip: skipWindows }, (t) => {
  const open = seeded(t);
  chmodSync(open, 0o755);
  assert.throws(() => readEvents({}, open), /unsafe telemetry state/);
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], open), /unsafe telemetry state/);
  chmodSync(open, 0o700);
  chmodSync(join(open, "telemetry.sqlite"), 0o644);
  assert.throws(() => readEvents({}, open), /unsafe telemetry state/);
  chmodSync(join(open, "telemetry.sqlite"), 0o600);
  assert.equal(readEvents({}, open).length, 1);

  const root = folder(t);
  symlinkSync(open, join(root, "link"));
  assert.throws(() => readEvents({}, join(root, "link")), /unsafe telemetry state/);
  writeFileSync(join(root, "file"), "");
  assert.throws(() => readEvents({}, join(root, "file")), /unsafe telemetry state/);
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], join(root, "file", "inside")));
});

test("a state folder that cannot hold the database stops the write with the real error", { skip: skipWindows }, (t) => {
  const directory = join(folder(t), "telemetry");
  mkdirSync(directory, { mode: 0o500 });
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], directory), (error: NodeJS.ErrnoException) =>
    error.code === "EACCES" || error.code === "EPERM");
  chmodSync(directory, 0o700);
});

test("a database from another schema or a damaged file is refused and closed", { skip: skipWindows }, (t) => {
  const future = seeded(t);
  raw(future, (db) => db.exec("PRAGMA user_version = 2"));
  assert.throws(() => readEvents({}, future), /Unsupported telemetry database version/);
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], future), /Unsupported telemetry database version/);
  assert.throws(() => readClients(future), /Unsupported/);

  const damaged = join(folder(t), "telemetry");
  mkdirSync(damaged, { mode: 0o700 });
  writeFileSync(join(damaged, "telemetry.sqlite"), "this is not a database, but it is long enough to be read".repeat(40), { mode: 0o600 });
  assert.throws(() => readEvents({}, damaged));
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], damaged));
});

test("rows a newer or damaged store holds are skipped or refused one by one", (t) => {
  const directory = seeded(t);
  raw(directory, (db) => {
    const insert = db.prepare("INSERT INTO events (at, host, session, kind, name, phase, outcome, origin, duration_ms, tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    insert.run(-5, "codex", session, "session", null, null, null, null, null, null);
    insert.run(now, "future-host", session, "session", null, null, null, null, null, null);
    insert.run(now, "codex", session, "future-kind", null, null, null, null, null, null);
    insert.run(now - 10, "codex", session, "turn", "name", "end", "success", "agent", -4, -2);
  });
  const events = readEvents({}, directory);
  assert.equal(events.length, 2);
  const turn = events.find((event) => event.kind === "turn");
  assert.equal(turn?.durationMs, undefined);
  assert.equal(turn?.tokens, undefined);
  assert.equal(turn?.name, "name");
  for (const [column, value] of [["phase", "bogus"], ["outcome", "bogus"], ["origin", "bogus"]] as const) {
    const damaged = seeded(t);
    raw(damaged, (db) => db.prepare(`UPDATE events SET ${column} = ?`).run(value));
    assert.throws(() => readEvents({}, damaged), /enum/, column);
  }
});

test("a missing or invalid retention setting stops every read", (t) => {
  const directory = seeded(t);
  raw(directory, (db) => db.exec("UPDATE settings SET retention_days = -3"));
  assert.throws(() => readEvents({}, directory), /retention setting/);
  assert.throws(() => readClients(directory), /retention setting/);
  assert.throws(() => readRetention(directory), /retention setting/);
  raw(directory, (db) => db.exec("DELETE FROM settings"));
  assert.throws(() => readEvents({}, directory), /retention setting/);
});

test("retention rejects anything but a positive whole number of days or null", (t) => {
  const directory = seeded(t);
  for (const value of [0, -1, 1.5, Number.NaN, Infinity, "7" as unknown as number]) {
    assert.throws(() => setRetention(value, directory), RangeError, String(value));
  }
  setRetention(3, directory);
  assert.equal(readRetention(directory), 3);
  setRetention(null, directory);
  assert.equal(readRetention(directory), null);
});

test("filters narrow reads by time, host, session and kind in either order", (t) => {
  const directory = join(folder(t), "telemetry");
  writeEvents([
    { host: "codex", session, kind: "session", phase: "start", at: now - 3000 },
    { host: "claude", session: "other", kind: "skill", name: "design", at: now - 2000 },
    { host: "codex", session, kind: "command", name: "x", at: now - 1000 },
  ], directory);
  assert.equal(readEvents({ since: now - 2500 }, directory).length, 2);
  assert.equal(readEvents({ until: now - 1500 }, directory).length, 2);
  assert.equal(readEvents({ host: "claude" }, directory).length, 1);
  assert.equal(readEvents({ session }, directory).length, 2);
  assert.equal(readEvents({ kind: "skill" }, directory).length, 1);
  assert.deepEqual(readEvents({ descending: true }, directory).map((event) => event.at), [now - 1000, now - 2000, now - 3000]);
  assert.deepEqual(readClients(directory), ["claude", "codex"]);
  setRetention(1, directory);
  assert.deepEqual(readClients(directory), ["claude", "codex"]);
});

test("Claude turns without an id get one at the start and the latest start's id at the end", (t) => {
  const directory = join(folder(t), "telemetry");
  const claude = { host: "claude", session } as const;
  writeEvents([{ ...claude, kind: "turn", phase: "end", at: now - 5000 }], directory);
  writeEvents([{ ...claude, kind: "turn", phase: "start", at: now - 4000 }, { ...claude, kind: "turn", phase: "end", at: now - 3000 }], directory);
  const turns = readEvents({ kind: "turn" }, directory);
  assert.equal(turns[0]?.key, undefined);
  assert.match(turns[1]?.key ?? "", /^[a-f0-9]{64}$/);
  assert.equal(turns[2]?.key, turns[1]?.key);
  assert.equal(turns[2]?.durationMs, 1000);
});

test("Codex activations insert once per turn and skill, and only when the turn exists", (t) => {
  fakeHome(t);
  const turnKey = "turn-1";
  recordCodexActivation(session, turnKey, "design", now, "0.26.0");
  assert.equal(readEvents({ kind: "skill" }).length, 0);
  writeEvents([{ host: "codex", session, kind: "turn", phase: "start", key: turnKey, at: now - 100 }]);
  recordCodexActivation(session, turnKey, "design", now, "0.26.0");
  recordCodexActivation(session, turnKey, "design", now, "0.26.0");
  recordCodexActivation(session, turnKey, "audit", now);
  const events = readEvents();
  assert.equal(events.filter((event) => event.kind === "skill").length, 2);
  assert.equal(events.filter((event) => event.kind === "plugin-version").length, 1);
});

test("turn lookups answer from the store and fall back quietly when it cannot be read", { skip: skipWindows }, (t) => {
  const directory = join(folder(t), "telemetry");
  assert.equal(latestTurnKey("codex", session, now, directory), undefined);
  assert.equal(completedTurns("codex", session, directory), 0);
  writeEvents([
    { host: "codex", session, kind: "turn", phase: "start", key: "k1", at: now - 300 },
    { host: "codex", session, kind: "turn", phase: "end", key: "k1", at: now - 200 },
    { host: "codex", session, kind: "turn", phase: "start", key: "k2", at: now - 100 },
  ], directory);
  assert.equal(latestTurnKey("codex", session, now, directory), "k2");
  assert.equal(latestTurnKey("codex", session, now - 250, directory), "k1");
  assert.equal(latestTurnKey("codex", "other", now, directory), undefined);
  assert.equal(completedTurns("codex", session, directory), 1);
  chmodSync(directory, 0o755);
  assert.equal(latestTurnKey("codex", session, now, directory), undefined);
  assert.equal(completedTurns("codex", session, directory), 0);
  chmodSync(directory, 0o700);
});

test("reviews attach to retained sessions, update in place, expire with the session and skip damaged rows", (t) => {
  const directory = seeded(t);
  assert.equal(saveReview("codex", "ffffffffffffffff", { reason: "uncertain", skill: null }, directory), false);
  assert.equal(readReviews(directory).size, 0);
  assert.equal(saveReview("codex", session, { reason: "uncertain", skill: null }, directory), true);
  assert.equal(saveReview("codex", session, { reason: "skill-expected", skill: "design" }, directory), true);
  assert.deepEqual([...readReviews(directory)], [[`codex:${session}`, { reason: "skill-expected", skill: "design" }]]);
  raw(directory, (db) => db.prepare("INSERT INTO skill_reviews VALUES (?, ?, ?, ?)").run("codex", "broken", "bogus", null));
  assert.equal(readReviews(directory).size, 1);
  raw(directory, (db) => db.exec("DELETE FROM events"));
  assert.equal(readReviews(directory).size, 0);
  raw(directory, (db) => assert.equal(db.prepare("SELECT count(*) AS n FROM skill_reviews WHERE session = ?").get(session)?.n, 0));
});

test("a reader holding the whole database does not hide a write failure behind a hang", { skip: process.platform === "win32" && "Windows refuses to remove a folder while SQLite holds its file" }, (t) => {
  const directory = seeded(t);
  const blocker = new DatabaseSync(join(directory, "telemetry.sqlite"));
  t.after(() => blocker.close());
  blocker.exec("BEGIN IMMEDIATE");
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], directory), /locked|busy/i);
  blocker.exec("ROLLBACK");
  writeEvents([{ host: "codex", session, kind: "session", at: now }], directory);
  assert.equal([...iterateEvents({}, directory)].length, 2);
});

test("writes refuse events a store could not read back", (t) => {
  const directory = join(folder(t), "telemetry");
  const event = { host: "codex", session, kind: "session", at: now } as const;
  assert.throws(() => writeEvents([{ ...event, host: "nowhere" as never }], directory), /host or kind is unsupported/);
  assert.throws(() => writeEvents([{ ...event, kind: "nothing" as never }], directory), /host or kind is unsupported/);
  assert.throws(() => writeEvents([null as never], directory), /expected an object/);
  assert.throws(() => writeEvents([{ ...event, session: 5 as never }], directory), /must be strings/);
  assert.throws(() => writeEvents([{ ...event, at: -1 }], directory), /valid timestamp/);
  assert.throws(() => writeEvents([{ ...event, tokens: 1.5 }], directory), /safe integer/);
  writeEvents([], directory);
  assert.deepEqual(readEvents({}, directory), []);
});

test("a table rebuilt with loose column types is read defensively", (t) => {
  const directory = seeded(t);
  raw(directory, (db) => db.exec(`ALTER TABLE events RENAME TO strict_events;
    CREATE TABLE events (id INTEGER PRIMARY KEY, at, host, session, kind, name, phase, key, outcome, origin, duration_ms, tokens);`));
  const insert = (values: unknown[]) => raw(directory, (db) => {
    db.exec("DELETE FROM events");
    db.prepare("INSERT INTO events (at, host, session, kind, name, phase, key, outcome, origin, duration_ms, tokens) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(...(values as never[]));
  });
  insert([now, "codex", session, "session", null, null, null, null, null, null, null]);
  assert.equal(readEvents({}, directory).length, 1);
  insert(["later", "codex", session, "session", null, null, null, null, null, null, null]);
  assert.equal(readEvents({}, directory).length, 0);
  insert([now, 5, session, "session", null, null, null, null, null, null, null]);
  assert.throws(() => readEvents({}, directory), /Invalid telemetry event row/);
  insert([now, "codex", 5, "session", null, null, null, null, null, null, null]);
  assert.throws(() => readEvents({}, directory), /Invalid telemetry event row/);
  insert([now, "codex", session, 5, null, null, null, null, null, null, null]);
  assert.throws(() => readEvents({}, directory), /Invalid telemetry event row/);
  insert([now, "codex", session, "session", 5, null, null, null, null, null, null]);
  assert.throws(() => readEvents({}, directory), /event name/);
  insert([now, "codex", session, "turn", "n", "end", "k", "success", "agent", "slow", "many"]);
  const [turn] = readEvents({}, directory);
  assert.equal(turn?.durationMs, undefined);
  assert.equal(turn?.tokens, undefined);
});

test("a state folder that cannot be inspected is an error, not an empty store", { skip: skipWindows }, (t) => {
  const file = join(folder(t), "not-a-folder");
  writeFileSync(file, "");
  assert.throws(() => readEvents({}, join(file, "telemetry")), /ENOTDIR/);
});

test("a failed write rolls back, whether or not SQLite already ended the transaction", (t) => {
  const directory = seeded(t);
  const event = { host: "codex", session, kind: "session", at: now } as const;
  const count = () => [...iterateEvents({}, directory)].length;
  for (const action of ["ABORT", "ROLLBACK"]) {
    raw(directory, (db) => db.exec(`CREATE TRIGGER refuse_${action} BEFORE INSERT ON events BEGIN SELECT RAISE(${action}, 'refused'); END`));
    assert.throws(() => writeEvents([event], directory), /refused/);
    assert.equal(count(), 1);
    raw(directory, (db) => db.exec(`DROP TRIGGER refuse_${action}`));
  }
  writeEvents([event], directory);
  assert.equal(count(), 2);
});

test("opening a new store gives up with the busy error once another writer holds it past the budget", { skip: process.platform === "win32" && "Windows refuses to remove a folder while SQLite holds its file" }, (t) => {
  const directory = join(folder(t), "telemetry");
  mkdirSync(directory, { mode: 0o700 });
  const path = join(directory, "telemetry.sqlite");
  writeFileSync(path, "", { mode: 0o600 });
  const blocker = new DatabaseSync(path);
  t.after(() => blocker.close());
  blocker.exec("BEGIN EXCLUSIVE");
  assert.throws(() => writeEvents([{ host: "codex", session, kind: "session", at: now }], directory), /locked|busy/i);
});

test("overview derives only turn durations while the timeline retains tool timing and attribution", t => {
  const directory = folder(t);
  const scope = { host: "codex", session, turnKey: "t", actorKey: "a", role: "parent", attribution: "native", pluginVersion: "1.6.0" } as const;
  writeEvents([
    { ...scope, at: now - 100, kind: "turn", phase: "start", key: "turn" },
    { ...scope, at: now - 40, kind: "tool", phase: "start", key: "tool" },
    { ...scope, at: now - 10, kind: "tool", phase: "end", key: "tool", outcome: "failure" },
    { ...scope, at: now - 5, kind: "reference-read", name: "engineering/debugging", readEvidence: "access" },
    { ...scope, at: now, kind: "turn", phase: "end", key: "turn", tokens: 17 },
  ], directory);
  const since = now - 20;
  const timeline = readEvents({ since }, directory);
  assert.deepEqual(timeline.map(e => e.durationMs), [30, undefined, 100]);
  const overview = readEvents({ since, turnDurationsOnly: true }, directory);
  assert.deepEqual(overview, [{ ...timeline[0], durationMs: undefined }, ...timeline.slice(1)]);
  assert.equal(overview[1]?.readEvidence, "access");
  assert.equal(overview[2]?.tokens, 17);
});

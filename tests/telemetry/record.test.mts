import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { isDashboardCommand } from "../../hooks/telemetry/commands.mts";
import { iterateEvents, readEvents, readRetention, setRetention, writeEvents } from "../../hooks/telemetry/store.mts";

const entry = fileURLToPath(new URL("../../hooks/telemetry/record.mts", import.meta.url));
const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
const run = promisify(execFile);
const day = 86_400_000;

test("dashboard command aliases share one normalized predicate", () => {
  assert.equal(isDashboardCommand(" /AGENTKIT-DASHBOARD "), true);
  assert.equal(isDashboardCommand("Open Agentkit Dashboard"), true);
  assert.equal(isDashboardCommand("show agentkit stats"), false);
});

function directory(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), "agentkit-telemetry-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("persists only projected activity and hashes raw host identifiers", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  const session = { session_id: "secret-session", transcript_path: "/secret/transcript.jsonl", user_email: "secret@local.test" };
  recordHook("claude", { ...session, hook_event_name: "UserPromptSubmit", prompt: "a secret prompt" }, { at, stateDirectory });
  recordHook("claude", { ...session, hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "secret-tool", duration_ms: 45,
    tool_input: { command: "echo secret-argument" }, tool_response: { stdout: "secret-output" } }, { at: at + 10, stateDirectory });
  recordHook("claude", { ...session, hook_event_name: "Stop", last_assistant_message: "a secret answer" }, { at: at + 30, stateDirectory });

  const events = readEvents({}, stateDirectory);
  assert.deepEqual(events.map(({ kind, phase, name, outcome, durationMs }) => ({ kind, phase, name, outcome, durationMs })), [
    { kind: "turn", phase: "start", name: undefined, outcome: undefined, durationMs: undefined },
    { kind: "tool", phase: "end", name: "shell", outcome: "success", durationMs: 45 },
    { kind: "turn", phase: "end", name: undefined, outcome: undefined, durationMs: 30 },
  ]);
  assert.match(events[0]!.session, /^[a-f\d]{64}$/);
  assert.equal(events[0]!.session, events[1]!.session);
  assert.match(events[1]!.key!, /^[a-f\d]{64}$/);
  assert.equal(events[0]!.key, events[2]!.key);
  assert.doesNotMatch(readFileSync(join(stateDirectory, "telemetry.sqlite"), "utf8"), /secret|transcript\.jsonl/);
});

test("read-only telemetry queries leave an absent store absent", (t) => {
  const stateDirectory = directory(t);
  rmSync(stateDirectory, { recursive: true, force: true });
  assert.deepEqual(readEvents({}, stateDirectory), []);
  assert.equal(readRetention(stateDirectory), null);
  assert.equal(existsSync(stateDirectory), false);
});

test("telemetry reads reject a redirected store directory", (t) => {
  const root = directory(t);
  const target = join(root, "target");
  const redirected = join(root, "redirected");
  writeEvents([{ host: "codex", session: "one", kind: "tool", at: 1 }], target);
  symlinkSync(target, redirected, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => readEvents({}, redirected), /unsafe telemetry state permissions/);
});

test("telemetry reads skip hosts and kinds a newer Agentkit recorded, and keep the rows they know", (t) => {
  const stateDirectory = directory(t);
  writeEvents([{ host: "codex", session: "one", kind: "tool", at: 1 }, { host: "codex", session: "two", kind: "tool", at: 2 },
    { host: "codex", session: "three", kind: "tool", at: 3 }], stateDirectory);
  const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  db.prepare("UPDATE events SET kind = 'future-kind' WHERE session = 'one'").run();
  db.prepare("UPDATE events SET host = 'future-host' WHERE session = 'two'").run();
  db.close();
  // An older build must keep reading the rows it understands after a newer adapter wrote others.
  assert.deepEqual(readEvents({}, stateDirectory).map(event => event.session), ["three"]);
});

test("telemetry validates every write batch before opening the store", (t) => {
  const root = directory(t);
  const stateDirectory = join(root, "state");
  const valid = { host: "codex", session: "test", kind: "tool", at: 1 } as const;
  for (const [field, value] of [["at", Number.MAX_SAFE_INTEGER + 1], ["at", 8_640_000_000_000_001],
    ["durationMs", Infinity], ["tokens", 1.5]] as const) {
    assert.throws(() => writeEvents([valid, { ...valid, at: 2, [field]: value }], stateDirectory),
      new RegExp(`${field} must be a valid timestamp|${field} must be a safe integer`));
    assert.equal(existsSync(stateDirectory), false, field);
  }
  for (const [field, value] of [["session", 1], ["name", 1], ["key", 1]] as const) {
    assert.throws(() => writeEvents([{ ...valid, [field]: value } as never], stateDirectory), /must be strings/);
    assert.equal(existsSync(stateDirectory), false, field);
  }
  writeEvents([valid, { ...valid, at: 8_640_000_000_000_000, durationMs: Number.MAX_SAFE_INTEGER,
    tokens: Number.MAX_SAFE_INTEGER }], stateDirectory);
  assert.equal(readEvents({}, stateDirectory).length, 2);
});

test("telemetry transaction preserves the write and rollback failures", (t) => {
  const stateDirectory = directory(t);
  writeEvents([{ host: "codex", session: "session", kind: "tool", at: Date.now() }], stateDirectory);
  const database = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  database.exec("CREATE TRIGGER reject_event BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'write refused'); END");
  database.close();
  const originalExec = DatabaseSync.prototype.exec;
  const rollbackFailure = new Error("rollback refused");
  DatabaseSync.prototype.exec = function (statement: string) {
    if (statement === "ROLLBACK") throw rollbackFailure;
    return originalExec.call(this, statement);
  };
  t.after(() => { DatabaseSync.prototype.exec = originalExec; });
  assert.throws(() => writeEvents([{ host: "codex", session: "session", kind: "tool", at: Date.now() }], stateDirectory),
    (error) => error instanceof AggregateError && error.errors.length === 2 && error.errors[1] === rollbackFailure &&
      error.errors[0] instanceof Error && /write refused/.test(error.errors[0].message));
});

test("telemetry rejects negative event measurements before opening the store", (t) => {
  const stateDirectory = join(directory(t), "state");
  const valid = { host: "codex", session: "test", kind: "tool", at: 1 } as const;
  for (const [field, value] of [["at", -1], ["durationMs", -1], ["tokens", -1]] as const) {
    assert.throws(() => writeEvents([valid, { ...valid, at: 2, [field]: value }], stateDirectory),
      new RegExp(`${field} must be (?:a valid timestamp|a safe integer >= 0)`));
    assert.equal(existsSync(stateDirectory), false, field);
  }
});

test("telemetry rejects enum values before persisting any event in a batch", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  assert.throws(() => writeEvents([
    { at, host: "codex", session: "session", kind: "turn", phase: "start" },
    { at: at + 1, host: "codex", session: "session", kind: "turn", phase: "bogus" } as never,
  ], stateDirectory), /Invalid telemetry event 1: phase/);
  assert.deepEqual(readEvents({}, stateDirectory), []);
});

test("the recorder timestamp override uses the same safe-integer write contract", (t) => {
  const stateDirectory = join(directory(t), "state");
  assert.throws(() => recordHook("codex", { session_id: "chat", hook_event_name: "SessionStart" }, {
    at: Number.MAX_SAFE_INTEGER + 1, stateDirectory,
  }), /at must be a valid timestamp/);
  assert.equal(existsSync(stateDirectory), false);
});

test("counts confirmed Claude skills and named commands without inferring from a prompt", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  const base = { session_id: "chat" };
  const report = (input: Record<string, unknown>) => recordHook("claude", { ...base, ...input }, { at, stateDirectory });
  report({ hook_event_name: "UserPromptSubmit", prompt: "Please run /agentkit:frontend" });
  const invoked = { hook_event_name: "PostToolUse", tool_name: "Skill", tool_use_id: "skill-1", tool_input: { skill: "agentkit:engineering" } };
  report(invoked);
  report(invoked);
  report({ ...invoked, hook_event_name: "PostToolUseFailure", tool_use_id: "skill-2" });
  report({ ...invoked, tool_use_id: "skill-3", tool_input: { skill: "other-plugin:engineering" } });
  report({ hook_event_name: "UserPromptExpansion", command_name: "agentkit:audit", expansion_type: "slash_command", command_source: "plugin" });
  report({ hook_event_name: "UserPromptExpansion", command_name: "agentkit:engineering-mode", expansion_type: "slash_command", command_source: "plugin" });
  report({ hook_event_name: "UserPromptExpansion", command_name: "agentkit:frontend", expansion_type: "mcp_prompt" });
  assert.deepEqual(readEvents({}, stateDirectory).filter(({ kind }) => kind === "skill" || kind === "command").map(({ kind, name, origin }) => [kind, name, origin]), [
    ["skill", "engineering", "agent"], ["skill", "audit", "manual"], ["command", "engineering-mode", undefined],
  ]);
});

test("records skill file access apart from invocations and keeps supported Codex outcomes", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  const base = { session_id: "chat", turn_id: "turn" };
  const report = (input: Record<string, unknown>, delta = 0) => recordHook("codex", { ...base, ...input }, { at: at + delta, stateDirectory });
  report({ hook_event_name: "UserPromptSubmit", prompt: "$engineering" });
  const shell = { tool_name: "Bash", tool_use_id: "shell-1", tool_input: { command: `cat '${skill}'` } };
  report({ hook_event_name: "PreToolUse", ...shell }, 10);
  report({ hook_event_name: "PostToolUse", ...shell, tool_response: { exit_code: 0 } }, 35);
  report({ hook_event_name: "PostToolUse", ...shell, tool_use_id: "shell-2", tool_input: { command: `echo '${skill}'` } }, 40);
  report({ hook_event_name: "PostToolUse", tool_name: "mcp__service__describe", tool_use_id: "mcp-1", tool_response: { isError: true, content: [] } }, 45);
  report({ hook_event_name: "PostToolUse", tool_name: "mcp__service__describe", tool_use_id: "mcp-2", tool_response: { content: [] } }, 47);
  report({ hook_event_name: "Stop" }, 50);
  const events = readEvents({ host: "codex" }, stateDirectory);
  assert.deepEqual(events.filter(({ kind }) => kind === "skill-access" || kind === "skill").map(({ kind, name, origin }) => [kind, name, origin]),
    [["skill-access", "engineering", undefined], ["skill", "engineering", "agent"]]);
  const tools = events.filter(({ kind, phase }) => kind === "tool" && phase === "end");
  assert.deepEqual(tools.map(({ name, outcome, durationMs }) => [name, outcome, durationMs]), [
    ["shell", "success", 25], ["shell", undefined, undefined], ["mcp", "failure", undefined], ["mcp", "success", undefined],
  ]);
  assert.equal(events.at(-1)?.durationMs, 50);
});

test("counts explicit attributable Codex and Cursor selections as manual activity", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  const codex = { session_id: "chat", hook_event_name: "UserPromptSubmit" };
  const cursor = { conversation_id: "chat", hook_event_name: "beforeSubmitPrompt", attachments: [{ type: "file", file_path: skill }] };
  recordHook("codex", { ...codex, prompt: "$agentkit:design discuss scope", turn_id: "one" }, { at, stateDirectory });
  recordHook("codex", { ...codex, prompt: "Mention $agentkit:design without running it", turn_id: "two" }, { at, stateDirectory });
  recordHook("codex", { ...codex, prompt: "/agentkit-dashboard", turn_id: "local" }, { at, stateDirectory });
  recordHook("cursor", { ...cursor, prompt: "/engineering review this", generation_id: "one" }, { at, stateDirectory });
  recordHook("cursor", { ...cursor, prompt: "/design", generation_id: "two" }, { at, stateDirectory });
  recordHook("cursor", { ...cursor, prompt: "Mention /engineering in the docs", generation_id: "three" }, { at, stateDirectory });
  const events = readEvents({}, stateDirectory);
  assert.deepEqual(events.filter(({ kind }) => kind === "skill").map(({ host, name, origin }) => [host, name, origin]), [
    ["codex", "design", "manual"], ["cursor", "engineering", "manual"],
  ]);
  assert.deepEqual(events.filter(({ kind }) => kind === "command").map(({ name }) => name), ["dashboard"]);
  assert.equal(events.filter(({ kind }) => kind === "turn").length, 5);
});

test("records Cursor responses with reported timing and attributes Agentkit subagents", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  const base = { conversation_id: "chat", generation_id: "gen", user_email: "secret@local.test" };
  const report = (input: Record<string, unknown>, delta = 0) => recordHook("cursor", { ...base, ...input }, { at: at + delta, stateDirectory });
  report({ hook_event_name: "sessionStart", session_id: "another-id" });
  report({ hook_event_name: "beforeSubmitPrompt", prompt: "private" }, 1);
  report({ hook_event_name: "subagentStart", parent_conversation_id: "chat", conversation_id: "child", subagent_id: "subagent-1", subagent_type: "agentkit:scout" }, 2);
  report({ hook_event_name: "postToolUse", tool_name: "Read", tool_use_id: "tool-1", tool_input: { path: skill }, duration: 17 }, 30);
  report({ hook_event_name: "postToolUseFailure", tool_name: "Shell", tool_use_id: "tool-2", duration: 4, failure_type: "timeout" }, 35);
  report({ hook_event_name: "subagentStop", subagent_id: "subagent-1", subagent_type: "agentkit:scout", status: "completed", duration_ms: 24 }, 40);
  report({ hook_event_name: "subagentStart", subagent_id: "subagent-2", subagent_type: "agentkit:web-researcher" }, 41);
  report({ hook_event_name: "stop", status: "completed" }, 45);
  report({ hook_event_name: "stop", status: "error", generation_id: "two" }, 55);
  const events = readEvents({}, stateDirectory);
  assert.equal(new Set(events.map(({ session }) => session)).size, 1);
  assert.deepEqual(events.filter(({ kind }) => kind === "subagent" || kind === "skill-access").map(({ kind, name, phase, durationMs }) => [kind, name, phase, durationMs]), [
    ["subagent", "scout", "start", undefined], ["skill-access", "engineering", undefined, undefined], ["subagent", "scout", "end", 24],
    ["subagent", "web-researcher", "start", undefined],
  ]);
  assert.deepEqual(events.filter(({ kind }) => kind === "tool").map(({ outcome, durationMs }) => [outcome, durationMs]), [["success", 17], ["failure", 4]]);
  assert.deepEqual(events.filter(({ kind, phase }) => kind === "turn" && phase === "end").map(({ outcome }) => outcome),
    [undefined, "failure"]);
});

test("retains history by default and applies a persisted retention cutoff only when set", (t) => {
  const stateDirectory = directory(t);
  const now = Date.now();
  const base = { kind: "skill", name: "engineering", phase: "end", host: "codex", session: "test" } as const;
  writeEvents([{ ...base, at: now - 720 * day }, { ...base, at: now - 2 * day }, { ...base, at: now - day }], stateDirectory);
  assert.equal(readRetention(stateDirectory), null);
  assert.equal(readEvents({}, stateDirectory).length, 3);
  assert.equal(readEvents({ since: now - 2 * day, until: now - day, session: "test" }, stateDirectory).length, 1);
  const clock = t.mock.method(Date, "now", () => now);
  setRetention(2, stateDirectory);
  assert.equal(readRetention(stateDirectory), 2);
  assert.deepEqual(readEvents({}, stateDirectory).map(({ at }) => at), [now - 2 * day, now - day]);
  using db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  db.prepare("INSERT INTO events (at, host, session, kind) VALUES (?, 'codex', 'test', 'skill')").run(now - 720 * day);
  assert.equal(db.prepare("SELECT count(*) AS count FROM events").get()?.count, 3);
  clock.mock.mockImplementation(() => now + 1);
  assert.deepEqual(readEvents({}, stateDirectory).map(({ at }) => at), [now - day]);
  assert.equal(db.prepare("SELECT count(*) AS count FROM events").get()?.count, 3);
  writeEvents([{ ...base, at: now - 720 * day }], stateDirectory);
  assert.equal(readEvents({}, stateDirectory).length, 1);
  assert.throws(() => setRetention(0, stateDirectory));
  setRetention(null, stateDirectory);
  writeEvents([{ ...base, at: now - 720 * day }], stateDirectory);
  assert.equal(readRetention(stateDirectory), null);
  assert.equal(readEvents({}, stateDirectory).length, 2);
});

test("refuses telemetry state with permissions shared with other users", { skip: process.platform === "win32" }, (t) => {
  const stateDirectory = directory(t);
  readRetention(stateDirectory);
  chmodSync(stateDirectory, 0o750);

  assert.throws(() => readRetention(stateDirectory), /unsafe telemetry state permissions/);
});

test("retention reads fail clearly when the singleton setting is missing", (t) => {
  const stateDirectory = directory(t);
  writeEvents([{ host: "codex", session: "test", kind: "turn", at: Date.now() }], stateDirectory);
  using db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  db.exec("DELETE FROM settings WHERE id = 1");
  assert.throws(() => readRetention(stateDirectory), /retention setting is missing or invalid/);
});

test("telemetry readers wait for a first writer to publish schema version one", async (t) => {
  const stateDirectory = directory(t);
  const path = join(stateDirectory, "telemetry.sqlite");
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(workerData.path);
    parentPort.postMessage("created");
    const signal = new Int32Array(workerData.signal);
    if (Atomics.wait(signal, 0, 0, 5000) === "timed-out") throw new Error("reader did not release schema writer");
    db.exec("CREATE TABLE settings (id INTEGER PRIMARY KEY, retention_days INTEGER); INSERT INTO settings VALUES (1, NULL); PRAGMA user_version = 1;");
    Atomics.store(signal, 0, 2);
    Atomics.notify(signal, 0);
    db.close();
  `, { eval: true, workerData: { path, signal: signal.buffer } });
  let workerExited = false;
  worker.once("exit", () => { workerExited = true; });
  t.after(async () => {
    if (!workerExited) await worker.terminate();
  });
  let messageTimeout: NodeJS.Timeout;
  await Promise.race([
    once(worker, "message"),
    new Promise<never>((_, reject) => {
      messageTimeout = setTimeout(() => reject(new Error("schema writer did not create the database in time")), 5_000);
      messageTimeout.unref();
    }),
  ]).finally(() => clearTimeout(messageTimeout!));
  chmodSync(path, 0o600);
  const originalWait = Atomics.wait;
  let observedRetry = false;
  let retryCount = 0;
  Atomics.wait = ((array: Int32Array, index: number, value: number, timeout?: number) => {
    observedRetry = true;
    if (++retryCount === 2) {
      Atomics.store(signal, 0, 1);
      Atomics.notify(signal, 0);
      assert.notEqual(originalWait(signal, 0, 1, 5_000), "timed-out", "schema writer should publish its schema");
    }
    return originalWait(array, index, value, retryCount === 1 ? 1_050 : timeout);
  }) as typeof Atomics.wait;
  const readStartedAt = performance.now();
  try {
    assert.equal(readRetention(stateDirectory), null);
  } finally {
    Atomics.wait = originalWait;
  }
  assert.equal(observedRetry, true, "reader should retry after observing schema version zero");
  assert.ok(performance.now() - readStartedAt >= 1_000, "schema publication should take longer than the writer open deadline");
  let exitTimeout: NodeJS.Timeout;
  const [exitCode] = await Promise.race([
    once(worker, "exit"),
    new Promise<never>((_, reject) => {
      exitTimeout = setTimeout(() => reject(new Error("schema writer did not exit in time")), 5_000);
      exitTimeout.unref();
    }),
  ]).finally(() => clearTimeout(exitTimeout!)) as [number];
  assert.equal(exitCode, 0);
});

test("telemetry readers bound a database that remains at schema version zero", (t) => {
  const stateDirectory = directory(t);
  const path = join(stateDirectory, "telemetry.sqlite");
  new DatabaseSync(path).close();
  chmodSync(path, 0o600);
  assert.throws(() => readRetention(stateDirectory), /initialization did not finish before the read deadline/);
});

test("legacy event timestamps outside the JavaScript Date range are omitted from reads", (t) => {
  const stateDirectory = directory(t);
  writeEvents([{ host: "codex", session: "extreme", kind: "tool", phase: "end", at: 1 }], stateDirectory);
  const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  db.prepare("UPDATE events SET at = ?").run(8_640_000_000_000_001);
  db.close();
  const events = readEvents({ host: "codex", session: "extreme" }, stateDirectory);
  assert.equal(events.length, 0);
});

test("a dashboard scan does not block a hook recording a new event", (t) => {
  const stateDirectory = directory(t);
  const at = Date.now();
  const event = { kind: "skill", name: "engineering", host: "codex", session: "test", at } as const;
  writeEvents([event, event], stateDirectory);
  const scan = iterateEvents({}, stateDirectory);
  try {
    assert.equal(scan.next().done, false);
    writeEvents([{ ...event, at: at + 1 }], stateDirectory);
    assert.equal([...scan].length, 1);
    assert.equal(readEvents({}, stateDirectory).length, 3);
  } finally {
    scan.return(undefined);
  }
});

test("concurrent first hooks create a single database with de-duplicated events", async (t) => {
  const stateRoot = directory(t);
  const env = { ...process.env, XDG_STATE_HOME: stateRoot };
  await Promise.all(Array.from({ length: 12 }, (_, index) => run(process.execPath, ["--input-type=module", "-e", `
    import { recordHook } from ${JSON.stringify(new URL("../../hooks/telemetry/record.mts", import.meta.url).href)};
    recordHook('codex', { session_id: 'chat', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'tool-${index % 7}' });
  `], { env })));
  assert.equal(readEvents({}, join(stateRoot, "agentkit", "telemetry")).length, 7);
});

test("initialization retries when another connection holds the first write lock", async (t) => {
  const stateDirectory = directory(t);
  const buffer = new SharedArrayBuffer(4);
  const worker = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const { DatabaseSync } = require("node:sqlite");
    require("node:fs").closeSync(require("node:fs").openSync(workerData.path, "wx", 0o600));
    const db = new DatabaseSync(workerData.path);
    db.exec("PRAGMA journal_mode = WAL; BEGIN IMMEDIATE");
    const signal = new Int32Array(workerData.signal);
    parentPort.postMessage("locked");
    Atomics.wait(signal, 0, 0, 5000);
    db.exec("ROLLBACK");
    db.close();
  `, { eval: true, workerData: { path: join(stateDirectory, "telemetry.sqlite"), signal: buffer } });
  const exit = once(worker, "exit");
  await once(worker, "message");
  const signal = new Int32Array(buffer);
  const release = () => {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  };
  let observedBusy = false;
  const exec = DatabaseSync.prototype.exec;
  t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
    try {
      return exec.call(this, sql);
    } catch (error) {
      if (sql === "BEGIN IMMEDIATE" && (error as { errcode?: number }).errcode === 5) {
        observedBusy = true;
        release();
      }
      throw error;
    }
  });
  const event = { kind: "tool", name: "shell", host: "codex", session: "test", at: Date.now() } as const;
  try {
    writeEvents([event], stateDirectory);
  } finally {
    release();
    assert.deepEqual(await exit, [0]);
  }
  assert.equal(observedBusy, true);
  assert.equal(readEvents({}, stateDirectory).length, 1);
});

test("an event write retries when another writer outlasts the busy timeout", async (t) => {
  const stateDirectory = directory(t);
  const event = { kind: "tool", name: "shell", host: "codex", session: "test", at: Date.now() } as const;
  writeEvents([event], stateDirectory);
  const worker = new Worker(`
    const { parentPort, workerData } = require("node:worker_threads");
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(workerData.path);
    db.exec("BEGIN IMMEDIATE");
    parentPort.postMessage("locked");
    // Hold the write lock past the 500 ms busy timeout but inside the retry budget.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700);
    db.exec("ROLLBACK");
    db.close();
  `, { eval: true, workerData: { path: join(stateDirectory, "telemetry.sqlite") } });
  const exit = once(worker, "exit");
  await once(worker, "message");
  const started = performance.now();
  try {
    writeEvents([{ ...event, at: event.at + 1 }], stateDirectory);
  } finally {
    assert.deepEqual(await exit, [0]);
  }
  assert.ok(performance.now() - started >= 500);
  assert.equal(readEvents({}, stateDirectory).length, 2);
});

test("malformed events and storage errors do not fail the hook or emit a decision", (t) => {
  const stateRoot = directory(t);
  writeFileSync(join(stateRoot, "agentkit"), "unavailable");
  const env = { ...process.env, XDG_STATE_HOME: stateRoot };
  for (const input of ["not json", JSON.stringify({ hook_event_name: "SessionStart", session_id: "chat" })]) {
    const result = spawnSync(process.execPath, [entry, "claude"], { encoding: "utf8", env, input });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "");
  }
});

test("Codex router activation counts each skill once per turn and preserves manual attribution", async t => {
  const state = directory(t);
  const stateDirectory = join(state, "agentkit", "telemetry");
  const env = { ...process.env, XDG_STATE_HOME: state, CODEX_THREAD_ID: "activation-chat" };
  async function submit(turn: string, prompt: string) {
    const result = spawnSync(process.execPath, [entry, "codex"], { env, encoding: "utf8", input: JSON.stringify({
      hook_event_name: "UserPromptSubmit", session_id: env.CODEX_THREAD_ID, turn_id: turn, prompt,
    }) });
    const text = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    const token = /--activate ([0-9a-f]{64})/.exec(text)?.[1];
    assert.ok(token);
    return token;
  }
  const first = await submit("one", "$agentkit:engineering");
  async function activate(turn: string, name: string) {
    const { stdout } = await run(process.execPath, [entry, "--activate", turn, name], { env });
    assert.match(stdout, new RegExp("name: " + name));
  }
  await Promise.all([activate(first, "frontend"), activate(first, "frontend"), activate(first, "engineering"), activate(first, "writing")]);
  await activate(await submit("two", "continue"), "frontend");
  const calls = readEvents({}, stateDirectory).filter(e => e.kind === "skill");
  assert.deepEqual(calls.map(e => [e.name, e.origin]).sort(), [
    ["engineering", "manual"], ["frontend", "agent"], ["frontend", "agent"], ["writing", "agent"],
  ]);
});

test("projects a successful reference read and its subagent to local catalog identifiers", t => {
  const stateDirectory = directory(t);
  const reference = fileURLToPath(new URL("../../skills/frontend/references/workflow.md", import.meta.url));
  const read = { hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: reference },
    session_id: "private-chat", agent_type: "agentkit:scout", agent_id: "private-agent", tool_use_id: "reference-read" };
  recordHook("claude", read, { stateDirectory });
  recordHook("claude", read, { stateDirectory });
  recordHook("claude", { ...read, hook_event_name: "PostToolUseFailure", tool_use_id: "failed" }, { stateDirectory });
  const evidence = readEvents({}, stateDirectory).filter(event => event.kind === "reference-read" || event.kind === "subagent-reference");
  assert.deepEqual(evidence.map(({ kind, name }) => [kind, name]), [["reference-read", "frontend/workflow"], ["subagent-reference", "frontend/scout"]]);
});

test("counts every reference read inside a compound shell command, from any Agentkit install", t => {
  const stateDirectory = directory(t);
  const home = directory(t);
  const install = (folder: string, name: string) => {
    const base = join(home, folder);
    mkdirSync(join(base, ".codex-plugin"), { recursive: true });
    mkdirSync(join(base, "skills", "writing", "references"), { recursive: true });
    writeFileSync(join(base, ".codex-plugin", "plugin.json"), JSON.stringify({ name }));
    writeFileSync(join(base, "skills", "writing", "references", "prose.md"), "# Prose\n");
    return base;
  };
  const older = install("RUNNER~1/agentkit/0.20.0", "agentkit");
  const stranger = install("other-plugin", "other");
  const reference = (skill: string, name: string) => fileURLToPath(new URL(`../../skills/${skill}/references/${name}.md`, import.meta.url));
  const command = [
    `for skill in design engineering; do node record.mjs --activate key "$skill"; cat "${skill}"; done`,
    `cat ${reference("engineering", "verification")} && sed -n '1,200p' '${reference("engineering", "tdd")}' | head -n 40`,
    `nl -ba ${older}/skills/writing/references/prose.md 2>/dev/null; cat ${stranger}/skills/writing/references/prose.md`,
    `rg -n rule ${reference("engineering", "debugging")}; echo ${reference("engineering", "branch-hygiene")}`,
    `cat ${reference("engineering", "verification")} > ${reference("engineering", "branch-hygiene")}`,
  ].join("\n");
  recordHook("codex", { hook_event_name: "PostToolUse", session_id: "chat", turn_id: "turn", tool_name: "Bash", tool_use_id: "compound",
    tool_input: { command }, tool_response: { exit_code: 0 } }, { stateDirectory });
  const events = readEvents({}, stateDirectory);
  assert.deepEqual(events.filter(event => event.kind === "reference-read").map(event => event.name),
    ["engineering/verification", "engineering/tdd", "writing/prose"]);
  assert.deepEqual(events.filter(event => event.kind === "skill-access").map(event => event.name), ["engineering"]);

  const cacheState = directory(t);
  const cached = install("cache\\agentkit", "agentkit");
  recordHook("codex", { hook_event_name: "PostToolUse", session_id: "chat", tool_name: "Bash",
    tool_input: { command: `FILE="${cached}/skills/writing/references/prose.md"; cat "$FILE"` },
    tool_response: { exit_code: 0 } }, { stateDirectory: cacheState });
  const [last] = readEvents({ kind: "reference-read" }, cacheState);
  assert.equal(last?.readEvidence, "mention");
  assert.equal(last?.name, "writing/prose");
});

test("does not resolve shell paths from the environment", t => {
  const stateDirectory = directory(t);
  const previous = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const home = mkdtempSync(join(tmpdir(), "agentkit-home-"));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(home, { recursive: true, force: true });
  });
  const reference = fileURLToPath(new URL("../../skills/writing/references/prose.md", import.meta.url));
  mkdirSync(join(home, "kit"));
  symlinkSync(fileURLToPath(new URL("../../skills", import.meta.url)), join(home, "kit", "skills"), "junction");
  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  assert.ok(existsSync(reference));
  recordHook("codex", { hook_event_name: "PostToolUse", session_id: "chat", turn_id: "turn", tool_name: "Bash", tool_use_id: "home",
    tool_input: { command: "head -45 ~/kit/skills/writing/references/prose.md; cat $HOME/kit/skills/writing/references/prose.md" },
    tool_response: { exit_code: 0 } }, { stateDirectory });
  assert.deepEqual(readEvents({}, stateDirectory).filter(event => event.kind === "reference-read").map(event => [event.name, event.readEvidence]), [[undefined, "unresolved"]]);
});

test("expands brace lists in shell reads and counts a direct router read as one load per turn", t => {
  const stateDirectory = directory(t);
  const skills = fileURLToPath(new URL("../../skills", import.meta.url));
  const report = (turn: string, use: string, command: string) => recordHook("codex", { hook_event_name: "PostToolUse", session_id: "chat",
    turn_id: turn, tool_name: "Bash", tool_use_id: use, tool_input: { command }, tool_response: { exit_code: 0 } }, { stateDirectory });
  report("one", "a", `cat ${skills}/design/{SKILL.md,references/feature-work.md} ${skills}/engineering/references/{tdd,debugging}.md`);
  report("one", "b", `sed -n '1,80p' ${skills}/design/SKILL.md`);
  report("one", "c", `cat "${skills}/{writing}/SKILL.md" ${skills}/engineering/references/{tdd..debugging}.md`);
  report("two", "d", `head -n 20 ${skills}/design/SKILL.md`);
  const events = readEvents({}, stateDirectory);
  assert.deepEqual(events.filter(event => event.kind === "reference-read").map(event => event.name),
    ["design/feature-work", "engineering/tdd", "engineering/debugging"]);
  assert.deepEqual(events.filter(event => event.kind === "skill").map(event => [event.name, event.origin]),
    [["design", "agent"], ["design", "agent"]]);
  assert.equal(events.filter(event => event.kind === "skill-access").length, 3);
});

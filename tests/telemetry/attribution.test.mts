import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { readEvents, writeEvents } from "../../hooks/telemetry/store.mts";

function directory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-attribution-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("children retain separate activations and only the reading child gets evidence", (t) => {
  const stateDirectory = directory(t);
  const base = { session_id: "session", turn_id: "turn" };
  const send = (payload: Record<string, unknown>) => recordHook("codex", { ...base, ...payload }, { stateDirectory });
  send({ hook_event_name: "UserPromptSubmit" });
  for (const agent_id of ["child-a", "child-b", "child-a"]) {
    send({ hook_event_name: "SkillActivated", skill: "agentkit:engineering", agent_id });
  }
  send({ hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: join(process.cwd(), "skills/engineering/references/debugging.md") }, agent_id: "child-b" });
  const events = readEvents({}, stateDirectory);
  const skills = events.filter(e => e.kind === "skill");
  const reads = events.filter(e => e.kind === "reference-read");
  const tools = events.filter(e => e.kind === "tool");
  assert.equal(tools.length, 1);
  assert.equal(tools[0]?.actorKey, reads[0]?.actorKey);
  assert.equal(tools[0]?.role, "subagent");
  assert.equal(skills.length, 2);
  assert.notEqual(skills[0]?.actorKey, skills[1]?.actorKey);
  assert.ok(skills.every(e => e.role === "subagent" && e.turnKey && e.pluginVersion));
  assert.equal(reads[0]?.actorKey, skills[1]?.actorKey);
  assert.equal(reads[0]?.readEvidence, "access");
});

function legacyStore(dir: string) {
  const db = new DatabaseSync(join(dir, "telemetry.sqlite"));
  db.exec(`CREATE TABLE events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, host TEXT NOT NULL, session TEXT NOT NULL,
    kind TEXT NOT NULL, name TEXT, phase TEXT, key TEXT, outcome TEXT, origin TEXT, duration_ms INTEGER, tokens INTEGER) STRICT;
    CREATE UNIQUE INDEX events_by_operation ON events (host, session, kind, key, coalesce(phase, '')) WHERE key IS NOT NULL;
    CREATE TABLE settings (id INTEGER PRIMARY KEY, retention_days INTEGER) STRICT;
    INSERT INTO settings VALUES (1, NULL); PRAGMA user_version=1;
    INSERT INTO events(at,host,session,kind,key) VALUES (1,'codex','old','session','seed');`);
  chmodSync(join(dir, "telemetry.sqlite"), 0o600);
  return db;
}

test("legacy read is nonmigrating and writes add nullable context", (t) => {
  const dir = directory(t);
  const db = legacyStore(dir);
  assert.equal(readEvents({}, dir)[0]?.turnKey, undefined);
  assert.equal(db.prepare("PRAGMA table_info(events)").all().some(c => c.name === "turn_key"), false);
  writeEvents([{ at: 2, host: "codex", session: "new", kind: "turn", turnKey: "t", actorKey: "a", role: "parent", attribution: "native", pluginVersion: "1.0.0" }], dir);
  assert.equal(readEvents({}, dir)[1]?.actorKey, "a");
  db.prepare("INSERT INTO events(at,host,session,kind) VALUES (3,'codex','old','session')").run();
  assert.equal(readEvents({}, dir).length, 3);
  db.close();
});

test("shell evidence never guesses dynamic values or records failed commands", (t) => {
  const stateDirectory = directory(t);
  const path = join(process.cwd(), "skills/engineering/references/debugging.md");
  for (const [command, code] of [[`FILE="${path}"; cat "$FILE"`, 0], [`cat "$DYNAMIC"`, 0], [`head "${path}"`, 1], [`echo "${path}"`, 0]] as const) {
    recordHook("codex", { session_id: "s", turn_id: "t", hook_event_name: "PostToolUse", tool_name: "Bash",
      tool_input: { command }, tool_response: { exit_code: code } }, { stateDirectory });
  }
  const reads = readEvents({}, stateDirectory).filter(e => e.kind === "reference-read");
  assert.deepEqual(reads.map(e => e.readEvidence), ["mention", "unresolved"]);
});

test("write path rejects invalid optional context", (t) => {
  const dir = directory(t);
  assert.throws(() => writeEvents([{ at: 1, host: "codex", session: "s", kind: "turn", role: "invented" as never }], dir), /role/);
});

test("Codex shell status headers distinguish successful mentions from failures", (t) => {
  const stateDirectory = directory(t);
  const path = join(process.cwd(), "skills/engineering/references/debugging.md");
  for (const response of ["Process exited with code 0\nFinal output:\ncontents", "Exit code: 2\nfailed", "unreported"]) {
    recordHook("codex", { session_id: "s", turn_id: "t", hook_event_name: "PostToolUse", tool_name: "Bash",
      tool_input: { command: `head "${path}"` }, tool_response: response }, { stateDirectory });
  }
  assert.deepEqual(readEvents({}, stateDirectory).filter(e => e.kind === "reference-read").map(e => e.readEvidence), ["mention", "unverified"]);
});

test("inferred turns and unidentified children remain distinguishable", (t) => {
  const stateDirectory = directory(t);
  recordHook("kiro", { session_id: "s", hook_event_name: "UserPromptSubmit" }, { stateDirectory });
  recordHook("kiro", { session_id: "s", hook_event_name: "PostToolUse", tool_name: "Read", agent_name: "scout",
    tool_input: { file_path: join(process.cwd(), "skills/engineering/references/debugging.md") } }, { stateDirectory });
  const read = readEvents({}, stateDirectory).find(e => e.kind === "reference-read");
  assert.equal(read?.attribution, "inferred");
  assert.equal(read?.role, "subagent");
  assert.equal(read?.actorKey, undefined);
});

test("interrupted real migration releases waiting legacy and upgraded writers", { timeout: 10_000 }, async (t) => {
  const dir = directory(t);
  const path = join(dir, "telemetry.sqlite");
  legacyStore(dir).close();
  const store = new URL("../../hooks/telemetry/store.mts", import.meta.url).href;
  const launch = async (name: string, marker: string, script: string, arg: string) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", script, arg], { stdio: "pipe" });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", chunk => { stderr += chunk; });
    const closed = once(child, "close");
    const checkExit = async () => {
      const [code, signal] = await closed;
      if (code !== 0) assert.fail(`${name} exited with ${signal ?? code}\n${stderr}`);
    };
    const ready = await Promise.race([once(child.stdout, "data"), checkExit()]);
    assert.ok(ready, `${name} exited before reporting ${marker}\n${stderr}`);
    assert.equal(String(ready[0]), marker, name);
    return { child, checkExit };
  };
  const crash = await launch("migrator", "locked", `
    import { DatabaseSync } from 'node:sqlite';
    import { writeSync, readSync } from 'node:fs';
    import { writeEvents } from ${JSON.stringify(store)};
    const exec = DatabaseSync.prototype.exec;
    DatabaseSync.prototype.exec = function(sql) {
      const result = exec.call(this, sql);
      if (sql.startsWith('ALTER TABLE events ADD COLUMN')) {
        writeSync(1, 'locked');
        readSync(0, Buffer.alloc(1));
        process.exit(0);
      }
      return result;
    };
    writeEvents([{at:2,host:'codex',session:'s',kind:'skill',key:'once'}], process.argv[1]);
  `, dir);
  const legacy = await launch("legacy writer", "busy", `
    import { DatabaseSync } from 'node:sqlite';
    import { writeSync, readSync } from 'node:fs';
    const db = new DatabaseSync(process.argv[1], {timeout:0});
    const insert = db.prepare("INSERT INTO events(at,host,session,kind,key) VALUES (3,'codex','s','command','legacy')");
    try { insert.run(); throw Error('expected lock'); } catch (e) {
      if ((e.errcode & 255) !== 5) throw e;
    }
    writeSync(1, 'busy');
    readSync(0, Buffer.alloc(1));
    db.exec('PRAGMA busy_timeout=3000');
    insert.run();
    db.close();
  `, path);
  const modern = await launch("upgraded writer", "busy", `
    import { writeSync } from 'node:fs';
    import { writeEvents } from ${JSON.stringify(store)};
    import { DatabaseSync } from 'node:sqlite';
    const exec = DatabaseSync.prototype.exec;
    DatabaseSync.prototype.exec = function(sql) {
      if (sql !== 'BEGIN IMMEDIATE') return exec.call(this, sql);
      DatabaseSync.prototype.exec = exec;
      // Probe the lock immediately so signalling the parent leaves the retry budget intact.
      const { timeout } = this.prepare('PRAGMA busy_timeout').get();
      exec.call(this, 'PRAGMA busy_timeout=0');
      try { return exec.call(this, sql); }
      catch (error) {
        if ((error.errcode & 255) === 5) writeSync(1, 'busy');
        throw error;
      } finally {
        exec.call(this, 'PRAGMA busy_timeout=' + timeout);
      }
    };
    for (let i=0;i<5;i++) writeEvents([{at:2,host:'codex',session:'s',kind:'skill',key:'once',turnKey:'t'}],process.argv[1]);
  `, dir);
  crash.child.stdin.write("x");
  await crash.checkExit();
  legacy.child.stdin.write("x");
  await Promise.all([legacy.checkExit(), modern.checkExit()]);
  assert.deepEqual(readEvents({}, dir).map(e => e.key), ["seed", "once", "legacy"]);
});

test("quoted shell separators cannot fabricate a reference read", (t) => {
  const stateDirectory = directory(t);
  const path = join(process.cwd(), "skills/engineering/references/debugging.md");
  for (const command of [`echo 'text; cat ${path}'`, `echo "$(echo x; cat ${path})"`, `FILE="${path}"; FILE=$SECRET; cat "$FILE"`]) {
    recordHook("codex", { session_id: "s", hook_event_name: "PostToolUse", tool_name: "Bash",
      tool_input: { command }, tool_response: { exit_code: 0 } }, { stateDirectory });
  }
  assert.equal(readEvents({}, stateDirectory).filter(e => e.kind === "reference-read" && e.name).length, 0);
});

test("status-less Codex shell paths are unverified and never activate routers", (t) => {
  const stateDirectory = directory(t);
  const reference = join(process.cwd(), "skills/engineering/references/debugging.md");
  const router = join(process.cwd(), "skills/engineering/SKILL.md");
  recordHook("codex", { session_id: "s", turn_id: "t", hook_event_name: "PostToolUse", tool_name: "Bash",
    tool_input: { command: `cat "${reference}" "${router}"` } }, { stateDirectory });
  const events = readEvents({}, stateDirectory);
  assert.deepEqual(events.filter(e => e.kind === "reference-read").map(e => [e.name, e.readEvidence]),
    [["engineering/debugging", "unverified"]]);
  assert.equal(events.some(e => e.kind === "skill"), false);
  assert.equal(events.find(e => e.kind === "skill-access")?.readEvidence, "unverified");
});

test("conditional assignments and substitutions cannot establish literal paths", (t) => {
  const path = join(process.cwd(), "skills/engineering/references/debugging.md");
  for (const command of ['FILE=$(cat "$PATH_TO_REFERENCE")', 'FILE=$(pwd); cat "$FILE"', `FILE=/dev/null; true || FILE="${path}"; cat "$FILE"`, `cat "$(echo "${path}")"`]) {
    const stateDirectory = directory(t);
    recordHook("codex", { session_id: "s", hook_event_name: "PostToolUse", tool_name: "Bash",
      tool_input: { command }, tool_response: { exit_code: 0 } }, { stateDirectory });
    const reads = readEvents({}, stateDirectory).filter(e => e.kind === "reference-read");
    assert.deepEqual(reads.map(e => [e.readEvidence, e.name]), [["unresolved", undefined]], command);
  }
});

test("explicit Codex activations share native actor keys without collapsing siblings", async (t) => {
  const stateDirectory = directory(t);
  const { hash, recordCodexActivation } = await import("../../hooks/telemetry/store.mts");
  const session = hash("codex", "s");
  const turn = hash(session, "t");
  recordHook("codex", { hook_event_name: "UserPromptSubmit", session_id: "s", turn_id: "t" }, { stateDirectory });
  for (const id of ["a", "b"]) {
    const actor = hash(session, "actor", id);
    recordCodexActivation(session, turn, "engineering", Date.now(), "1.2.3", actor, stateDirectory);
    recordHook("codex", { hook_event_name: "SkillActivated", session_id: "s", turn_id: "t",
      agent_id: id, skill: "agentkit:engineering" }, { stateDirectory });
  }
  const skills = readEvents({}, stateDirectory).filter(e => e.kind === "skill");
  assert.equal(skills.length, 2);
  assert.ok(skills.every(e => e.actorKey));
  assert.notEqual(skills[0]?.actorKey, skills[1]?.actorKey);
});

test("Codex hook passes the native actor key to the actual activation entry point", async (t) => {
  const home = directory(t);
  const stateDirectory = join(home, "agentkit", "telemetry");
  const run = promisify(execFile);
  const recorder = new URL("../../hooks/telemetry/record.mts", import.meta.url).href;
  const env = { ...process.env, XDG_STATE_HOME: home, CODEX_THREAD_ID: "s" };
  const payload = { hook_event_name: "UserPromptSubmit", session_id: "s", turn_id: "t", agent_id: "child" };
  const { stdout } = await run(process.execPath, ["--input-type=module", "-e", `
    import { main } from ${JSON.stringify(recorder)};
    import { Readable } from 'node:stream';
    await main(['node','record','codex'], Readable.from([${JSON.stringify(JSON.stringify(payload))}]));
  `], { env });
  const context = JSON.parse(stdout).hookSpecificOutput.additionalContext as string;
  const match = /--activate ([a-f0-9]{64}) SKILL_NAME ([a-f0-9]{64})/.exec(context);
  assert.ok(match);
  await run(process.execPath, ["--input-type=module", "-e", `
    import { main } from ${JSON.stringify(recorder)};
    await main(['node','record','--activate',${JSON.stringify(match[1])},'engineering',${JSON.stringify(match[2])}]);
  `], { env });
  recordHook("codex", { hook_event_name: "SkillActivated", session_id: "s", turn_id: "t",
    agent_id: "child", skill: "agentkit:engineering" }, { stateDirectory });
  const skills = readEvents({}, stateDirectory).filter(e => e.kind === "skill");
  assert.equal(skills.length, 1);
  assert.equal(skills[0]?.actorKey, match[2]);
});

test("a delayed Vibe read uses its native turn instead of the latest prompt", async (t) => {
  const stateDirectory = directory(t);
  const { hash } = await import("../../hooks/telemetry/store.mts");
  for (const turn_id of ["first", "second"]) {
    recordHook("vibe", { hook_event_name: "pre_agent", session_id: "s", turn_id }, { stateDirectory });
  }
  recordHook("vibe", { hook_event_name: "post_tool", session_id: "s", turn_id: "first", tool_name: "file_system.read_file",
    tool_input: { file_path: join(process.cwd(), "skills/engineering/references/debugging.md") } }, { stateDirectory });
  const read = readEvents({}, stateDirectory).find(e => e.kind === "reference-read");
  assert.equal(read?.turnKey, hash(hash("vibe", "s"), "first"));
  assert.equal(read?.attribution, "native");
});

test("turn queries tolerate legacy stores and reject corrupt attribution", t => {
  const dir = directory(t);
  using db = legacyStore(dir);
  const turns = [{ host: "codex" as const, session: "s", turnKey: "t" }];
  assert.deepEqual(readEvents({ turns }, dir), []);
  assert.deepEqual(readEvents({ turns: [] }, dir), []);
  writeEvents([{ at: 2, ...turns[0]!, kind: "turn", role: "parent" }], dir);
  db.exec("UPDATE events SET role = 'unexpected' WHERE turn_key = 't'");
  assert.throws(() => readEvents({ turns }, dir), /Invalid telemetry event context/);
});

test("manual selection wins over the same actor loading the router", t => {
  const dir = directory(t);
  const base = { host: "codex", session: "s", kind: "skill", name: "engineering", turnKey: "t" } as const;
  writeEvents([{ ...base, at: 1, origin: "manual" }, { ...base, at: 2, origin: "agent" },
    { ...base, at: 3, origin: "agent", actorKey: "child" }], dir);
  assert.deepEqual(readEvents({}, dir).map(e => e.origin), ["manual", "agent"]);
});

test("shell quoting and comments keep evidence local to the command", t => {
  const stateDirectory = directory(t);
  const file = join(process.cwd(), "skills/engineering/references/debugging.md");
  for (const command of [`FILE='${file}'; cat "\${FILE}"`, "FILE=skills/engineering/references/debugging.md; cat $FILE",
    `cat "${file}" # a comment\n# another`, `echo escaped\\; cat '${file}'`, `cat "${file}`]) {
    recordHook("codex", { hook_event_name: "PostToolUse", tool_name: "Bash", session_id: "s", cwd: process.cwd(),
      tool_input: { command }, tool_response: { exit_code: 0 } }, { stateDirectory });
  }
  assert.deepEqual(readEvents({ kind: "reference-read" }, stateDirectory).map(e => e.readEvidence),
    ["mention", "mention", "mention", "unresolved"]);
});

test("invalid actor metadata cannot reach explicit activation storage", async t => {
  const dir = directory(t);
  const { recordCodexActivation } = await import("../../hooks/telemetry/store.mts");
  assert.throws(() => recordCodexActivation("s", "t", "engineering", 1, "1.0.0", "invalid actor", dir), /Invalid Codex activation/);
  assert.deepEqual(readEvents({}, dir), []);
});

test("partial native reads require confirmation and the reference carries its own installation version", t => {
  const stateDirectory = directory(t);
  const old = join(stateDirectory, "cache");
  const file = join(old, "skills", "engineering", "references", "debugging.md");
  mkdirSync(join(old, ".codex-plugin"), { recursive: true });
  mkdirSync(join(old, "skills", "engineering", "references"), { recursive: true });
  writeFileSync(join(old, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "0.3.2" }));
  writeFileSync(file, "intro\nimportant guidance");
  for (const [i, options] of [{ limit: 1 }, { offset: 1 }, {}].entries()) {
    recordHook("codex", { hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: String(i),
      session_id: "s", turn_id: "t", tool_input: { file_path: file, ...options } }, { stateDirectory });
  }
  const reads = readEvents({}, stateDirectory).filter(e => e.kind === "reference-read");
  assert.deepEqual(reads.map(e => e.readEvidence), ["unverified", "unverified", "access"]);
  assert.deepEqual(reads.map(e => e.pluginVersion), ["0.3.2", "0.3.2", "0.3.2"]);
});

test("response truncation prevents full access credit even for an unrestricted request", t => {
  const stateDirectory = directory(t);
  const file_path = join(process.cwd(), "skills/engineering/references/debugging.md");
  for (const [i, tool_response] of [{ truncated: true }, { metadata: { truncated: true } },
    { file: { numLines: 3, totalLines: 10 } }, { file: { numLines: 10, totalLines: 10 } }].entries()) {
    recordHook("claude", { hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: String(i),
      session_id: "s", turn_id: "t", tool_input: { file_path }, tool_response }, { stateDirectory });
  }
  assert.deepEqual(readEvents({}, stateDirectory).filter(e => e.kind === "reference-read").map(e => e.readEvidence),
    ["unverified", "unverified", "unverified", "access"]);
});

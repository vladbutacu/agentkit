import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startDashboard } from "../../hooks/telemetry/dashboard.mts";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { readEvents, setRetention } from "../../hooks/telemetry/store.mts";

test("enabled Crew and Pi history fills gaps without leaking chats or inflating skill counts", async t => {
  const state = mkdtempSync(join(tmpdir(), "agentkit-native-"));
  const stateDirectory = join(state, "telemetry");
  const crew = join(state, "crew");
  const pi = join(state, "pi");
  const at = Date.now() - 10_000;
  const stamp = new Date(at).toISOString();
  const old = new Date(at - 10 * 86400000).toISOString();
  const write = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value) + '\n{"content":"private message"}\n');
  const chats = join(crew, "sessions");
  const project = join(pi, "sessions", "private-project");
  mkdirSync(chats, { recursive: true });
  mkdirSync(project, { recursive: true });
  const header = { _type: "metadata", title: "private title", created_at: old, last_user_at: stamp };
  write(join(chats, "dashboard_chat-1-123.jsonl"), header);
  write(join(chats, "dashboard_chat-2-456.jsonl"), { _type: "metadata", created_at: old });
  write(join(chats, "dashboard_chat-3-123.jsonl"), { ...header, created_at: "invalid" });
  write(join(chats, "dashboard_chat-4-123.jsonl"), { ...header, title: "x".repeat(20000) });
  writeFileSync(join(chats, "dashboard_chat-5-123.jsonl"), "{");
  writeFileSync(join(chats, "dashboard_chat-7-123.jsonl"), "{\n");
  write(join(pi, "sessions", "unrelated"), {});
  write(join(project, "unrelated"), {});
  write(join(project, "bad.jsonl"), { type: "session", id: "" });
  write(join(chats, "subagent_123.jsonl"), header);
  if (process.platform !== "win32") symlinkSync(join(chats, "dashboard_chat-1-123.jsonl"), join(chats, "dashboard_chat-6-123.jsonl"));
  for (const id of ["tracked", "private-pi"]) write(join(project, id + ".jsonl"), { type: "session", id, timestamp: stamp });
  write(join(project, "copy.jsonl"), { type: "session", id: "private-pi", timestamp: stamp });
  recordHook("pi", { hook_event_name: "SessionStart", session_id: "tracked" }, { stateDirectory, at: at + 1 });
  recordHook("kilo", { hook_event_name: "SessionStart", session_id: "other" }, { stateDirectory, at });
  const original = readEvents({}, stateDirectory);
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: state, sessionRoots: { crew, pi } });
  t.after(async () => { await instance.close(); rmSync(state, { recursive: true, force: true }); });
  const url = new URL(instance.url);
  const request = async (path: string) => {
    const response = await fetch(new URL("/api/" + path, url), { headers: { authorization: "Bearer " + url.hash.slice(1) } });
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.doesNotMatch(text, /private|dashboard_chat|tracked"/);
    return JSON.parse(text);
  };
  assert.equal((await request("overview?range=all")).counts.sessions, 2);
  writeFileSync(join(state, "delivery.json"), JSON.stringify({ complete: true, resolved: { crew: "links", pi: "plugin" } }));
  const all = await request("overview?range=all");
  assert.equal(all.counts.sessions, 5);
  assert.deepEqual(all.availableClients, ["crew", "kilo", "pi"]);
  assert.equal(all.sessionHosts.pi, 2);
  assert.equal(all.sessionHosts.crew, 2);
  assert.equal(all.sessionHosts.kilo, 1);
  assert.equal(all.performance.turns, 0);
  assert.equal(all.counts.skills, 0);
  assert.equal((await request("overview?skill=design")).counts.sessions, 0);
  assert.deepEqual(readEvents({}, stateDirectory), original);
  setRetention(1, stateDirectory);
  const current = await request("overview?host=crew&range=all");
  assert.equal(current.counts.sessions, 1);
  assert.equal(current.sessions[0].last, at);
  const detail = await request("session?range=all&host=crew&session=" + current.sessions[0].session);
  assert.deepEqual(detail.events, [{ at, kind: "session", name: "last-user-activity" }]);
  assert.equal((await request("overview?host=pi")).counts.sessions, 2);
});

test("the native reader bounds each profile independently and flags incomplete history", async t => {
  const { nativeSessionReader } = await import("../../hooks/telemetry/native-sessions.mts");
  const state = mkdtempSync(join(tmpdir(), "bounded-native-"));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const crew = join(state, "crew");
  const pi = join(state, "pi");
  const timestamp = new Date().toISOString();
  mkdirSync(join(crew, "sessions"), { recursive: true });
  mkdirSync(join(pi, "sessions", "project"), { recursive: true });
  for (let i = 0; i < 128; i++) {
    writeFileSync(join(crew, "sessions", "dashboard_chat-1-" + i + ".jsonl"),
      JSON.stringify({ _type: "metadata", created_at: timestamp }) + "\n");
  }
  writeFileSync(join(pi, "sessions", "project", "x.jsonl"), JSON.stringify({ type: "session", id: "x", timestamp }) + "\n");
  const read = nativeSessionReader(8);
  const result = await read({ crew, pi }, state);
  assert.equal(result.partial, true);
  assert.equal(result.events.length, 9);
  assert.equal(result.events.filter(event => event.host === "pi").length, 1);
  assert.deepEqual(await read({ crew: join(state, "absent") }, state), { partial: false, events: [] });
});

test("only enrolled native clients contribute and a descending timeline stays ordered", async t => {
  const { sessionRoots } = await import("../../hooks/telemetry/inventory.mts");
  const { nativeSessionReader, sessionEvents } = await import("../../hooks/telemetry/native-sessions.mts");
  const state = mkdtempSync(join(tmpdir(), "native-state-"));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  t.mock.property(process, "env", { ...process.env, XDG_STATE_HOME: state });
  const dir = join(state, "agentkit");
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "plugin" } }));
  assert.deepEqual(sessionRoots(), { crew: undefined, pi: undefined });
  writeFileSync(join(dir, "sessions"), "");
  assert.deepEqual((await nativeSessionReader()({ crew: dir }, dir)).events, []);
  const at = Date.now() - 10;
  recordHook("pi", { hook_event_name: "SessionStart", session_id: "one" }, { stateDirectory: dir, at });
  const result = [...sessionEvents([{ host: "crew", kind: "session", session: "new", at: at + 1 }],
    { descending: true }, dir)];
  assert.equal(result[0]!.session, "new");
  assert.equal(result[1]!.at, at);
});

test("Crew alone skips a file replaced by a non-regular entry between enumeration and open", async t => {
  const { nativeSessionReader } = await import("../../hooks/telemetry/native-sessions.mts");
  const { default: fs } = await import("node:fs/promises");
  const { syncBuiltinESMExports } = await import("node:module");
  const state = mkdtempSync(join(tmpdir(), "crew-only-"));
  const directory = join(state, "sessions");
  mkdirSync(directory);
  const replaced = join(directory, "dashboard_chat-2-2.jsonl");
  const header = JSON.stringify({ _type: "metadata", created_at: new Date().toISOString() }) + "\n";
  writeFileSync(join(directory, "dashboard_chat-1-1.jsonl"), header);
  writeFileSync(replaced, header);
  const original = fs.open;
  const mock = t.mock.method(fs, "open", async (...args: Parameters<typeof original>) => {
    const file = await original(...args);
    if (args[0] === replaced) t.mock.method(file, "stat", () => fs.stat(directory));
    return file;
  });
  syncBuiltinESMExports();
  t.after(() => {
    mock.mock.restore();
    syncBuiltinESMExports();
    rmSync(state, { recursive: true, force: true });
  });
  const result = await nativeSessionReader()({ crew: state }, state);
  assert.equal(result.events.length, 1);
});

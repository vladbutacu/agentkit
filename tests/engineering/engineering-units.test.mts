import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { createHash } from "node:crypto";
import { engineeringContext } from "../../hooks/engineering/context.mts";
import { main as engineeringMain } from "../../hooks/engineering/engineering-mode.mts";
import { main as kiroMain } from "../../hooks/engineering/kiro-mode.mts";
import { isEngineeringMode, modeContext } from "../../hooks/engineering/mode-policy.mts";
import { codexStats } from "../../hooks/engineering/session-stats.mts";

const posix = process.platform !== "win32";

function sandbox(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit engineering units "));
  const saved = { state: process.env.XDG_STATE_HOME, home: process.env.HOME, profile: process.env.USERPROFILE, prompt: process.env.USER_PROMPT };
  process.env.XDG_STATE_HOME = join(root, "state");
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    for (const [name, value] of [["XDG_STATE_HOME", saved.state], ["HOME", saved.home], ["USERPROFILE", saved.profile], ["USER_PROMPT", saved.prompt]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

const stateFile = (root: string, host: string, session: string) =>
  join(root, "state", "agentkit", "engineering-mode", host, createHash("sha256").update(session).digest("hex"));
const rules = async () => "RULES";
const shared = async () => "# Writing\n\n## Prose\n\nWrite plainly.\n";

test("mode policy knows its four levels and falls back to full", () => {
  for (const level of ["lite", "full", "ultra", "off"]) assert.equal(isEngineeringMode(level), true);
  for (const level of ["toString", "FULL", "", 5, null, undefined]) assert.equal(isEngineeringMode(level), false);
  assert.equal(modeContext("off", "RULES", "prose"), "Agentkit engineering mode: off. Stop applying the previously injected mode.\nprose");
  assert.equal(modeContext("off", "RULES"), "Agentkit engineering mode: off. Stop applying the previously injected mode.");
  assert.equal(modeContext("lite", "RULES"), "Agentkit engineering mode: lite.\nRULES\nCall out a smaller option when there is a meaningful tradeoff.");
  assert.equal(modeContext("ultra", "RULES", "p"), "Agentkit engineering mode: ultra.\nRULES\nQuestion unnecessary scope before implementing.\np");
  assert.equal(modeContext("full", "RULES"), "Agentkit engineering mode: full.\nRULES");
  assert.equal(modeContext("nonsense", "RULES"), "Agentkit engineering mode: full.\nRULES");
  assert.equal(modeContext("full", ""), "Agentkit engineering mode: full.");
});

test("a mode needs a session, is chosen by an exact command, and is remembered per host and session", async (t) => {
  sandbox(t);
  for (const event of [{}, { session_id: "" }, { session_id: 5 }]) assert.equal(await engineeringContext("claude", event, "SessionStart"), "");
  assert.match(await engineeringContext("claude", { session_id: "a" }, "SessionStart", shared, rules), /mode: full\.\nRULES[\s\S]*Write plainly\./);
  for (const prompt of ["hello", "/engineering-mode", "/engineering-mode extreme", "run /engineering-mode off", undefined, 5]) {
    assert.equal(await engineeringContext("claude", { session_id: "a", prompt }, "UserPromptSubmit", shared, rules), "", String(prompt));
  }
  assert.match(await engineeringContext("claude", { session_id: "a", prompt: "  /agentkit:engineering-mode lite \n" }, "UserPromptSubmit", shared, rules), /mode: lite\./);
  assert.match(await engineeringContext("claude", { session_id: "a" }, "SessionStart", shared, rules), /mode: lite\./);
  assert.match(await engineeringContext("codex", { session_id: "a" }, "SessionStart", shared, rules), /mode: full\./);
  const off = await engineeringContext("claude", { session_id: "a", prompt: "/engineering-mode off" }, "UserPromptSubmit", shared, async () => { throw new Error("rules are not read when off"); });
  assert.match(off, /mode: off\./);
});

test("a child session inherits its nearest saved ancestor and never itself", async (t) => {
  sandbox(t);
  await engineeringContext("claude", { session_id: "root", prompt: "/engineering-mode ultra" }, "UserPromptSubmit", shared, rules);
  await engineeringContext("claude", { session_id: "mid", prompt: "/engineering-mode lite" }, "UserPromptSubmit", shared, rules);
  const level = async (event: object) => /mode: (\w+)\./.exec(await engineeringContext("claude", { session_id: "child", ...event }, "SubagentStart", shared, rules))?.[1];
  assert.equal(await level({ parent_session_id: "mid" }), "lite");
  assert.equal(await level({ parent_session_ids: ["unknown", "mid", "root"] }), "lite");
  assert.equal(await level({ parent_session_ids: [5, "", "child", "root"] }), "ultra");
  assert.equal(await level({ parent_session_ids: (async function* () { yield "nothing"; yield "root"; })() }), "ultra");
  assert.equal(await level({ parent_session_id: "child" }), "full");
  assert.equal(await level({ parent_session_id: "" }), "full");
  assert.equal(await level({ parent_session_id: 5 }), "full");
  assert.equal(await level({ parent_session_ids: "root" }), "full");
  assert.equal(await level({ parent_session_ids: null }), "full");
});

test("Kiro carries the rule in its steering file, and unreadable shared instructions are reported once", async (t) => {
  sandbox(t);
  const errors: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { errors.push(args); });
  const kiro = await engineeringContext("kiro", { session_id: "k" }, "SessionStart", async () => { throw new Error("must not be read"); }, rules);
  assert.doesNotMatch(kiro, /Write plainly/);
  const broken = await engineeringContext("claude", { session_id: "k" }, "SessionStart", async () => { throw new Error("no file https://u:p@host/?token=x"); }, rules);
  assert.equal(broken, "Agentkit engineering mode: full.\nRULES");
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]![0]), /could not read shared writing instructions/);
  assert.doesNotMatch(String(errors[0]![0]), /u:p@|token=x/);
});

test("a mode that cannot be saved or read reports the real failure", { skip: !posix && "rename over a folder behaves differently on Windows" }, async (t) => {
  const root = sandbox(t);
  const path = stateFile(root, "claude", "blocked");
  mkdirSync(join(path, "inside"), { recursive: true });
  await assert.rejects(engineeringContext("claude", { session_id: "blocked", prompt: "/engineering-mode lite" }, "UserPromptSubmit", shared, rules), { code: /ENOTEMPTY|EEXIST|EISDIR|EPERM|ENOTDIR/ });
  await assert.rejects(engineeringContext("claude", { session_id: "blocked" }, "SessionStart", shared, rules), { code: "EISDIR" });
  const rm = fsPromises.rm;
  t.mock.method(fsPromises, "rm", async (...args: Parameters<typeof rm>) => {
    if (String(args[0]).includes(".agentkit-mode-")) throw new Error("cannot clean");
    return rm(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(engineeringContext("claude", { session_id: "blocked", prompt: "/engineering-mode lite" }, "UserPromptSubmit", shared, rules), (error) =>
      error instanceof AggregateError && /Could not publish session mode/.test(error.message) && /Could not clean staging directory/.test(error.message));
    await assert.rejects(engineeringContext("claude", { session_id: "fresh", prompt: "/engineering-mode lite" }, "UserPromptSubmit", shared, rules),
      (error) => error instanceof Error && /Could not clean session mode staging directory/.test(error.message) && (error.cause as Error).message === "cannot clean");
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test("a publish failure that is not an Error is still described", { skip: !posix && "uses POSIX paths" }, async (t) => {
  sandbox(t);
  const rename = fsPromises.rename;
  const rm = fsPromises.rm;
  t.mock.method(fsPromises, "rename", async (...args: Parameters<typeof rename>) => {
    if (String(args[0]).includes(".agentkit-mode-")) throw "plain text failure";
    return rename(...args);
  });
  t.mock.method(fsPromises, "rm", async (...args: Parameters<typeof rm>) => {
    if (String(args[0]).includes(".agentkit-mode-")) throw "plain cleanup failure";
    return rm(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(engineeringContext("claude", { session_id: "plain", prompt: "/engineering-mode lite" }, "UserPromptSubmit", shared, rules),
      (error) => error instanceof AggregateError && /plain text failure.*plain cleanup failure/.test(error.message));
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

const feed = (...chunks: string[]) => Readable.from(chunks);

test("the engineering hook answers each host in its own shape and never fails the session", async (t) => {
  sandbox(t);
  const logs: string[] = [];
  const errors: string[] = [];
  t.mock.method(console, "log", (line: string) => { logs.push(line); });
  t.mock.method(console, "error", (line: string) => { errors.push(line); });
  const run = async (args: string[], event: unknown) => { logs.length = 0; await engineeringMain(["node", "hook", ...args], feed(typeof event === "string" ? event : JSON.stringify(event))); return logs[0] ? JSON.parse(logs[0]) : undefined; };

  const start = await run([], { hook_event_name: "SessionStart", session_id: "s1" });
  assert.equal(start.hookSpecificOutput.hookEventName, "SessionStart");
  assert.match(start.hookSpecificOutput.additionalContext, /mode: full/);
  assert.equal(await run(["unsupported"], { hook_event_name: "SessionStart", session_id: "s1" }), undefined);
  assert.equal(await run(["claude"], [1]), undefined);
  assert.equal(await run(["claude"], { hook_event_name: "Other", session_id: "s1" }), undefined);
  assert.equal(await run(["claude"], { hook_event_name: "SessionStart" }), undefined);

  assert.deepEqual(await run(["cursor"], { hook_event_name: "somethingElse" }), undefined);
  const cursorStart = await run(["cursor"], { hook_event_name: "sessionStart", conversation_id: "c1" });
  assert.match(cursorStart.additional_context, /mode: full/);
  assert.equal("continue" in cursorStart, false);
  const cursorChange = await run(["cursor"], { hook_event_name: "beforeSubmitPrompt", conversation_id: "c1", prompt: "/engineering-mode off" });
  assert.equal(cursorChange.continue, true);
  assert.match(cursorChange.additional_context, /mode: off/);
  const cursorQuiet = await run(["cursor"], { hook_event_name: "beforeSubmitPrompt", session_id: "c9", prompt: "hello" });
  assert.equal(cursorQuiet.continue, true);
  assert.match(cursorQuiet.additional_context, /mode: full/);
  assert.deepEqual(await run(["cursor"], { hook_event_name: "beforeSubmitPrompt", prompt: "hello" }), { continue: true });

  const stats = await run(["codex"], { hook_event_name: "UserPromptSubmit", prompt: "/agentkit-stats", transcript_path: join(tmpdir(), "missing-transcript.jsonl") });
  assert.match(stats.hookSpecificOutput.additionalContext, /Report these session metrics[\s\S]*transcript unavailable/);
  const noTranscript = await run(["codex"], { hook_event_name: "UserPromptSubmit", prompt: " Show Agentkit Stats " });
  assert.match(noTranscript.hookSpecificOutput.additionalContext, /Other metrics are unavailable/);

  const errorsBefore = errors.length;
  await engineeringMain(["node", "hook", "claude"], feed("{ malformed"));
  assert.equal(errors.length, errorsBefore + 1);
  assert.match(errors.at(-1)!, /could not process hook input/);
  await engineeringMain(["node", "hook", "claude"], feed('{"hook_event_name":"SessionStart","session_id":"s2"}'.slice(0, 10), '{"hook_event_name":"SessionStart","session_id":"s2"}'.slice(10)));
  assert.match(logs.at(-1)!, /mode: full/);
});

test("the Codex dashboard command opens the dashboard and reports whether it worked", { skip: !posix && "uses a POSIX process mock" }, async (t) => {
  sandbox(t);
  const logs: string[] = [];
  t.mock.method(console, "log", (line: string) => { logs.push(line); });
  const statuses = [0, 1];
  const calls: unknown[][] = [];
  t.mock.method(childProcess, "spawnSync", (...args: unknown[]) => { calls.push(args); return { status: statuses.shift() }; });
  syncBuiltinESMExports();
  try {
    for (const prompt of ["/agentkit-dashboard", "open agentkit dashboard"]) {
      await engineeringMain(["node", "hook", "codex"], feed(JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt })));
    }
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.deepEqual(logs.map((line) => JSON.parse(line)), [
    { decision: "block", reason: "Opened the Agentkit dashboard." },
    { decision: "block", reason: "Could not open the Agentkit dashboard. Open it from a local terminal." },
  ]);
  assert.match(String((calls[0]![1] as string[])[0]), /dashboard\.mjs$/);
  assert.deepEqual((calls[0]![1] as string[])[1], "--open");
});

test("a failure while preparing context is reported on stderr, not to the host", async (t) => {
  const root = sandbox(t);
  const errors: string[] = [];
  t.mock.method(console, "error", (line: string) => { errors.push(line); });
  mkdirSync(join(root, "state", "agentkit", "engineering-mode", "claude"), { recursive: true });
  writeFileSync(stateFile(root, "claude", "s"), "full");
  mkdirSync(stateFile(root, "claude", "t"), { recursive: true });
  await engineeringMain(["node", "hook", "claude"], feed(JSON.stringify({ hook_event_name: "SessionStart", session_id: "t" })));
  assert.match(errors.at(-1) ?? "", /could not prepare engineering context; the host session will continue\./);
});

test("the Kiro hook turns its triggers into context and ignores the rest", async (t) => {
  sandbox(t);
  const logs: string[] = [];
  const errors: string[] = [];
  t.mock.method(console, "log", (line: string) => { logs.push(line); });
  t.mock.method(console, "error", (line: string) => { errors.push(line); });
  for (const trigger of ["SessionStart", "agentSpawn", "postCompact"]) {
    await kiroMain(feed(JSON.stringify({ hook_event_name: trigger, session_id: "k" })));
  }
  assert.equal(logs.length, 3);
  assert.ok(logs.every((line) => /mode: full/.test(line)));
  logs.length = 0;
  await kiroMain(feed(JSON.stringify({ hook_event_name: "userPromptSubmit", session_id: "k", prompt: "/engineering-mode lite" })));
  assert.match(logs[0]!, /mode: lite/);
  process.env.USER_PROMPT = "/engineering-mode ultra";
  await kiroMain(feed(JSON.stringify({ hook_event_name: "userPromptSubmit", session_id: "k", prompt: "   " })));
  assert.match(logs[1]!, /mode: ultra/);
  delete process.env.USER_PROMPT;
  logs.length = 0;
  for (const event of [{ hook_event_name: "stop", session_id: "k" }, { hook_event_name: 5 }, [], null, { hook_event_name: "userPromptSubmit", session_id: "k", prompt: "hello" }]) {
    await kiroMain(feed(JSON.stringify(event)));
  }
  assert.deepEqual(logs, []);
  await kiroMain(feed("{ not json"));
  assert.match(errors.at(-1)!, /could not process hook input/);
  const root = process.env.XDG_STATE_HOME!;
  mkdirSync(stateFile(join(root, ".."), "kiro", "bad"), { recursive: true });
  await kiroMain(feed(JSON.stringify({ hook_event_name: "sessionStart", session_id: "bad" })));
  assert.match(errors.at(-1)!, /could not prepare engineering context/);
});

test("Codex stats count completed turns and the last token total, and say when the transcript is gone", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit stats "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const transcript = join(directory, "t.jsonl");
  const line = (value: unknown) => JSON.stringify(value);
  writeFileSync(transcript, [
    "not json", line(null), line([]), line({ type: "other" }), line({ type: "event_msg", payload: null }),
    line({ type: "event_msg", payload: { type: "task_complete" } }), line({ type: "event_msg", payload: { type: "turn_completed" } }),
    line({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: 1234567, output_tokens: 89 } } } }),
    line({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: 2000000, output_tokens: -4 } } } }),
    line({ type: "event_msg", payload: { type: "token_count", info: "no" } }),
    line({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: null } } }),
  ].join("\n"));
  assert.equal(await codexStats(transcript), "Agentkit session stats\nTotal tokens: 2,000,000\nCompleted turns: 2\nOther metrics are unavailable from this Codex session.");
  assert.match(await codexStats(join(directory, "gone.jsonl")), /^Agentkit session stats\nCodex transcript unavailable\./);
  assert.equal(await codexStats(undefined), "Agentkit session stats\nOther metrics are unavailable from this Codex session.");
  assert.equal(await codexStats(""), "Agentkit session stats\nOther metrics are unavailable from this Codex session.");
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { MARKER, SESSION_CAP, TOTAL_CAP, digest, sessions, type Session } from "../../features/obsidian/scripts/vault-sessions.mts";

const KEYS = ["HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME"] as const;
const hour = (offset: number) => new Date(Date.now() + offset * 3_600_000).toISOString();
const since = () => Date.now() / 1000 - 86_400;

/** Points the session folders at a fake home for one test. */
function fixture(t: TestContext, { claudeDir = true, codexDir = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), "agentkit vault sessions "));
  const saved = KEYS.map((key) => [key, process.env[key]] as const);
  process.env.HOME = home;
  if (claudeDir) process.env.CLAUDE_CONFIG_DIR = join(home, ".claude"); else delete process.env.CLAUDE_CONFIG_DIR;
  if (codexDir) process.env.CODEX_HOME = join(home, ".codex"); else delete process.env.CODEX_HOME;
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(home, { recursive: true, force: true });
  });
  const write = (file: string, text: string) => {
    const path = join(home, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const jsonl = (file: string, entries: unknown[], tail = "\n") =>
    write(file, entries.map((entry) => typeof entry === "string" ? entry : JSON.stringify(entry)).join("\n") + tail);
  return { home, write, jsonl };
}

test("transcripts tolerate blank, damaged and non-object lines and a last line without a newline", (t) => {
  const { jsonl } = fixture(t);
  jsonl(".claude/projects/app/a.jsonl", [
    "", "{not json", "[1,2]", "7",
    { type: "user", timestamp: hour(-1), cwd: "/w", message: { content: "Question" } },
    JSON.stringify({ type: "assistant", timestamp: hour(-0.5), message: { content: "Answer" } }),
  ], "");
  const [session] = sessions(since());
  assert.deepEqual(session?.turns, [["User", "Question"], ["Agent", "Answer"]]);
  assert.equal(session?.cwd, "/w");
});

test("timestamps need a date, accept date-only values, and ignore impossible ones", (t) => {
  const { jsonl } = fixture(t);
  const today = new Date().toISOString().slice(0, 10);
  jsonl(".claude/projects/app/a.jsonl", [
    { type: "user", timestamp: "garbage", message: { content: "no time" } },
    { type: "user", timestamp: 12, message: { content: "numeric time" } },
    { type: "user", timestamp: "2026-13-45", message: { content: "impossible" } },
    { type: "user", timestamp: today, message: { content: "date only" } },
    { type: "assistant", timestamp: `${today} 23:59:59`, message: { content: [{ type: "text", text: "spaced" }, { type: "image" }, 5] } },
    { type: "assistant", timestamp: today, message: { content: { not: "a list" } } },
    { type: "system", timestamp: today },
  ]);
  const [session] = sessions(0);
  assert.deepEqual(session?.turns, [["User", "date only"], ["Agent", "spaced"]]);
});

test("Claude folders default under the home folder, and a dangling transcript link is ignored", (t) => {
  const { home, jsonl } = fixture(t, { claudeDir: false });
  jsonl(".claude/projects/app/b.jsonl", [{ type: "user", timestamp: hour(-1), message: { content: "Hello" } }]);
  symlinkSync(join(home, "missing.jsonl"), join(home, ".claude/projects/app/dangling.jsonl"));
  const found = sessions(since());
  assert.equal(found.length, 1);
  assert.equal(found[0]?.cwd, "");
  const old = join(home, ".claude/projects/app/b.jsonl");
  utimesSync(old, new Date(2000, 0, 1), new Date(2000, 0, 1));
  assert.deepEqual(sessions(since()), []);
});

test("Codex folders default under the home folder and every kind of Codex entry is handled", (t) => {
  const { jsonl } = fixture(t, { codexDir: false });
  const message = (role: string, content: unknown, ago = -1) =>
    ({ type: "response_item", timestamp: hour(ago), payload: { type: "message", role, content } });
  jsonl(".codex/sessions/2026/rollout-a.jsonl", [
    { type: "event_msg", payload: {} },
    { type: "session_meta", payload: { cwd: "/w" } },
    { type: "response_item", timestamp: hour(-1), payload: { type: "reasoning" } },
    message("system", [{ type: "input_text", text: "ignored role" }]),
    message("user", [{ type: "input_text", text: "Ask" }]),
    message("assistant", [{ type: "output_text", text: "Reply" }]),
  ]);
  jsonl(".codex/sessions/2026/rollout-nomessage.jsonl", [{ type: "session_meta", payload: { id: "only-meta" } }]);
  jsonl(".codex/sessions/2026/rollout-nopayload.jsonl", [{ type: "response_item" }]);
  const found = sessions(since());
  assert.equal(found.length, 1);
  assert.equal(found[0]?.ident, "rollout-a");
  assert.deepEqual(found[0]?.turns, [["User", "Ask"], ["Agent", "Reply"]]);
});

test("Kiro prompts are unwrapped and Kiro folders without readable metadata still count", (t) => {
  const { jsonl, write } = fixture(t);
  const line = (type: string, content: unknown, ago = -1) => ({ timestamp: hour(ago), payload: { type, content } });
  write(".kiro/sessions/w/sess_one/session.json", JSON.stringify({ rootPaths: ["/kiro/work"] }));
  jsonl(".kiro/sessions/w/sess_one/messages.jsonl", [
    line("user", "[CURRENT USER REQUEST]"),
    line("user", "[CURRENT USER REQUEST x]\nWrapped question<EnvironmentContext>files"),
    line("assistant", " Wrapped answer "),
    line("user", 42),
    line("tool", "ignored"),
  ]);
  write(".kiro/sessions/w/sess_two/session.json", "{broken");
  jsonl(".kiro/sessions/w/sess_two/messages.jsonl", [line("user", "Broken metadata"), line("assistant", "ok")]);
  write(".kiro/sessions/w/sess_three/session.json", JSON.stringify({ rootPaths: "not a list" }));
  jsonl(".kiro/sessions/w/sess_three/messages.jsonl", [line("user", "Odd roots")]);
  jsonl(".kiro/sessions/w/sess_four/messages.jsonl", [line("user", "No metadata file")]);
  const found = Object.fromEntries(sessions(since()).map((session) => [session.ident, session]));
  assert.deepEqual(found.one?.turns, [["User", "Wrapped question"], ["Agent", "Wrapped answer"]]);
  assert.equal(found.one?.cwd, "/kiro/work");
  assert.deepEqual([found.two?.cwd, found.three?.cwd, found.four?.cwd], ["", "", ""]);
});

test("a dream's own transcript is left out wherever its marker appears", (t) => {
  const { jsonl } = fixture(t);
  jsonl(".claude/projects/app/dream.jsonl", [
    { type: "user", timestamp: hour(-1), message: { content: `[Request interrupted ${MARKER}` } },
    { type: "user", timestamp: hour(-1), message: { content: "A normal question" } },
  ]);
  jsonl(".claude/projects/app/dream2.jsonl", [
    { type: "user", timestamp: hour(-1), message: { content: `<tag>${MARKER}` } },
    { type: "user", timestamp: hour(-1), message: { content: "Another normal question" } },
  ]);
  assert.deepEqual(sessions(since()), []);
});

test("turns older than the cutoff count only through a reply that is newer", (t) => {
  const { jsonl } = fixture(t);
  jsonl(".claude/projects/app/a.jsonl", [
    { type: "user", timestamp: hour(-30), message: { content: "Old question, new reply" } },
    { type: "assistant", timestamp: hour(-1), message: { content: "Late reply" } },
    { type: "user", timestamp: hour(-30), message: { content: "Old and unanswered" } },
    { type: "user", timestamp: hour(-30), message: { content: "Old, reply also old" } },
    { type: "assistant", timestamp: hour(-29), message: { content: "Old reply" } },
    { type: "assistant", timestamp: hour(-29), message: { content: "" } },
  ]);
  jsonl(".claude/projects/app/b.jsonl", [{ type: "assistant", timestamp: hour(-1), message: { content: "Answer without a prompt" } }]);
  const [session] = sessions(since());
  assert.deepEqual(session?.turns, [["User", "Old question, new reply"], ["Agent", "Late reply"]]);
});

const sample = (id: string, started: number, turns: Session["turns"]): Session =>
  ({ tool: "claude", ident: id, cwd: "", started, turns, transcript: `/t/${id}.jsonl` });

test("the digest keeps each session within its cap and stops at the total cap", () => {
  const long = Array.from({ length: 40 }, (_, n): Session["turns"][number] => ["User", `${n} ${"é".repeat(900)}`]);
  const { text, count } = digest([sample("longsession-id", 1_700_000_000, long)]);
  assert.equal(count, 1);
  assert.match(text, /claude longsess in unknown, \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  assert.match(text, /\(earlier turns omitted\)/);
  assert.ok(text.includes("…"));
  assert.ok(Array.from(text).length < SESSION_CAP + 500);
  const many = Array.from({ length: 12 }, (_, n) => sample(`s${n}`, n, [["User", "x".repeat(700)], ["Agent", "y".repeat(1100)]]));
  const full = digest(Array.from({ length: 80 }, (_, n) => sample(`id${n}`, n, [["User", "q".repeat(790)], ["Agent", "a".repeat(1190)]])));
  assert.ok(full.count < 80 && full.count > 0);
  assert.ok(full.text.length <= TOTAL_CAP);
  assert.equal(digest(many).count, 12);
  assert.deepEqual(digest([]), { text: digest([]).text, count: 0 });
});

test("a forked Codex session keeps the first session_meta and ignores the replayed one", (t) => {
  const { jsonl } = fixture(t);
  const message = (role: string, text: string) =>
    ({ type: "response_item", timestamp: hour(-1), payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] } });
  jsonl(".codex/sessions/2026/rollout-fork.jsonl", [
    { type: "session_meta", payload: { id: "first-id", cwd: "/first" } },
    { type: "session_meta", payload: { id: "replayed-id", cwd: "/second" } },
    message("user", "Ask"),
    message("assistant", "Reply"),
  ]);
  const [session] = sessions(since());
  assert.equal(session?.ident, "first-id");
  assert.equal(session?.cwd, "/first");
  assert.deepEqual(session?.turns, [["User", "Ask"], ["Agent", "Reply"]]);
});

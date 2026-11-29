import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { iterateEvents, readEvents, readRetention, setRetention, writeEvents } from "../../hooks/telemetry/store.mts";

const entry = fileURLToPath(new URL("../../hooks/telemetry/record.mts", import.meta.url));
const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
const run = promisify(execFile);
const day = 86_400_000;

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
  report({ hook_event_name: "PostToolUse", ...shell, tool_response: "contents" }, 35);
  report({ hook_event_name: "PostToolUse", ...shell, tool_use_id: "shell-2", tool_input: { command: `echo '${skill}'` } }, 40);
  report({ hook_event_name: "PostToolUse", tool_name: "mcp__service__describe", tool_use_id: "mcp-1", tool_response: { isError: true, content: [] } }, 45);
  report({ hook_event_name: "PostToolUse", tool_name: "mcp__service__describe", tool_use_id: "mcp-2", tool_response: { content: [] } }, 47);
  report({ hook_event_name: "Stop" }, 50);
  const events = readEvents({ host: "codex" }, stateDirectory);
  assert.deepEqual(events.filter(({ kind }) => kind === "skill-access" || kind === "skill").map(({ kind, name, origin }) => [kind, name, origin]), [["skill-access", "engineering", undefined]]);
  const tools = events.filter(({ kind, phase }) => kind === "tool" && phase === "end");
  assert.deepEqual(tools.map(({ name, outcome, durationMs }) => [name, outcome, durationMs]), [
    ["shell", undefined, 25], ["shell", undefined, undefined], ["mcp", "failure", undefined], ["mcp", "success", undefined],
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
  report({ hook_event_name: "stop", status: "completed" }, 45);
  report({ hook_event_name: "stop", status: "error", generation_id: "two" }, 55);
  const events = readEvents({}, stateDirectory);
  assert.equal(new Set(events.map(({ session }) => session)).size, 1);
  assert.deepEqual(events.filter(({ kind }) => kind === "subagent" || kind === "skill-access").map(({ kind, name, phase, durationMs }) => [kind, name, phase, durationMs]), [
    ["subagent", "scout", "start", undefined], ["skill-access", "engineering", undefined, undefined], ["subagent", "scout", "end", 24],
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
  clock.mock.mockImplementation(() => now + 1);
  assert.deepEqual(readEvents({}, stateDirectory).map(({ at }) => at), [now - day]);
  writeEvents([{ ...base, at: now - 720 * day }], stateDirectory);
  assert.equal(readEvents({}, stateDirectory).length, 1);
  assert.throws(() => setRetention(0, stateDirectory));
  setRetention(null, stateDirectory);
  writeEvents([{ ...base, at: now - 720 * day }], stateDirectory);
  assert.equal(readRetention(stateDirectory), null);
  assert.equal(readEvents({}, stateDirectory).length, 2);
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

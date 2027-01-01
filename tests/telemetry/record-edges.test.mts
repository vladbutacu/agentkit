import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { main, recordHook } from "../../hooks/telemetry/record.mts";
import { hosts, type Host, type TelemetryEvent } from "../../hooks/telemetry/contracts.mts";
import { readEvents, readReviews, saveReview, writeEvents } from "../../hooks/telemetry/store.mts";
import { fakeHome } from "./managed-install.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const skillFile = join(root, "skills", "engineering", "SKILL.md");
const reference = join(root, "skills", "engineering", "references", "debugging.md");
const vaultSkill = join(root, "features", "obsidian", "vault", "SKILL.md");
const posix = process.platform !== "win32";

function state(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), "agentkit record edges "));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

/** Sends hook payloads for one host into a fresh store and reads back what was kept. */
function recorder(t: TestContext, host: Host) {
  const stateDirectory = state(t);
  let at = Date.now() - 100_000;
  const base = host === "cursor" ? { conversation_id: "c-1" } : { session_id: "s-1" };
  return {
    stateDirectory,
    send: (payload: Record<string, unknown>) => recordHook(host, { ...base, ...payload }, { at: at += 10, stateDirectory }),
    events: (): TelemetryEvent[] => readEvents({}, stateDirectory),
  };
}

const describe = (events: TelemetryEvent[]) => events.map(({ kind, phase, name, outcome, origin }) =>
  [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));

test("tool categories cover shell, reads, searches, MCP, unknown names and missing names", (t) => {
  const { send, events } = recorder(t, "claude");
  for (const [index, tool_name] of ["Bash", "mcp__server__tool", "mcp:server", "Read", "Mystery", "", undefined, 5].entries()) {
    send({ hook_event_name: "PostToolUse", tool_name, tool_use_id: `u${index}` });
  }
  const names = events().filter((event) => event.kind === "tool").map((event) => event.name);
  assert.deepEqual(names, ["shell", "mcp", "mcp", "read", "other"]);
});

test("pre-tool events open a tool only when the host names the call", (t) => {
  const { send, events } = recorder(t, "claude");
  send({ hook_event_name: "PreToolUse", tool_name: "Bash" });
  assert.equal(events().length, 0);
  send({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "call-1" });
  send({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "call-1", duration_ms: 12.4 });
  const tools = events().filter((event) => event.kind === "tool");
  assert.deepEqual(tools.map((event) => event.phase), ["start", "end"]);
  assert.equal(tools[0]?.key, tools[1]?.key);
  assert.equal(tools[1]?.durationMs, 12);
});

test("durations keep only whole non-negative numbers", (t) => {
  const { send, events } = recorder(t, "claude");
  for (const duration_ms of ["12", -5, Number.NaN, 2 ** 60, 7]) {
    send({ hook_event_name: "Stop", duration_ms });
  }
  send({ hook_event_name: "Stop", duration: 9 });
  assert.deepEqual(events().map((event) => event.durationMs), [undefined, undefined, undefined, undefined, 7, 9]);
});

test("Codex tool outcomes come from exit codes and MCP results, and a failed hook is a failure unless interrupted", (t) => {
  const { send, events } = recorder(t, "codex");
  const post = (tool_name: string, tool_response: unknown, hook_event_name = "PostToolUse") =>
    send({ hook_event_name, tool_name, tool_response, tool_use_id: `${tool_name}-${events().length}`, turn_id: "t" });
  post("Bash", { exit_code: 0 });
  post("Bash", { exit_code: 2 });
  post("Bash", { stdout: "no code" });
  post("Bash", "just text");
  post("mcp__s__t", { isError: true });
  post("mcp__s__t", { isError: false });
  post("mcp__s__t", { content: [] });
  post("mcp__s__t", { other: 1 });
  post("Read", { anything: true });
  post("Bash", {}, "PostToolUseFailure");
  send({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_use_id: "interrupted", is_interrupt: true });
  assert.deepEqual(events().filter((event) => event.kind === "tool").map((event) => event.outcome),
    ["success", "failure", undefined, undefined, "failure", "success", "success", undefined, undefined, "failure", undefined]);
});

test("Kiro shell outcomes read the exit code from the tool text and other hosts report success", (t) => {
  const { send, events } = recorder(t, "kiro");
  send({ hook_event_name: "SessionStart" });
  send({ hook_event_name: "UserPromptSubmit", prompt: "secret" });
  const post = (tool_name: string, tool_response: unknown) => send({ hook_event_name: "PostToolUse", tool_name, tool_response, tool_use_id: String(events().length) });
  post("execute_bash", "done\n\nExit Code: 0");
  post("execute_bash", "boom\n\nExit Code: 7");
  post("execute_bash", "no status here");
  post("execute_bash", { not: "text" });
  post("fs_read", "text");
  assert.deepEqual(events().filter((event) => event.kind === "tool").map((event) => event.outcome),
    ["success", "failure", "success", "success", "success"]);
});

test("reads of Agentkit references through shell commands are found in every common spelling", (t) => {
  fakeHome(t);
  const { send, events } = recorder(t, "codex");
  const run = (command: unknown, extra: Record<string, unknown> = {}) => send({
    hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: `c${events().length}`, turn_id: "t", tool_input: { command }, tool_response: { exit_code: 0 }, ...extra,
  });
  const commands: unknown[] = [
    `cat ${reference}`, `head -n 5 ${reference}`, `tail -c 10 ${reference}`, `sed -n 1,5p ${reference}`, `sed -e 's/a/b/' ${reference}`,
    `cat 'quoted ${reference.replace(/'/g, "")}'`, `echo hi; cat "${reference}"`, `true && less ${reference}`, `false || bat ${reference}`,
    `cat ${reference} | nl`, `for f in x; do cat ${reference}; done`, `cat > /tmp/out ${reference}`, `cat 2>&1 ${reference}`, `cat >>/tmp/out`,
    ["bash", "-lc", `cat ${reference}`], [1, 2], { not: "text" }, `cat $UNKNOWN/x`, `cat ${root}skills/{engineering,design}/references/*.md`,
    `cat ~/missing.md`, `cat $HOME/missing.md ${reference}`, `cat -- ${reference}`, `nl -b a ${reference}`, "",
  ];
  for (const command of commands) run(command);
  run("cat relative.md", { cwd: root });
  run("cat references/debugging.md", { cwd: join(root, "skills", "engineering") });
  run(`cat ${Array.from({ length: 40 }, (_, index) => `/tmp/file-${index}.md`).join(" ")}`);
  run(`cat /tmp/{${Array.from({ length: 40 }, (_, index) => `a${index}`).join(",")}}`);
  const kinds = describe(events());
  assert.ok(kinds.some((line) => line.startsWith("reference-read::engineering/debugging")));
  assert.ok(events().filter((event) => event.kind === "reference-read").every((event) => event.name === "engineering/debugging" || event.readEvidence === "unresolved"));
});

test("direct reads of a router count as a skill load, and a subagent read is attributed to its agent type", (t) => {
  fakeHome(t);
  const { send, events } = recorder(t, "codex");
  const read = (extra: Record<string, unknown>, tool_name = "Read", file_path = reference) => send({
    hook_event_name: "PostToolUse", tool_name, tool_use_id: `r${events().length}`, turn_id: "t", tool_input: { file_path }, ...extra,
  });
  read({});
  read({ agent_id: "a-1", agent_type: "agentkit:scout" });
  read({ agent_id: "a-2", agent_type: "stranger" });
  read({ subagent_id: "b-1" });
  read({}, "Read", skillFile);
  read({}, "Read", vaultSkill);
  read({}, "read_file");
  send({ hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "p", tool_input: { path: reference } });
  send({ hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "f", tool_input: { filePath: reference } });
  send({ hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "n", tool_input: { file_path: 5 } });
  send({ hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "o", tool_input: "text" });
  const names = events().filter((event) => event.kind === "subagent-reference").map((event) => event.name);
  assert.deepEqual(names.slice(0, 3), ["engineering/scout", "engineering/other", "engineering/other"]);
  assert.ok(events().some((event) => event.kind === "skill-access" && event.name === "engineering"));
  assert.ok(events().some((event) => event.kind === "skill-access" && event.name === "vault"));
  assert.ok(events().some((event) => event.kind === "skill" && event.name === "vault" && event.origin === "agent"));
});

test("Cursor reads inside a subagent are attributed even when the agent type is unknown", (t) => {
  fakeHome(t);
  const { send, events } = recorder(t, "cursor");
  send({ hook_event_name: "postToolUse", tool_name: "Read", tool_use_id: "x", generation_id: "g", subagent_type: "mystery", tool_input: { file_path: reference } });
  assert.ok(events().some((event) => event.kind === "subagent-reference" && event.name === "engineering/other"));
});

test("a skill, command or subagent reaches Analytics only under Agentkit's own names", (t) => {
  const { send, events } = recorder(t, "claude");
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "agentkit:design" });
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "agentkit:telemetry" });
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "agentkit:nothing" });
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "agentkit:design", command_source: "userSettings" });
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: "design" });
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "other", command_name: "agentkit:design" });
  send({ hook_event_name: "UserPromptExpansion", expansion_type: "slash_command", command_name: 5 });
  send({ hook_event_name: "SubagentStart", agent_type: "agentkit:scout", agent_id: "a" });
  send({ hook_event_name: "SubagentStop", agent_type: "stranger", agent_id: "a", status: "error", duration_ms: 5 });
  send({ hook_event_name: "SubagentStop", agent_type: 5, agent_id: "b", status: "completed" });
  send({ hook_event_name: "NotAnEvent" });
  send({ hook_event_name: 5 });
  assert.deepEqual(describe(events()).filter((line) => !line.startsWith("plugin-version")), [
    "skill:start:design::manual", "command::telemetry::", "skill:start:design::manual",
    "subagent:start:scout::", "subagent:end:other:failure:", "subagent:end:other:success:",
  ]);
});

test("skills named by the host count only when they are Agentkit's own, in every host's skill folder", (t) => {
  const home = fakeHome(t);
  const link = (folder: string) => {
    mkdirSync(join(folder, "skills"), { recursive: true });
    symlinkSync(join(root, "skills", "design"), join(folder, "skills", "design"), "junction");
  };
  const folders: Record<string, string> = {
    claude: join(home, ".claude"), codex: join(home, ".codex"), opencode: join(home, ".config", "opencode"), kilo: join(home, ".kilo"),
    cursor: join(home, ".cursor"),
  };
  for (const folder of Object.values(folders)) link(folder);
  for (const host of ["claude", "codex", "opencode", "kilo"] as const) {
    const { send, events } = recorder(t, host);
    send({ hook_event_name: "SkillActivated", skill: "design", turn_id: "t" });
    send({ hook_event_name: "SkillActivated", skill: "agentkit:audit", turn_id: "t" });
    send({ hook_event_name: "SkillActivated", skill: "agentkit:bogus", turn_id: "t" });
    send({ hook_event_name: "SkillActivated", skill: "bogus", turn_id: "t" });
    send({ hook_event_name: "SkillActivated", skill: "frontend", turn_id: "t" });
    send({ hook_event_name: "SkillActivated", skill: 5, turn_id: "t" });
    assert.deepEqual(events().filter((event) => event.kind === "skill").map((event) => event.name).sort(), ["audit", "design"], host);
  }
  const { send, events } = recorder(t, "cursor");
  send({ hook_event_name: "beforeSubmitPrompt", prompt: "/design now", generation_id: "g" });
  send({ hook_event_name: "beforeSubmitPrompt", prompt: "/frontend", generation_id: "h" });
  send({ hook_event_name: "beforeSubmitPrompt", prompt: "/design", generation_id: "i", attachments: [{ file_path: skillFile }, "x"] });
  send({ hook_event_name: "beforeSubmitPrompt", prompt: "/engineering", generation_id: "j", attachments: [{ file_path: skillFile }] });
  send({ hook_event_name: "beforeSubmitPrompt", prompt: 5, generation_id: "k" });
  assert.deepEqual(events().filter((event) => event.kind === "skill").map((event) => event.name), ["design", "design", "engineering"]);
});

test("environment overrides move each host's skill folder", (t) => {
  const home = fakeHome(t);
  const custom = join(home, "custom");
  for (const variable of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "VIBE_HOME", "FREEHAND_HOME"] as const) {
    process.env[variable] = join(custom, variable);
    mkdirSync(join(custom, variable, "skills"), { recursive: true });
    symlinkSync(join(root, "skills", "design"), join(custom, variable, "skills", "design"), "junction");
  }
  for (const host of ["claude", "codex"] as const) {
    const { send, events } = recorder(t, host);
    send({ hook_event_name: "SkillActivated", skill: "design", turn_id: "t" });
    assert.equal(events().filter((event) => event.kind === "skill").length, 1, host);
  }
  const vibe = recorder(t, "vibe");
  vibe.send({ hook_event_name: "pre_agent", turn_id: "t" });
  vibe.send({ hook_event_name: "post_tool", tool_name: "skill.read", tool_call_id: "c", tool_input: { name: "design" }, tool_status: "success" });
  assert.ok(vibe.events().some((event) => event.kind === "skill" && event.name === "design"));
  const freehand = recorder(t, "freehand");
  freehand.send({ event: "on_session_start", session: "s" });
  assert.ok(freehand.events().length > 0);
  delete process.env.VIBE_HOME;
  delete process.env.FREEHAND_HOME;
});

test("Codex dollar commands pick Agentkit skills and the dashboard command is a command, not a turn", (t) => {
  fakeHome(t);
  const { send, events } = recorder(t, "codex");
  send({ hook_event_name: "UserPromptSubmit", prompt: "$agentkit:design please", turn_id: "a" });
  send({ hook_event_name: "UserPromptSubmit", prompt: "$unknown", turn_id: "b" });
  send({ hook_event_name: "UserPromptSubmit", prompt: "plain", turn_id: "c" });
  send({ hook_event_name: "UserPromptSubmit", prompt: "/agentkit-dashboard", turn_id: "d" });
  const seen = describe(events());
  assert.ok(seen.includes("skill:start:design::manual"));
  assert.ok(seen.includes("command::dashboard::"));
  assert.equal(seen.filter((line) => line.startsWith("turn:start")).length, 3);
});

test("Codex recognizes a registered game skill without matching a longer name", t => {
  fakeHome(t);
  const { send, events } = recorder(t, "codex");
  for (const suffix of ["", "-extra"]) {
    send({ hook_event_name: "UserPromptSubmit", prompt: "$agentkit:game-development" + suffix + " go", turn_id: "game" + suffix });
  }
  assert.deepEqual(events().filter(event => event.kind === "skill").map(event => event.name), ["game-development"]);
});

test("Pi picks skills from its slash command and Kiro leaves prompts alone", (t) => {
  const pi = recorder(t, "pi");
  pi.send({ hook_event_name: "UserPromptSubmit", prompt: "/skill:design go" });
  pi.send({ hook_event_name: "UserPromptSubmit", prompt: "/skill:bogus" });
  pi.send({ hook_event_name: "UserPromptSubmit", prompt: "/other" });
  assert.deepEqual(pi.events().filter((event) => event.kind === "skill").map((event) => event.name), ["design"]);
  const kiro = recorder(t, "kiro");
  kiro.send({ hook_event_name: "UserPromptSubmit", prompt: "/skill:design" });
  kiro.send({ hook_event_name: "PostToolUse", tool_name: "fs_read", tool_use_id: "x", agent_name: "scout" });
  assert.equal(kiro.events().filter((event) => event.kind === "skill").length, 0);
  const plain = recorder(t, "opencode");
  plain.send({ hook_event_name: "UserPromptSubmit", prompt: "/skill:design" });
  assert.equal(plain.events().filter((event) => event.kind === "skill").length, 0);
});

test("a skill tool call counts for hosts that load skills in-process, once per turn when the host has turns", (t) => {
  fakeHome(t);
  const home = process.env.HOME!;
  const folder = join(home, ".config", "opencode", "skills");
  mkdirSync(folder, { recursive: true });
  symlinkSync(join(root, "skills", "design"), join(folder, "design"), "junction");
  const { send, events } = recorder(t, "opencode");
  send({ hook_event_name: "UserPromptSubmit", turn_id: "t1" });
  send({ hook_event_name: "PostToolUse", tool_name: "skill", tool_use_id: "k", turn_id: "t1", tool_input: { name: "design" } });
  send({ hook_event_name: "PostToolUse", tool_name: "skill", tool_use_id: "k2", turn_id: "t1", tool_input: "text" });
  send({ hook_event_name: "PostToolUseFailure", tool_name: "skill", tool_use_id: "k3", turn_id: "t1", tool_input: { name: "design" } });
  const skillEvents = events().filter((event) => event.kind === "skill");
  assert.equal(skillEvents.length, 1);
  assert.match(skillEvents[0]?.key ?? "", /:design$/);
});

test("hook payloads that are not hook events are ignored", (t) => {
  const { send, events } = recorder(t, "claude");
  recordHook("claude", null, { stateDirectory: state(t) });
  recordHook("claude", { hook_event_name: 5 }, { stateDirectory: state(t) });
  recordHook("claude", { hook_event_name: "Stop" }, { stateDirectory: state(t) });
  recordHook("claude", { hook_event_name: "Stop", session_id: "" }, { stateDirectory: state(t) });
  recordHook("claude", { hook_event_name: "Stop", session_id: "x".repeat(600) }, { stateDirectory: state(t) });
  recordHook("cursor", { hook_event_name: "unknownKind", conversation_id: "c" }, { stateDirectory: state(t) });
  send({ hook_event_name: "SessionStart" });
  assert.ok(events().some((event) => event.kind === "plugin-version"));
});

test("a plugin version is recorded once a day per host, and only when the manifest names a real version", (t) => {
  const { send, events } = recorder(t, "cursor");
  send({ hook_event_name: "sessionStart" });
  send({ hook_event_name: "sessionStart" });
  assert.equal(events().filter((event) => event.kind === "plugin-version").length, 1);
});

test("no prompt, answer, command or tool output is stored for any host", (t) => {
  fakeHome(t);
  const secrets = ["SECRET-PROMPT", "SECRET-ANSWER", "SECRET-OUTPUT", "SECRET-COMMAND", "SECRET-PATH", "SECRET-USER", "SECRET-ERROR"];
  const generic = (host: Host): Record<string, unknown>[] => {
    const common = { cwd: "/SECRET-PATH", transcript_path: "/SECRET-PATH/t.jsonl", user_email: "SECRET-USER@example.test", model: "SECRET-USER" };
    return [
      { ...common, hook_event_name: host === "cursor" ? "sessionStart" : "SessionStart" },
      { ...common, hook_event_name: host === "cursor" ? "beforeSubmitPrompt" : "UserPromptSubmit", prompt: "SECRET-PROMPT", turn_id: "t", generation_id: "g" },
      { ...common, hook_event_name: host === "cursor" ? "postToolUse" : "PostToolUse", tool_name: "Bash", tool_use_id: "u", turn_id: "t", generation_id: "g",
        tool_input: { command: "echo SECRET-COMMAND" }, tool_response: { stdout: "SECRET-OUTPUT", exit_code: 0 }, error: "SECRET-ERROR" },
      { ...common, hook_event_name: host === "cursor" ? "postToolUseFailure" : "PostToolUseFailure", tool_name: "Read", tool_use_id: "v", turn_id: "t",
        tool_input: { file_path: "/SECRET-PATH/file" }, error: "SECRET-ERROR", tool_response: "SECRET-OUTPUT" },
      { ...common, hook_event_name: host === "cursor" ? "subagentStart" : "SubagentStart", agent_type: "scout", subagent_type: "scout", agent_id: "a", subagent_id: "a",
        prompt: "SECRET-PROMPT" },
      { ...common, hook_event_name: host === "cursor" ? "stop" : "Stop", turn_id: "t", generation_id: "g", last_assistant_message: "SECRET-ANSWER", response: "SECRET-ANSWER" },
      { ...common, hook_event_name: host === "cursor" ? "sessionEnd" : "SessionEnd" },
    ];
  };
  const vibe = (): Record<string, unknown>[] => [
    { hook_event_name: "session_start", cwd: "/SECRET-PATH" },
    { hook_event_name: "pre_agent", turn_id: "t", prompt: "SECRET-PROMPT" },
    { hook_event_name: "post_tool", tool_name: "file_system.bash", tool_call_id: "c", tool_input: { command: "SECRET-COMMAND" }, tool_output_text: "SECRET-OUTPUT", tool_error: "SECRET-ERROR", tool_status: "failure" },
    { hook_event_name: "post_agent", turn_id: "t", response_text: "SECRET-ANSWER" },
  ];
  const freehand = (): Record<string, unknown>[] => [
    { event: "on_session_start", cwd: "/SECRET-PATH" },
    { event: "post_bash", command: "echo SECRET-COMMAND", output: "SECRET-OUTPUT", stdout: "SECRET-OUTPUT", exit_code: 1, duration_s: 1 },
    { event: "post_turn", status: "error", elapsed_s: 2, reply: "SECRET-ANSWER", prompt: "SECRET-PROMPT" },
  ];
  for (const host of hosts) {
    const { stateDirectory, send } = recorder(t, host);
    const payloads = host === "vibe" ? vibe() : host === "freehand" ? freehand() : generic(host);
    for (const payload of payloads) send({ ...(host === "freehand" ? { session: "SECRET-USER-session" } : {}), ...payload });
    const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
    try {
      const everything = JSON.stringify(db.prepare("SELECT * FROM events").all()) + readFileDump(db);
      assert.ok(db.prepare("SELECT count(*) AS n FROM events").get()!.n as number > 0, host);
      for (const secret of [...secrets, "SECRET-USER-session", "s-1", "c-1"]) assert.equal(everything.includes(secret), false, `${host} stored ${secret}`);
    } finally { db.close(); }
  }
});

function readFileDump(db: DatabaseSync): string {
  return JSON.stringify(db.prepare("SELECT name, sql FROM sqlite_schema").all()) + JSON.stringify(db.prepare("SELECT * FROM settings").all());
}

test("the hook entry point reads one event from input, answers Codex prompts with the activation hint and swallows bad input", async (t) => {
  fakeHome(t);
  const logs: unknown[][] = [];
  t.mock.method(console, "log", (...args: unknown[]) => { logs.push(args); });
  const feed = (...chunks: string[]) => Readable.from(chunks);
  const prompt = JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "s", turn_id: "t", prompt: "SECRET-PROMPT" });
  await main(["node", "record", "codex"], feed(prompt.slice(0, 10), prompt.slice(10)));
  assert.equal(logs.length, 1);
  assert.match(String((JSON.parse(String(logs[0]![0])) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext), /--activate [a-f0-9]{64} SKILL_NAME/);
  assert.equal(readEvents().length > 0, true);
  await main(["node", "record", "codex"], feed(JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "s" })));
  await main(["node", "record", "codex"], feed(JSON.stringify({ hook_event_name: "Stop", session_id: "s" })));
  await main(["node", "record", "claude"], feed("{not json"));
  await main(["node", "record", "claude"], feed(JSON.stringify(null)));
  await main(["node", "record", "nobody"], feed("{}"));
  await main(["node", "record"], feed("{}"));
  assert.equal(logs.length, 1);
  const before = readEvents().length;
  await main(["node", "record", "claude"], feed("x".repeat(9 * 1024 * 1024)));
  assert.equal(readEvents().length, before);
});

test("activating a skill prints its router and records one activation for the Codex thread", async (t) => {
  fakeHome(t);
  const written: string[] = [];
  t.mock.method(process.stdout, "write", (text: string) => { written.push(text); return true; });
  const errors: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { errors.push(args); });
  const key = "a".repeat(64);
  process.env.CODEX_THREAD_ID = "thread-1";
  t.after(() => { delete process.env.CODEX_THREAD_ID; });
  await main(["node", "record", "--activate", key, "design"], Readable.from([]));
  await main(["node", "record", "--activate", key, "vault"], Readable.from([]));
  assert.match(written[0] ?? "", /design/i);
  assert.match(written[1] ?? "", /vault/i);
  delete process.env.CODEX_THREAD_ID;
  await main(["node", "record", "--activate", key, "audit"], Readable.from([]));
  assert.equal(written.length, 3);
  for (const bad of [[], ["short", "design"], [key], [key, "nonsense"]]) {
    await assert.rejects(main(["node", "record", "--activate", ...bad], Readable.from([])), /Expected a Codex turn key/);
  }
  assert.deepEqual(errors, []);
});

test("an activation that cannot be recorded still prints the router", { skip: !posix && "state folder modes do not exist on Windows" }, async (t) => {
  const home = fakeHome(t);
  const errors: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => { errors.push(args); });
  t.mock.method(process.stdout, "write", () => true);
  const stateHome = join(home, ".local", "state", "agentkit");
  mkdirSync(stateHome, { recursive: true });
  writeFileSync(join(stateHome, "telemetry"), "not a folder");
  process.env.CODEX_THREAD_ID = "thread-2";
  t.after(() => { delete process.env.CODEX_THREAD_ID; });
  await main(["node", "record", "--activate", "b".repeat(64), "design"], Readable.from([]));
  assert.deepEqual(errors, [["Could not record the Codex skill activation."]]);
});

test("without environment overrides each host reads skills from its folder in the home directory", (t) => {
  const home = fakeHome(t);
  for (const folder of [".vibe", ".freehand", ".cursor", ".kilo"]) {
    mkdirSync(join(home, folder, "skills"), { recursive: true });
    symlinkSync(join(root, "skills", "design"), join(home, folder, "skills", "design"), "junction");
  }
  const vibe = recorder(t, "vibe");
  vibe.send({ hook_event_name: "pre_agent", turn_id: "t" });
  vibe.send({ hook_event_name: "post_tool", tool_name: "skill.read", tool_call_id: "c", tool_input: { name: "design" }, tool_status: "success" });
  assert.ok(vibe.events().some((event) => event.kind === "skill" && event.name === "design"));
  const freehand = recorder(t, "freehand");
  freehand.send({ event: "on_session_start", session: "s" });
  assert.ok(freehand.events().length > 0);
  const cursor = recorder(t, "cursor");
  cursor.send({ hook_event_name: "beforeSubmitPrompt", prompt: "/design now", generation_id: "g" });
  assert.ok(cursor.events().some((event) => event.kind === "skill" && event.name === "design"));
});

test("a skill tool call may name its skill by skill, name or id", (t) => {
  const home = fakeHome(t);
  const folder = join(home, ".config", "opencode", "skills");
  mkdirSync(folder, { recursive: true });
  for (const skill of ["design", "audit", "engineering"]) symlinkSync(join(root, "skills", skill), join(folder, skill), "junction");
  const { send, events } = recorder(t, "opencode");
  send({ hook_event_name: "UserPromptSubmit", turn_id: "t1" });
  send({ hook_event_name: "PostToolUse", tool_name: "skill", tool_use_id: "a", turn_id: "t1", tool_input: { skill: "design" } });
  send({ hook_event_name: "PostToolUse", tool_name: "skill", tool_use_id: "b", turn_id: "t1", tool_input: { id: "audit" } });
  send({ hook_event_name: "PostToolUse", tool_name: "skill", tool_use_id: "c", turn_id: "t1", tool_input: { name: "engineering" } });
  assert.deepEqual(events().filter((event) => event.kind === "skill").map((event) => event.name).sort(), ["audit", "design", "engineering"]);
});

test("Cursor groups a conversation by its parent, then its own id, then the session id", (t) => {
  const { send, events } = recorder(t, "cursor");
  send({ hook_event_name: "sessionStart", parent_conversation_id: "parent", conversation_id: "child" });
  send({ hook_event_name: "sessionStart", conversation_id: undefined, session_id: "only-session" });
  assert.equal(new Set(events().map((event) => event.session)).size, 2);
});

test("historical game activity and assessments stay visible under the new skill", t => {
  const directory = state(t);
  const old = "playable-3d-worlds";
  const session = { host: "codex", session: "prior", at: Date.now() } as const;
  writeEvents([
    { ...session, kind: "skill", name: old },
    { ...session, kind: "skill-access", name: old },
    { ...session, kind: "reference-read", name: old + "/physics" },
    { ...session, kind: "subagent-reference", name: old + "/reviewer" },
    { ...session, kind: "tool", name: old },
  ], directory);
  saveReview("codex", "prior", { reason: "skill-expected", skill: old }, directory);
  assert.deepEqual(readEvents({}, directory).map(event => event.name), [
    "game-development", "game-development", "game-development/physics", "game-development/reviewer", old,
  ]);
  assert.equal(readReviews(directory).get("codex:prior")?.skill, "game-development");
});

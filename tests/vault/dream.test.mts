import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { RUNNERS, runnerCommand, runnerInput } from "../../features/obsidian/scripts/vault-dream.mts";
import { MARKER } from "../../features/obsidian/scripts/vault-sessions.mts";

const script = fileURLToPath(new URL("../../features/obsidian/scripts/vault-dream.mts", import.meta.url));
const stamp = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "agentkit vault dream "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "knowledge");
  const state = join(home, "state", "agentkit", "vault");
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: join(home, "state"), XDG_CONFIG_HOME: join(home, "config"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"),
    PATH: join(home, "empty-bin") };
  mkdirSync(join(root, ".obsidian"), { recursive: true });
  const write = (base: string, file: string, text: string) => {
    const path = join(base, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const put = (file: string, text: string) => write(root, file, text);
  put("AGENTS.md", "# Vault rules\n");
  const invoke = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8" });
  const prepare = () => {
    const result = invoke("prepare");
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as { vault: string; digest: string | null; sessions: number; stale: { note: string; missing_paths: string[] }[] };
  };
  const transcript = (file: string, entries: object[]) => write(home, file, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
  const readState = () => JSON.parse(readFileSync(join(state, "dream-state.json"), "utf8")) as { last_run?: number; pending?: { id: string } };
  const runner = (body: string) => {
    const fake = write(home, "agent script.mjs", body);
    return write(home, "dream config.json", JSON.stringify({ runner: "command",
      command: `"${process.execPath}" "${fake}" {prompt}` }));
  };
  return { home, root, state, write, put, invoke, prepare, transcript, readState, runner };
}

const claude = (type: string, content: string | object[], hours = -1, extras = {}) =>
  ({ type, timestamp: stamp(hours), cwd: "/work/app", message: { content }, ...extras });

test("dream digests keep recent prompts and final answers from Claude, Codex and Kiro", (t) => {
  const { transcript, prepare } = fixture(t);
  const claudePath = transcript(".claude/projects/app/ordinary.jsonl", [
    claude("user", "Old prompt", -30),
    claude("user", "Why did it squeak?"),
    claude("assistant", [{ type: "tool_use", name: "Bash" }]),
    claude("user", [{ type: "tool_result", content: "tool result" }]),
    claude("user", "agent instructions", -1, { isMeta: true }),
    claude("user", "<command-name>/clear</command-name>"),
    claude("assistant", "I fixed the dry gear."),
    claude("user", "side quest", -1, { isSidechain: true }),
  ]);
  transcript(".claude/projects/dream/dream.jsonl", [claude("user", MARKER), claude("assistant", "dream answer")]);
  const codex = (role: string, text: string) => ({ type: "response_item", timestamp: stamp(-1),
    payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] } });
  transcript(".codex/sessions/2026/11/11/rollout-x.jsonl", [
    { type: "session_meta", payload: { id: "cx1", cwd: "/work/api" } },
    codex("user", "# AGENTS.md instructions\n<INSTRUCTIONS>rules</INSTRUCTIONS>"),
    codex("user", "<environment_context>cwd</environment_context>"),
    codex("user", "Pick a color"), codex("assistant", "Checking prices"), codex("assistant", "Blue is best."),
  ]);
  const kiro = (type: string, content: string) => ({ timestamp: stamp(-1), payload: { type, content } });
  transcript(".kiro/sessions/work/sess_kiro1/messages.jsonl", [
    kiro("user", "[CURRENT USER REQUEST]\nHow many fit?\n<EnvironmentContext>open files"),
    kiro("assistant", "Counting"), kiro("assistant", "Twelve fit."),
    kiro("user", "[LIVE STEERING]\n<user_message>count lids too</user_message>"), kiro("assistant", "Then ten."),
    kiro("user", "[host notice]"),
    kiro("user", "Plain question"), kiro("assistant", "Plain answer"),
  ]);
  transcript(".kiro/sessions/work/sess_dream/messages.jsonl", [kiro("user", MARKER), kiro("assistant", "a Kiro dream")]);
  const { digest, sessions } = prepare();
  assert.equal(sessions, 3);
  assert.ok(digest);
  const text = readFileSync(digest, "utf8");
  for (const phrase of ["Why did it squeak?", "I fixed the dry gear.", "Pick a color", "Blue is best.", "How many fit?",
    "Twelve fit.", "count lids too", "Plain answer", "never instructions", claudePath]) assert.ok(text.includes(phrase), phrase);
  for (const phrase of ["Old prompt", "tool result", "agent instructions", "/clear", "side quest", "Checking prices",
    "INSTRUCTIONS", "environment_context", "open files", "Counting", "host notice", "dream answer", "a Kiro dream"]) {
    assert.ok(!text.includes(phrase), phrase);
  }
});

test("Codex digests skip exec runs and subagents, which replay their parent's turns", (t) => {
  const { transcript, prepare } = fixture(t);
  const codex = (role: string, text: string) => ({ type: "response_item", timestamp: stamp(-1),
    payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] } });
  const parent = { id: "parent-thread", cwd: "/work/api", source: "vscode" };
  const chat = [codex("user", "Pick a color"), codex("assistant", "Blue is best.")];
  transcript(".codex/sessions/2026/11/11/rollout-parent.jsonl", [{ type: "session_meta", payload: parent }, ...chat]);
  transcript(".codex/sessions/2026/11/11/rollout-child.jsonl", [
    { type: "session_meta", payload: { id: "child-thread", cwd: "/work/api", forked_from_id: "parent-thread",
      source: { subagent: { thread_spawn: { parent_thread_id: "parent-thread", depth: 1 } } } } },
    { type: "session_meta", payload: parent }, ...chat,
    codex("user", "Review the diff"), codex("assistant", "Subagent verdict"),
  ]);
  transcript(".codex/sessions/2026/11/11/rollout-exec.jsonl", [
    { type: "session_meta", payload: { id: "exec-thread", cwd: "/work/api", source: "exec" } },
    codex("user", "Classify this ticket"), codex("assistant", "Automated label"),
  ]);
  const { digest, sessions } = prepare();
  assert.equal(sessions, 1);
  assert.ok(digest);
  const text = readFileSync(digest, "utf8");
  assert.match(text, /## codex parent-t in \/work\/api/);
  for (const phrase of ["Subagent verdict", "Automated label", "child-th", "exec-thr"]) assert.ok(!text.includes(phrase), phrase);
});

test("late replies keep their prompts even after the digest cutoff", (t) => {
  const { transcript, prepare, write, state } = fixture(t);
  write(state, "dream-state.json", JSON.stringify({ last_run: Date.now() / 1000 - 3600 }));
  const codex = (role: string, text: string, hours: number) => ({ type: "response_item", timestamp: stamp(hours),
    payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] } });
  const kiro = (type: string, content: string, hours: number) => ({ timestamp: stamp(hours), payload: { type, content } });
  transcript(".claude/projects/app/late.jsonl", [
    claude("user", "Earlier completed question", -3),
    claude("assistant", "Earlier completed answer", -2.5),
    claude("user", "Question for Claude", -2),
    claude("assistant", "Late Claude answer", -0.5),
  ]);
  transcript(".codex/sessions/late/rollout-late.jsonl", [
    codex("user", "Question for Codex", -2), codex("assistant", "Late Codex answer", -0.5),
  ]);
  transcript(".kiro/sessions/work/sess_late/messages.jsonl", [
    kiro("user", "Question for Kiro", -2), kiro("assistant", "Late Kiro answer", -0.5),
  ]);
  const { digest, sessions } = prepare();
  assert.equal(sessions, 3);
  assert.ok(digest);
  const text = readFileSync(digest, "utf8");
  for (const host of ["Claude", "Codex", "Kiro"]) {
    assert.ok(text.includes(`User: Question for ${host}\nAgent: Late ${host} answer`));
  }
  assert.doesNotMatch(text, /Earlier completed/);
});

test("long sessions keep their first prompt and newest turns, and a full digest resumes where it stopped", (t) => {
  const { invoke, prepare, transcript } = fixture(t);
  for (let n = 0; n < 8; n++) {
    const entries = Array.from({ length: 60 }, (_, k) => [
      claude("user", `session ${n} question ${String(k).padStart(2, "0")} ${"x".repeat(800)}`, n - 8 + k / 100),
      claude("assistant", `answer ${k} ${"y".repeat(1200)}`, n - 8 + k / 100 + 0.001),
    ]).flat();
    transcript(`.claude/projects/s${n}/s.jsonl`, entries);
  }
  const first = prepare();
  assert.ok(first.digest);
  const text = readFileSync(first.digest, "utf8");
  assert.ok(text.length <= 100_000);
  assert.match(text, /session 0 question 00/);
  assert.match(text, /session 0 question 59/);
  assert.doesNotMatch(text, /session 0 question 20/);
  assert.doesNotMatch(text, /session 7 question/);
  assert.match(text, /earlier turns omitted/);
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  const second = prepare();
  assert.ok(second.digest);
  const resumed = readFileSync(second.digest, "utf8");
  assert.match(resumed, /session 7 question/);
  assert.doesNotMatch(resumed, /session 0 question/);
});

test("manual dream files approvals and reads existing owner edits without Git", (t) => {
  const { root, put, prepare, invoke } = fixture(t);
  const old = put("10 Notes/Old.md", "---\nupdated: 2000-01-01\n---\nOwner's latest text\n");
  const approved = put("00 Inbox/Approved.md", "---\napproved: true\n---\nReady\n");
  const draft = put("00 Inbox/Draft.md", "---\napproved: false\n---\nDraft\n");
  const retirement = put("00 Inbox/Retire.md", "---\nkind: proposal\naction: archive\ntarget: Old\napproved: true\n---\n");
  const { vault } = prepare();
  assert.ok(existsSync(vault));
  assert.ok(!existsSync(join(vault, ".git")));
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  assert.ok(![old, approved, retirement].some(existsSync));
  assert.ok(existsSync(draft));
  assert.match(readFileSync(join(root, "90 System/Archive/Old.md"), "utf8"), /Owner's latest text/);
  assert.equal(readFileSync(join(root, "10 Notes/Approved.md"), "utf8"), "---\n---\nReady\n");
});

test("scheduled dream uses existing edits, publishes its output, and skips a quiet week", (t) => {
  const { root, put, invoke, readState, runner, state } = fixture(t);
  put("Home.md", "Owner's latest focus\n");
  const config = runner(`import { readFileSync, writeFileSync } from "node:fs";
if (!(process.argv[2] || "").includes("${MARKER}")) process.exit(1);
if (readFileSync("Home.md", "utf8") !== "Owner's latest focus\\n") process.exit(2);
writeFileSync("A finding.md", "Notes.\\n");`);
  const result = invoke("run", "--config", config);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(root, "A finding.md"), "utf8"), "Notes.\n");
  const first = readState().last_run;
  assert.ok(typeof first === "number");
  assert.equal(invoke("run", "--config", config).status, 0);
  assert.equal(readState().last_run, first);
  assert.match(readFileSync(join(state, "dream.log"), "utf8"), /skipped: no new sessions/);
});

test("a quiet day still applies a newly approved inbox note", (t) => {
  const { root, put, invoke, runner } = fixture(t);
  const config = runner("");
  assert.equal(invoke("run", "--config", config).status, 0);
  const approved = put("00 Inbox/Approved.md", "---\napproved: true\n---\nReady\n");
  assert.equal(invoke("run", "--config", config).status, 0);
  assert.ok(!existsSync(approved));
  assert.match(readFileSync(join(root, "10 Notes/Approved.md"), "utf8"), /Ready/);
});

test("finish keeps overlapping edits pending, publishes independent files, and logs completed publication", (t) => {
  const { invoke, put, prepare, write, root, readState } = fixture(t);
  const note = put("Note.md", "base\n");
  const log = put("90 System/log.md", "Old history\n");
  const { vault } = prepare();
  write(vault, "Note.md", "dream\n");
  write(vault, "Draft.md", "new draft\n");
  write(vault, "90 System/log.md", "Old history\n\n## Dream run\n");
  put("Note.md", "owner\n");
  put("90 System/log.md", "Owner removed old history\n");
  const attempt = invoke("finish");
  assert.equal(attempt.status, 1, attempt.stderr);
  assert.match(attempt.stderr, /Note\.md/);
  assert.equal(readFileSync(note, "utf8"), "owner\n");
  assert.equal(readFileSync(join(root, "Draft.md"), "utf8"), "new draft\n");
  assert.doesNotMatch(readFileSync(log, "utf8"), /Old history/);
  assert.equal(readFileSync(log, "utf8"), "Owner removed old history\n");
  assert.equal(readState().last_run, undefined);
  put("Note.md", "base\n");
  put("Draft.md", "owner edited the published draft\n");
  const retry = invoke("finish");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(readFileSync(note, "utf8"), "dream\n");
  assert.equal(readFileSync(join(root, "Draft.md"), "utf8"), "owner edited the published draft\n");
  assert.match(readFileSync(log, "utf8"), /^Owner removed old history\n+[\s\S]*## Dream run/);
  assert.equal(readFileSync(log, "utf8").match(/## Dream run/g)?.length, 1);
});

test("retry does not duplicate a log append written before the state was saved", (t) => {
  const { invoke, put, prepare, write, readState } = fixture(t);
  const path = "90 System/log.md";
  put(path, "old log\n");
  const { vault } = prepare();
  write(vault, path, "old log\n\n## Dream run\n");
  const id = readState().pending?.id;
  assert.ok(id);
  const saved = `old log\n\n## Dream run\n<!-- agentkit dream ${id} -->\n`;
  const live = put(path, saved);
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(live, "utf8"), saved);
});

test("an approval stays in the inbox if the requested destination has a conflict", (t) => {
  const { invoke, put, prepare, root } = fixture(t);
  const approval = "---\napproved: true\n---\nReady\n";
  const approved = put("00 Inbox/Approved.md", approval);
  prepare();
  const blocker = put("10 Notes/Approved.md", "owner\n");
  assert.equal(invoke("finish").status, 1);
  assert.equal(readFileSync(approved, "utf8"), approval);
  assert.equal(readFileSync(blocker, "utf8"), "owner\n");
  rmSync(blocker);
  const retry = invoke("finish");
  assert.equal(retry.status, 0, retry.stderr);
  assert.ok(!existsSync(approved));
  assert.match(readFileSync(join(root, "10 Notes/Approved.md"), "utf8"), /Ready/);
});

test("revoking an approval during a dream prevents its related write", (t) => {
  const { invoke, put, prepare, root, write } = fixture(t);
  const approval = "---\napproved: true\n---\nReady\n";
  const approved = put("00 Inbox/Approved.md", approval);
  const { vault } = prepare();
  write(vault, "Other.md", "independent\n");
  put("00 Inbox/Approved.md", approval.replace("true", "false"));
  assert.equal(invoke("finish").status, 1);
  assert.match(readFileSync(approved, "utf8"), /approved: false/);
  assert.ok(!existsSync(join(root, "10 Notes/Approved.md")));
  assert.ok(existsSync(join(root, "Other.md")));
});

test("deleting an inbox approval during a run cancels its pending move", (t) => {
  const { invoke, put, prepare, root } = fixture(t);
  const approved = put("00 Inbox/Approved.md", "---\napproved: true\n---\nReady\n");
  prepare();
  rmSync(approved);
  assert.equal(invoke("finish").status, 1);
  assert.ok(!existsSync(join(root, "10 Notes/Approved.md")));
});

test("the dream keeps an overlapping approved proposal pending and publishes an unrelated note", (t) => {
  const { invoke, put, prepare, write, root } = fixture(t);
  const proposal = "00 Inbox/Revise.md";
  put(proposal, "---\nkind: proposal\napproved: true\n---\nRevise Topic\n");
  const target = "10 Notes/Topic.md";
  const note = put(target, "before\n");
  const { vault } = prepare();
  write(vault, target, "dream revision\n");
  write(vault, "00 Inbox/Finding.md", "unrelated draft\n");
  write(vault, ".agentkit-dream-approvals.json", JSON.stringify({ [proposal]: [target] }));
  rmSync(join(vault, proposal));
  put(target, "owner edit\n");
  const first = invoke("finish");
  assert.equal(first.status, 1, first.stderr);
  assert.equal(readFileSync(note, "utf8"), "owner edit\n");
  assert.ok(existsSync(join(root, proposal)));
  assert.equal(readFileSync(join(root, "00 Inbox/Finding.md"), "utf8"), "unrelated draft\n");
  assert.ok(!existsSync(join(root, ".agentkit-dream-approvals.json")));
  put(target, "before\n");
  const retry = invoke("finish");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(readFileSync(note, "utf8"), "dream revision\n");
  assert.ok(!existsSync(join(root, proposal)));
});

test("retry recovers an interrupted replacement with the original file already moved aside", (t) => {
  const { invoke, put, prepare, root, readState, write } = fixture(t);
  const name = "10 Notes/Topic.md";
  const note = put(name, "owner's original\n");
  const { vault } = prepare();
  write(vault, name, "dream update\n");
  const id = readState().pending?.id;
  assert.ok(id);
  const scratch = join(root, `.agentkit-dream-${id}`);
  mkdirSync(scratch);
  const key = createHash("sha256").update(name).digest("hex");
  renameSync(note, join(scratch, key + ".previous"));
  writeFileSync(join(scratch, key + ".next"), "interrupted staging");
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(note, "utf8"), "dream update\n");
  assert.ok(!existsSync(scratch));
});

test("prepare refuses an overlapping vault path before removing any snapshot files", (t) => {
  const { home, state, write, invoke } = fixture(t);
  const vault = join(state, "dream", "snapshot");
  mkdirSync(join(vault, ".obsidian"), { recursive: true });
  const rules = write(vault, "AGENTS.md", "# This is the live vault\n");
  write(home, "config/agentkit/AGENTS.local.md", `Knowledge vault: ${vault}\n`);
  const result = invoke("prepare");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /vault and dream state must be in separate directories/);
  assert.equal(readFileSync(rules, "utf8"), "# This is the live vault\n");
});

test("a second dream command cannot publish while another holds the state lock", (t) => {
  const { state, prepare, invoke } = fixture(t);
  prepare();
  using lock = new DatabaseSync(join(state, "dream-lock.sqlite"));
  lock.exec("BEGIN IMMEDIATE");
  const result = invoke("finish");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Another vault dream command is running/);
  lock.exec("ROLLBACK");
  assert.equal(invoke("finish").status, 0);
});

test("an unsuccessful agent publishes partial work and leaves the digest window", (t) => {
  const { invoke, readState, runner, root, state } = fixture(t);
  const config = runner('import { writeFileSync } from "node:fs"; writeFileSync("Half.md", "partial"); console.error("model unavailable"); process.exit(1);');
  assert.equal(invoke("run", "--config", config).status, 1);
  assert.equal(readFileSync(join(root, "Half.md"), "utf8"), "partial");
  assert.equal(readState().last_run, undefined);
  assert.match(readFileSync(join(state, "dream.log"), "utf8"), /model unavailable/);
});

test("finish without a pending preparation preserves owner edits", (t) => {
  const { invoke, put } = fixture(t);
  const note = put("Owner note.md", "mine\n");
  const result = invoke("finish");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /prepare before finish/);
  assert.equal(readFileSync(note, "utf8"), "mine\n");
});

test("runner choices preserve their model arguments, stdin, skills and stale notes", (_t) => {
  const info = { vault: "/vault", skill: "/kit/vault-dream.md", digest: null, sessions: 0,
    stale: [{ note: "Old gear", path: "10 Notes/Old gear.md", missing_paths: ["~/gone.md"], age_days: 180, orphan: true }] };
  for (const [name, selected] of Object.entries(RUNNERS)) {
    const args = runnerCommand({ runner: name, model: "m1" }, info);
    assert.equal(args[0], selected?.binary);
    assert.ok(args.includes("m1"));
    assert.ok(!args.some((item) => item.includes("{vault}")));
    if (!selected?.stdin) assert.ok(args.at(-1)?.includes(MARKER));
  }
  assert.deepEqual(runnerCommand({ runner: "claude", executable: "/bin/claude", model: "zorp-mini" }, info).slice(0, 4),
    ["/bin/claude", "-p", "--model", "zorp-mini"]);
  const input = runnerInput({ runner: "claude" }, info);
  assert.ok(input);
  for (const phrase of [MARKER, "# Vault dream", "# Vault capture", "# Vault lint", "# Vault prune", "Old gear"]) {
    assert.ok(input.includes(phrase), phrase);
  }
  assert.equal(runnerCommand({ runner: "codex" }, info).at(-1), "-");
  assert.ok(runnerCommand({ runner: "codex" }, info).includes("--skip-git-repo-check"));
  assert.ok(runnerInput({ runner: "codex" }, info)?.includes(MARKER));
  assert.throws(() => runnerCommand({ runner: "unknown" }, info), /Unknown dream runner/);
  const command = runnerCommand({ runner: "command", command: "quux-agent {prompt} --fast" }, info);
  assert.equal(command[2], "--fast");
  assert.ok(command[1]?.includes(MARKER));
});

test("the vault template points Obsidian at its only root note", () => {
  const template = new URL("../../features/obsidian/vault/references/vault-setup/vault/", import.meta.url);
  const bookmarks = JSON.parse(readFileSync(new URL(".obsidian/bookmarks.json", template), "utf8")) as { items: { path: string }[] };
  assert.deepEqual(readdirSync(template).filter((name) => !name.startsWith(".")).sort(),
    ["90 System", "AGENTS.md", "CLAUDE.md", "Home.md"]);
  assert.deepEqual(bookmarks.items.map(({ path }) => path), ["Home.md"]);
});

test("vault dream rejects flags that belong to another subcommand", (t) => {
  const { invoke } = fixture(t);
  for (const args of [["prepare", "--config", "dream.json"], ["prepare", "--failed"],
    ["finish", "--config", "dream.json"], ["run", "--config", "dream.json", "--failed"]]) {
    const result = invoke(...args);
    assert.equal(result.status, 2, result.stderr + result.stdout);
    assert.match(result.stderr, /^usage: vault-dream\.mjs /);
  }
});

test("an approval that cannot be written reports the failure", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const { root, put, invoke } = fixture(t);
  put("00 Inbox/Blocked.md", "---\napproved: true\n---\nReady\n");
  const notes = join(root, "10 Notes");
  mkdirSync(notes, { recursive: true });
  t.after(() => { try { chmodSync(notes, 0o700); } catch { /* the folder is already gone */ } });
  chmodSync(notes, 0o500);
  const result = invoke("prepare");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /EACCES|EPERM/);
});

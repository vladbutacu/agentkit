import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { RUNNERS, runnerCommand, runnerInput } from "../../features/obsidian/scripts/vault-dream.mjs";
import { MARKER } from "../../features/obsidian/scripts/vault-sessions.mjs";

const script = fileURLToPath(new URL("../../features/obsidian/scripts/vault-dream.mjs", import.meta.url));
const stamp = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "agentkit vault dream "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "knowledge");
  const state = join(home, "state", "agentkit", "vault");
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: join(home, "state"), XDG_CONFIG_HOME: join(home, "config"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"), GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(home, "gitconfig") };
  mkdirSync(join(root, ".obsidian"), { recursive: true });
  const write = (base: string, file: string, text: string) => {
    const path = join(base, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const put = (file: string, text: string) => write(root, file, text);
  put("AGENTS.md", "# Vault rules\n");
  const git = (...args: string[]) => {
    const child = spawnSync("git", ["-C", root, ...args], { env, encoding: "utf8" });
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  };
  git("init", "-q");
  const commit = () => {
    git("add", "-A");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@localhost", "commit", "-qm", "setup");
  };
  commit();
  const invoke = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8" });
  const prepare = () => {
    const result = invoke("prepare");
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as { vault: string; digest: string | null; sessions: number; stale: { note: string; missing_paths: string[] }[] };
  };
  const transcript = (file: string, entries: object[]) => write(home, file, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
  const readState = () => JSON.parse(readFileSync(join(state, "dream-state.json"), "utf8")) as { last_run?: number; digest?: string };
  const runner = (body: string) => {
    const fake = write(home, "agent script.mjs", body);
    return write(home, "dream config.json", JSON.stringify({ runner: "command",
      command: `"${process.execPath}" "${fake}" {prompt}` }));
  };
  return { home, root, state, write, put, git, commit, invoke, prepare, transcript, readState, runner };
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

test("prepare applies only owner-approved notes and archive proposals, and finish commits the changes", (t) => {
  const { root, put, commit, git, prepare, invoke } = fixture(t);
  const old = put("10 Notes/Old.md", "---\nupdated: 2000-01-01\n---\nOld\n");
  put("10 Notes/Obsolete.md", "---\nupdated: 2000-01-01\n---\nSee `~/gone-zq/old.md`.\n");
  const inbox = "---\ndescription: d\napproved: false\n---\nBlue.\n";
  put("00 Inbox/Approved.md", inbox);
  const draft = put("00 Inbox/Draft.md", inbox);
  const merge = put("00 Inbox/Merge.md", "---\nkind: proposal\napproved: true\n---\n");
  const archive = "---\nkind: proposal\naction: archive\ntarget: \"[[Old]]\"\napproved: false\n---\n";
  put("00 Inbox/Retire.md", archive);
  commit();
  const confirmed = put("00 Inbox/Approved.md", inbox.replace("false", "true"));
  const retired = put("00 Inbox/Retire.md", archive.replace("false", "true"));
  assert.deepEqual(prepare().stale.map(({ note, missing_paths }) => ({ note, missing_paths })),
    [{ note: "Obsolete", missing_paths: ["~/gone-zq/old.md"] }]);
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  assert.ok(![old, retired, confirmed].some(existsSync));
  assert.ok([draft, merge, join(root, "90 System/Archive/Old.md")].every(existsSync));
  assert.equal(readFileSync(join(root, "10 Notes/Approved.md"), "utf8"), "---\ndescription: d\n---\nBlue.\n");
  assert.equal(git("status", "--porcelain"), "");
});

test("an approved retirement waits for uncommitted changes to its target", (t) => {
  const { git, invoke, put, commit, prepare, root } = fixture(t);
  const target = "10 Notes/Old.md";
  put(target, "Committed note\n");
  commit();
  const note = put(target, "Uncommitted owner edit\n");
  const proposal = put("00 Inbox/Retire.md", "---\nkind: proposal\naction: archive\ntarget: Old\napproved: true\n---\n");
  prepare();
  assert.equal(invoke("finish").status, 0);
  assert.equal(readFileSync(note, "utf8"), "Uncommitted owner edit\n");
  assert.ok(existsSync(proposal));
  assert.ok(!existsSync(join(root, "90 System/Archive/Old.md")));
  assert.equal(git("log", "-1", "--format=%s").trim(), "setup");
});

test("a successful scheduled command commits with the dream identity, keeps owner edits and skips a quiet week", (t) => {
  const { git, invoke, put, readState, runner, state } = fixture(t);
  put("Owner note.md", "mine\n");
  const config = runner(`import { writeFileSync } from "node:fs";
if (!(process.argv[2] || "").includes("${MARKER}")) process.exit(1);
writeFileSync("A finding.md", "Notes.\\n");`);
  const started = Date.now() / 1000;
  const result = invoke("run", "--config", config);
  const finished = Date.now() / 1000;
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git("log", "-1", "--format=%an|%cn").trim(), "agentkit dream|agentkit dream");
  assert.match(git("show", "--name-only", "--format=%s"), /A finding.md/);
  assert.doesNotMatch(git("show", "--name-only", "--format=%s"), /Owner/);
  assert.match(git("status", "--porcelain"), /Owner note.md/);
  const first = readState().last_run;
  assert.ok(typeof first === "number" && first >= started && first <= finished);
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

test("finish commits only isolated output and leaves concurrent owner changes staged or unstaged", (t) => {
  const { git, invoke, put, prepare, write, root } = fixture(t);
  const { vault } = prepare();
  write(vault, "Dream note.md", "dream\n");
  put("Owner note.md", "owner\n");
  git("add", "Owner note.md");
  put("Another owner note.md", "owner\n");
  assert.equal(invoke("finish").status, 0);
  assert.equal(git("show", "--format=", "--name-only").trim(), "Dream note.md");
  assert.equal(readFileSync(join(root, "Dream note.md"), "utf8"), "dream\n");
  assert.match(git("status", "--porcelain"), /^A  "?Owner note.md"?$/m);
  assert.match(git("status", "--porcelain"), /^\?\? "?Another owner note.md"?$/m);
});

test("an unrelated owner commit does not strand isolated dream changes", (t) => {
  const { git, invoke, put, prepare, write, root } = fixture(t);
  const { vault } = prepare();
  write(vault, "Dream.md", "dream\n");
  put("Owner.md", "owner\n");
  git("add", "Owner.md");
  git("-c", "user.name=Owner", "-c", "user.email=owner@localhost", "commit", "-qm", "Owner edit");
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git("log", "-2", "--format=%an").trim(), "agentkit dream\nOwner");
  assert.equal(readFileSync(join(root, "Owner.md"), "utf8"), "owner\n");
  assert.equal(readFileSync(join(root, "Dream.md"), "utf8"), "dream\n");
});

test("finish can retry an isolated correction after a committed owner conflict", (t) => {
  const { git, invoke, put, commit, prepare, write, root } = fixture(t);
  put("Note.md", "base\n");
  commit();
  const { vault } = prepare();
  write(vault, "Note.md", "dream\n");
  write(vault, "Other dream note.md", "dream output\n");
  put("Note.md", "owner\n");
  commit();
  assert.equal(invoke("finish").status, 1);
  assert.equal(readFileSync(join(root, "Note.md"), "utf8"), "owner\n");
  write(vault, "Note.md", "owner and dream\n");
  git("-C", vault, "add", "Note.md");
  const retry = invoke("finish");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(readFileSync(join(root, "Note.md"), "utf8"), "owner and dream\n");
  assert.equal(readFileSync(join(root, "Other dream note.md"), "utf8"), "dream output\n");
  assert.equal(git("status", "--porcelain"), "");
});

test("POSIX Markdown filenames with colons survive the pending state round trip", { skip: process.platform === "win32" }, (t) => {
  const { git, invoke, put, prepare } = fixture(t);
  put("Owner: topic.md", "owner\n");
  prepare();
  const result = invoke("finish");
  assert.equal(result.status, 0, result.stderr);
  assert.match(git("status", "--porcelain"), /Owner: topic/);
});

test("a concurrent edit to the same note blocks publication until the conflict is resolved", (t) => {
  const { git, invoke, put, commit, prepare, write } = fixture(t);
  const note = put("Note.md", "base\n");
  commit();
  const { vault } = prepare();
  write(vault, "Note.md", "dream\n");
  put("Note.md", "owner\n");
  assert.equal(invoke("finish").status, 1);
  assert.equal(readFileSync(note, "utf8"), "owner\n");
  put("Note.md", "base\n");
  assert.equal(invoke("finish").status, 0);
  assert.equal(readFileSync(note, "utf8"), "dream\n");
  assert.equal(git("status", "--porcelain"), "");
});

test("a blocked publication keeps approved inputs and their staged changes available for retry", (t) => {
  const { git, invoke, put, prepare, write, commit, root } = fixture(t);
  const file = "00 Inbox/Approved.md";
  const approval = "---\napproved: true\n---\nReady\n";
  put(file, approval.replace("true", "false"));
  commit();
  const approved = put(file, approval);
  git("add", file);
  const { vault } = prepare();
  write(vault, "Folder/Dream.md", "dream\n");
  const blocker = put("Folder", "owner\n");
  assert.equal(invoke("finish").status, 1);
  assert.equal(readFileSync(approved, "utf8"), approval);
  assert.equal(git("show", `:${file}`).replaceAll("\r\n", "\n"), approval);
  assert.equal(readFileSync(blocker, "utf8"), "owner\n");
  rmSync(blocker);
  const retry = invoke("finish");
  assert.equal(retry.status, 0, retry.stderr);
  assert.ok(!existsSync(approved));
  assert.match(readFileSync(join(root, "10 Notes/Approved.md"), "utf8"), /Ready/);
  assert.equal(git("status", "--porcelain"), "");
});

test("an unsuccessful agent still commits partial work and leaves the digest window", (t) => {
  const { git, invoke, readState, runner, state } = fixture(t);
  const config = runner('import { writeFileSync } from "node:fs"; writeFileSync("Half.md", "partial"); console.error("model unavailable"); process.exit(1);');
  assert.equal(invoke("run", "--config", config).status, 1);
  assert.match(git("show", "--name-only", "--format=%s"), /Half.md/);
  assert.equal(readState().last_run, undefined);
  assert.equal(readState().digest, undefined);
  assert.match(readFileSync(join(state, "dream.log"), "utf8"), /model unavailable/);
});

test("a rejected commit leaves the digest window unchanged", (t) => {
  const { git, invoke, readState, runner, state, put, root } = fixture(t);
  const hook = put(".git/hooks/pre-commit", "#!/bin/sh\necho blocked by hook >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  const config = runner('import { appendFileSync } from "node:fs"; appendFileSync("Half.md", "partial");');
  assert.equal(invoke("run", "--config", config).status, 1);
  assert.equal(git("log", "-1", "--format=%s").trim(), "setup");
  assert.equal(readState().last_run, undefined);
  assert.equal(readState().digest, undefined);
  assert.match(readFileSync(join(state, "dream.log"), "utf8"), /blocked by hook/);
  rmSync(hook);
  const retry = invoke("run", "--config", config);
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(readFileSync(join(root, "Half.md"), "utf8"), "partial");
  assert.equal(git("status", "--porcelain"), "");
});

test("finish without a pending preparation never commits the owner's edits", (t) => {
  const { git, invoke, put } = fixture(t);
  put("Owner note.md", "mine\n");
  const result = invoke("finish");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /prepare before finish/);
  assert.equal(git("log", "-1", "--format=%s").trim(), "setup");
  assert.match(git("status", "--porcelain"), /Owner note.md/);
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
  assert.ok(runnerInput({ runner: "codex" }, info)?.includes(MARKER));
  assert.throws(() => runnerCommand({ runner: "unknown" }, info), /Unknown dream runner/);
  const command = runnerCommand({ runner: "command", command: "quux-agent {prompt} --fast" }, info);
  assert.equal(command[2], "--fast");
  assert.ok(command[1]?.includes(MARKER));
});

test("the vault template points Obsidian at its only root note", () => {
  const template = new URL("../../features/obsidian/vault/references/vault-setup/vault/", import.meta.url);
  const bookmarks = JSON.parse(readFileSync(new URL(".obsidian/bookmarks.json", template), "utf8")) as { items: { path: string }[] };
  assert.deepEqual(readdirSync(template).filter((name) => !name.startsWith(".") && name !== "gitignore").sort(),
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

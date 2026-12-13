import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { RUNNERS, runnerCommand, runnerInput } from "../../features/obsidian/scripts/vault-dream.mts";
import { MARKER } from "../../features/obsidian/scripts/vault-sessions.mts";

const script = fileURLToPath(new URL("../../features/obsidian/scripts/vault-dream.mts", import.meta.url));
const USAGE = "usage: vault-dream.mjs run --config FILE | prepare | finish [--failed]";

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "agentkit dream direct "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "knowledge");
  const state = join(home, "state", "agentkit", "vault");
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: join(home, "state"), XDG_CONFIG_HOME: join(home, "config"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"), PATH: join(home, "empty-bin") };
  const write = (base: string, file: string, text: string) => {
    const path = join(base, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  mkdirSync(join(root, ".obsidian"), { recursive: true });
  write(root, "AGENTS.md", "# Vault rules\n");
  const invoke = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8" });
  const readState = () => JSON.parse(readFileSync(join(state, "dream-state.json"), "utf8")) as { last_run?: number; pending?: Record<string, unknown> };
  const saveState = (value: unknown) => write(state, "dream-state.json", typeof value === "string" ? value : JSON.stringify(value));
  const config = (value: unknown) => write(home, "dream.json", typeof value === "string" ? value : JSON.stringify(value));
  const agent = (body: string) => {
    const fake = write(home, "agent.mjs", body);
    return config({ runner: "command", command: `"${process.execPath}" "${fake}" {prompt}` });
  };
  return { home, root, state, env, write, invoke, readState, saveState, config, agent };
}

test("usage errors name the usage line", (t) => {
  const { invoke } = fixture(t);
  const help = invoke("--help");
  assert.deepEqual([help.status, help.stdout.trim()], [0, USAGE]);
  const unknown = invoke("--bogus");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option '--bogus'/);
  for (const args of [[], ["other"], ["prepare", "extra"], ["run"]]) {
    const result = invoke(...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stderr.trim(), args[0] === "run" ? "run needs --config" : USAGE);
  }
});

test("a missing vault stops the dream with a setup hint", (t) => {
  const { invoke, root } = fixture(t);
  rmSync(root, { recursive: true });
  const result = invoke("prepare");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No knowledge vault found; run the vault skill's vault-setup reference first/);
});

test("prepare refuses to start while a dream is pending", (t) => {
  const { invoke } = fixture(t);
  assert.equal(invoke("prepare").status, 0);
  const second = invoke("prepare");
  assert.equal(second.status, 1);
  assert.match(second.stderr, /A vault dream is pending\. Run finish before starting another\./);
});

test("damaged dream state is named and not overwritten", (t) => {
  const { invoke, saveState, state } = fixture(t);
  const valid = { root: "/v", id: "00000000-0000-0000-0000-000000000000", until: 1, digest: null, groups: [], completed: [] };
  const bad: [string, unknown, RegExp][] = [
    ["array", [], /Expected a JSON object/],
    ["not json", "{", /JSON|Expected property name/],
    ["old format", { pending: { base: "abc" } }, /pending Git-based vault dream/],
    ["last_run text", { last_run: "yesterday" }, /Invalid dream state/],
    ["last_run infinite", { last_run: 1e999 }, /Invalid dream state/],
    ["pending text", { pending: "x" }, /Invalid dream state/],
    ["pending null", { pending: null }, /Invalid dream state/],
    ["no root", { pending: { ...valid, root: undefined } }, /Invalid dream state/],
    ["bad id", { pending: { ...valid, id: "x" } }, /Invalid dream state/],
    ["id type", { pending: { ...valid, id: 5 } }, /Invalid dream state/],
    ["bad until", { pending: { ...valid, until: "soon" } }, /Invalid dream state/],
    ["infinite until", { pending: { ...valid, until: 1e999 } }, /Invalid dream state/],
    ["foreign digest", { pending: { ...valid, digest: "/etc/passwd" } }, /Invalid dream state/],
    ["groups type", { pending: { ...valid, groups: "x" } }, /Invalid dream state/],
    ["empty group", { pending: { ...valid, groups: [[]] } }, /Invalid dream state/],
    ["unsafe group", { pending: { ...valid, groups: [["../x"]] } }, /Invalid dream state/],
    ["group type", { pending: { ...valid, groups: ["x"] } }, /Invalid dream state/],
    ["completed type", { pending: { ...valid, completed: "x" } }, /Invalid dream state/],
    ["unsafe completed", { pending: { ...valid, completed: ["../x"] } }, /Invalid dream state/],
    ["published false", { pending: { ...valid, published: false } }, /Invalid dream state/],
    ["failed text", { pending: { ...valid, failed: "no" } }, /Invalid dream state/],
    ["missing fields", { pending: { root: "/v" } }, /Invalid dream state/],
  ];
  for (const [name, value, message] of bad) {
    saveState(value);
    const result = invoke("finish");
    assert.equal(result.status, 1, name);
    assert.match(result.stderr, message, name);
  }
  assert.ok(existsSync(join(state, "dream-state.json")));
});

test("an unusable configuration is named", (t) => {
  const { invoke, config } = fixture(t);
  for (const value of [[], { runner: 1 }, { model: 1 }, { executable: 1 }, { command: 1 }]) {
    const result = invoke("run", "--config", config(value));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Expected a JSON object|Invalid dream configuration/);
  }
  const missing = invoke("run", "--config", join(dirname(config({})), "absent.json"));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /ENOENT/);
});

test("a run with no runner or the runner none does nothing", (t) => {
  const { invoke, config, state } = fixture(t);
  for (const value of [{}, { runner: "none" }, { runner: "none", model: null }]) {
    assert.equal(invoke("run", "--config", config(value)).status, 0);
  }
  assert.ok(!existsSync(join(state, "dream-state.json")));
});

test("run reports an unknown runner, an empty command and a missing program in the log", (t) => {
  const { invoke, config, state } = fixture(t);
  const cases: [unknown, RegExp][] = [
    [{ runner: "bogus" }, /bogus failed: Unknown dream runner: bogus/],
    [{ runner: "command" }, /command failed: The command runner needs a command\./],
    [{ runner: "command", command: '"" {prompt}' }, /command failed: The dream command has no executable\./],
    [{ runner: "claude", executable: join(state, "no-such-program") }, /claude failed: spawnSync .*ENOENT/],
  ];
  for (const [value, message] of cases) {
    assert.equal(invoke("run", "--config", config(value)).status, 1, JSON.stringify(value));
    assert.match(readFileSync(join(state, "dream.log"), "utf8"), message);
    rmSync(join(state, "dream.log"));
  }
});

test("a pending dream is finished by the next run before anything new starts", (t) => {
  const { invoke, config, readState, saveState, state, agent } = fixture(t);
  assert.equal(invoke("prepare").status, 0);
  const pending = readState().pending!;
  assert.equal(invoke("run", "--config", agent("")).status, 1);
  assert.match(invoke("run", "--config", agent("")).stderr, /A vault dream is pending/);
  saveState({ pending: { ...pending, failed: false } });
  assert.equal(invoke("run", "--config", agent("")).status, 0);
  assert.ok(typeof readState().last_run === "number");
  assert.ok(!existsSync(join(state, "dream", "snapshot")));
  assert.equal(invoke("prepare").status, 0);
  saveState({ pending: { ...readState().pending, failed: true } });
  assert.equal(invoke("run", "--config", config({ runner: "bogus" })).status, 1);
  assert.equal(readState().last_run, undefined);
});

test("finish --failed keeps the digest window, and finish refuses a vault that moved", (t) => {
  const { invoke, home, readState, write, root } = fixture(t);
  assert.equal(invoke("prepare").status, 0);
  const other = join(home, "other vault");
  mkdirSync(join(other, ".obsidian"), { recursive: true });
  write(other, "AGENTS.md", "# Other\n");
  write(home, "config/agentkit/AGENTS.local.md", `Knowledge vault: ${other}\n`);
  const moved = invoke("finish");
  assert.equal(moved.status, 1);
  assert.match(moved.stderr, /configured vault changed during the dream/);
  rmSync(join(home, "config"), { recursive: true });
  const failed = invoke("finish", "--failed");
  assert.equal(failed.status, 0, failed.stderr);
  assert.equal(readState().last_run, undefined);
  assert.ok(existsSync(root));
});

test("a digest from recent sessions is written for the agent and removed when the dream finishes", (t) => {
  const { invoke, write, home } = fixture(t);
  const when = new Date(Date.now() - 3_600_000).toISOString();
  write(home, ".claude/projects/app/a.jsonl", [
    JSON.stringify({ type: "user", timestamp: when, cwd: "/w", message: { content: "Remember this" } }),
    JSON.stringify({ type: "assistant", timestamp: when, message: { content: "Noted" } }),
  ].join("\n") + "\n");
  const prepared = invoke("prepare");
  assert.equal(prepared.status, 0, prepared.stderr);
  const info = JSON.parse(prepared.stdout) as { digest: string | null; sessions: number };
  assert.equal(info.sessions, 1);
  assert.ok(info.digest && readFileSync(info.digest, "utf8").includes("Remember this"));
  assert.equal(invoke("finish").status, 0);
  assert.ok(info.digest && !existsSync(info.digest));
});

test("a failed preparation removes its snapshot and digest and leaves no pending dream", (t) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  const { invoke, root, write, home, state, readState } = fixture(t);
  const when = new Date(Date.now() - 3_600_000).toISOString();
  write(home, ".claude/projects/app/a.jsonl", JSON.stringify({ type: "user", timestamp: when, message: { content: "Hi" } }) + "\n");
  const secret = write(root, "locked.md", "x");
  chmodSync(secret, 0o000);
  try {
    const result = invoke("prepare");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /EACCES/);
  } finally {
    chmodSync(secret, 0o600);
  }
  assert.ok(!existsSync(join(state, "dream", "snapshot")));
  assert.ok(!existsSync(join(state, "dream", "digest.md")));
  assert.equal(existsSync(join(state, "dream-state.json")) ? readState().pending : undefined, undefined);
});

test("a successful agent output is logged and a quiet week is skipped", (t) => {
  const { invoke, agent, state, root } = fixture(t);
  const config = agent('import { writeFileSync } from "node:fs"; writeFileSync("Out.md", "x"); console.log("all good");');
  assert.equal(invoke("run", "--config", config).status, 0);
  assert.match(readFileSync(join(state, "dream.log"), "utf8"), /command finished: all good/);
  assert.equal(readFileSync(join(root, "Out.md"), "utf8"), "x");
});

const info = (digest: string | null) => ({ vault: "/vault", skill: "/kit/vault-dream.md", digest, sessions: 0, stale: [] });

test("runner prompts name the digest, or say that no sessions happened", (t) => {
  const { write, home } = fixture(t);
  const digest = write(home, "digest.md", "# Session digest\nBody\n");
  assert.match(runnerCommand({ runner: "opencode" }, info(digest)).at(-1)!, new RegExp(`digest of recent sessions is ${digest.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(runnerCommand({ runner: "kilo" }, info(null)).at(-1)!, /No sessions happened since the last dream/);
  assert.match(runnerCommand({ runner: "command", command: "tool {prompt}" }, info(null)).at(-1)!, /No notes look obsolete this run\./);
  assert.match(runnerCommand({ runner: "command", command: "tool" }, info(null)).at(-1)!, new RegExp(MARKER));
  assert.ok(runnerInput({ runner: "claude" }, info(digest))?.includes("Body"));
  assert.ok(runnerInput({ runner: "claude" }, info(null))?.includes("No sessions happened"));
  assert.equal(runnerInput({ runner: "opencode" }, info(null)), undefined);
  assert.equal(runnerInput({ runner: "bogus" }, info(null)), undefined);
  assert.equal(runnerInput({}, info(null)), undefined);
  assert.throws(() => runnerCommand({}, info(null)), /Unknown dream runner: undefined/);
  assert.throws(() => runnerCommand({ runner: "constructor" }, info(null)), /Unknown dream runner: constructor/);
  assert.ok(Object.keys(RUNNERS).length >= 6);
});

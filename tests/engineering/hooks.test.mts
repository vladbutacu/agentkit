import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const hook = fileURLToPath(new URL("../../dist/hooks/engineering/engineering-mode.mjs", import.meta.url));
const kiroHook = fileURLToPath(new URL("../../dist/hooks/engineering/kiro-mode.mjs", import.meta.url));

test("the mode survives compaction and reaches children without leaking between sessions", (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit hook state "));
  t.after(() => rmSync(state, { recursive: true, force: true }));

  function context(kind: string, session = "alpha", extra: object = {}): string {
    const result = spawnSync(process.execPath, [hook], {
      encoding: "utf8",
      env: { ...process.env, XDG_STATE_HOME: state },
      input: JSON.stringify({ hook_event_name: kind, session_id: session, ...extra }),
    });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout) as {
      hookSpecificOutput: { hookEventName: string; additionalContext: string };
    };
    assert.equal(output.hookSpecificOutput.hookEventName, kind);
    return output.hookSpecificOutput.additionalContext;
  }

  assert.match(context("SessionStart"), /Agentkit engineering mode: full\./);
  context("UserPromptSubmit", "alpha", { prompt: "/engineering-mode ultra" });
  assert.match(context("SessionStart", "alpha", { source: "compact" }), /Agentkit engineering mode: ultra\./);
  assert.match(context("SubagentStart"), /Agentkit engineering mode: ultra\./);
  assert.match(context("SessionStart", "beta"), /Agentkit engineering mode: full\./);
  assert.match(context("UserPromptSubmit", "alpha", { prompt: "/engineering-mode off" }), /Agentkit engineering mode: off\./);
  const childContext = context("SubagentStart");
  assert.match(childContext, /Agentkit engineering mode: off\./);
  assert.match(childContext, /Before drafting or revising text.*references\/prose\.md/);
});

test("malformed hook input is reported without failing the host session", (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit malformed hook "));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const diagnostic = "Agentkit could not process hook input; the host session will continue.";
  for (const script of [hook, kiroHook]) {
    const result = spawnSync(process.execPath, [script], {
      encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: state }, input: "{ malformed private prompt",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr.trim(), diagnostic);
    assert.doesNotMatch(result.stderr, /private prompt/);
  }
});

test("session mode publication is atomic and preserves the live file on rename failure", (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit atomic mode "));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const script = join(state, "atomic-mode.mjs");
  writeFileSync(script, `
    import assert from "node:assert/strict";
    import { createHash } from "node:crypto";
    import { createRequire, syncBuiltinESMExports } from "node:module";
    import { readdir } from "node:fs/promises";
    import { dirname, join } from "node:path";
    import { engineeringContext } from ${JSON.stringify(new URL("../../dist/hooks/engineering/context.mjs", import.meta.url).href)};
    const fs = createRequire(import.meta.url)("node:fs/promises");
    const modeFile = join(process.env.XDG_STATE_HOME, "agentkit", "engineering-mode", "claude", createHash("sha256").update("alpha").digest("hex"));
    const original = fs.rename;
    let entered;
    let release;
    const reached = new Promise((resolve) => { entered = resolve; });
    const barrier = new Promise((resolve) => { release = resolve; });
    await engineeringContext("claude", { session_id: "alpha", prompt: "/engineering-mode lite" }, "UserPromptSubmit");
    fs.rename = async (...args) => { entered(); await barrier; return original(...args); };
    syncBuiltinESMExports();
    const update = engineeringContext("claude", { session_id: "alpha", prompt: "/engineering-mode full" }, "UserPromptSubmit");
    let timeoutId;
    const timeout = new Promise((_, reject) => { timeoutId = setTimeout(() => reject(new Error("mode update did not reach rename")), 10000); });
    await Promise.race([reached, update.then(() => { throw new Error("mode update completed before rename barrier"); }), timeout]);
    clearTimeout(timeoutId);
    try {
      assert.match(await engineeringContext("claude", { session_id: "alpha" }, "SessionStart"), /mode: lite\\./);
    } finally {
      release();
    }
    await update;
    fs.rename = original;
    syncBuiltinESMExports();
    assert.match(await engineeringContext("claude", { session_id: "alpha" }, "SessionStart"), /mode: full\\./);
    assert.deepEqual(await readdir(dirname(modeFile)), [modeFile.split(/[\\\\/]/).at(-1)]);
    const sentinel = new Error("rename denied");
    fs.rename = async () => { throw sentinel; };
    syncBuiltinESMExports();
    await assert.rejects(engineeringContext("claude", { session_id: "alpha", prompt: "/engineering-mode ultra" }, "UserPromptSubmit"), sentinel);
    fs.rename = original;
    syncBuiltinESMExports();
    assert.match(await engineeringContext("claude", { session_id: "alpha" }, "SessionStart"), /mode: full\\./);
    assert.deepEqual(await readdir(dirname(modeFile)), [modeFile.split(/[\\\\/]/).at(-1)]);
  `);
  const result = spawnSync(process.execPath, [script], {
    encoding: "utf8", timeout: 10_000, killSignal: "SIGKILL", env: { ...process.env, XDG_STATE_HOME: state },
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
});

test("Cursor accepts startup context and applies a mode change to only its conversation", (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit cursor hook state "));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  function run(event: object) {
    const result = spawnSync(process.execPath, [hook, "cursor"], {
      encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: state }, input: JSON.stringify(event),
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  assert.match(run({ hook_event_name: "sessionStart", session_id: "alpha" }).additional_context, /mode: full\./);
  const firstPrompt = run({ hook_event_name: "beforeSubmitPrompt", conversation_id: "beta", prompt: "Continue" });
  assert.equal(firstPrompt.continue, true);
  assert.match(firstPrompt.additional_context, /mode: full\./);
  const changed = run({ hook_event_name: "beforeSubmitPrompt", conversation_id: "alpha", prompt: "/engineering-mode off" });
  assert.equal(changed.continue, true);
  assert.match(changed.additional_context, /mode: off\./);
  const nextPrompt = run({ hook_event_name: "beforeSubmitPrompt", conversation_id: "alpha", prompt: "Tidy the UI" });
  assert.match(nextPrompt.additional_context, /mode: off\./);
  assert.match(nextPrompt.additional_context, /Before drafting or revising text.*references\/prose\.md/);
  assert.match(run({ hook_event_name: "sessionStart", conversation_id: "beta" }).additional_context, /mode: full\./);
});

test("Codex stats exposes only current transcript counters", (t) => {
  const state = mkdtempSync(join(tmpdir(), "agentkit transcript "));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const transcript = join(state, "session.jsonl");
  writeFileSync(transcript, [
    "malformed line",
    JSON.stringify({ type: "event_msg", payload: { type: "task_complete" } }),
    JSON.stringify({ type: "event_msg", payload: { type: "token_count", info: {
      total_token_usage: { total_tokens: 1234, output_tokens: 42 },
    } } }),
    JSON.stringify({ type: "response_item", payload: { text: "private prompt" } }),
  ].join("\n"));
  const result = spawnSync(process.execPath, [hook, "codex"], {
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit", session_id: "alpha",
      prompt: "show Agentkit stats", transcript_path: transcript,
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Total tokens: 1,234/);
  assert.match(result.stdout, /Output tokens: 42/);
  assert.match(result.stdout, /Completed turns: 1/);
  assert.doesNotMatch(result.stdout, /private prompt/);

  const missing = spawnSync(process.execPath, [hook, "codex"], {
    encoding: "utf8", input: JSON.stringify({
      hook_event_name: "UserPromptSubmit", session_id: "alpha", prompt: "show Agentkit stats",
      transcript_path: join(state, "rotated.jsonl"),
    }),
  });
  assert.equal(missing.status, 0, missing.stderr);
  assert.match(missing.stdout, /Codex transcript unavailable/);
});

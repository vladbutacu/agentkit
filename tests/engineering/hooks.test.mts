import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const hook = fileURLToPath(new URL("../../hooks/engineering/engineering-mode.mjs", import.meta.url));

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
});

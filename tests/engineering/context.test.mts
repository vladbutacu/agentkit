import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { engineeringContext } from "../../hooks/engineering/context.mts";
import { test } from "node:test";

test("a shared writing rule read failure is reported while mode context is preserved", async () => {
  const diagnostics: string[] = [];
  const originalError = console.error;
  console.error = (...values: unknown[]) => diagnostics.push(values.join(" "));
  let context: string;
  try {
    context = await engineeringContext("codex", { session_id: "missing-writing-rule" }, "SessionStart", async () => {
      throw new Error("shared rule unavailable");
    });
  } finally {
    console.error = originalError;
  }
  assert.match(context, /Agentkit engineering mode: full/);
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0] ?? "", /shared writing instruction.*shared rule unavailable/i);
});

test("a non-callable ancestry iterator falls back to the direct parent", async () => {
  const context = await engineeringContext("codex", {
    session_id: "invalid-async-iterator", parent_session_id: "missing-parent",
    parent_session_ids: { [Symbol.asyncIterator]: true },
  }, "SessionStart");
  assert.match(context, /Agentkit engineering mode: full/);
});

test("off mode renders without reading the engineering rules", async (t) => {
  const state = await mkdtemp(join(tmpdir(), "agentkit-mode-off-"));
  const previousState = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = state;
  t.after(async () => {
    if (previousState === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = previousState;
    await rm(state, { recursive: true, force: true });
  });
  await engineeringContext("codex", { session_id: "off-rule-read" , prompt: "/engineering-mode off" }, "UserPromptSubmit");
  let reads = 0;
  const context = await engineeringContext(
    "codex", { session_id: "off-rule-read" }, "SessionStart", undefined,
    async () => { reads++; throw new Error("rules are unavailable"); },
  );
  assert.equal(reads, 0);
  assert.match(context, /Stop applying the previously injected mode/);
});

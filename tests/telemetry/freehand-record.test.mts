import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";

const entry = fileURLToPath(new URL("../../hooks/telemetry/record.mts", import.meta.url));
const skill = fileURLToPath(new URL("../../skills/engineering/SKILL.md", import.meta.url));
const reference = fileURLToPath(new URL("../../skills/engineering/references/debugging.md", import.meta.url));

// Payload shapes from Freehand's hooks module (src/freehand/hooks.py): one `event` field, no turn or call ids.
const base = { session: "20261212-secret-session", cwd: "/work" };

function state(t: { after(fn: () => void): void }) {
  const path = mkdtempSync(join(tmpdir(), "agentkit-freehand-telemetry-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("Freehand hook payloads become a session, turns, shell calls and skill reads without commands or output", (t) => {
  const stateDirectory = state(t);
  let at = Date.now();
  const send = (payload: Record<string, unknown>) => recordHook("freehand", { ...base, ...payload }, { at: at += 10, stateDirectory });
  send({ event: "on_session_start" });
  send({ event: "post_bash", command: `cat ${skill}`, exit_code: 0, duration_s: 0.5 });
  send({ event: "post_bash", command: `sed -n 1,20p ${reference} # secret`, exit_code: 0, duration_s: 0.1 });
  send({ event: "post_bash", command: "false # secret", exit_code: 1, duration_s: 0.2 });
  send({ event: "post_turn", status: "replied", elapsed_s: 12.5 });
  // The second turn reads the same skill again: it counts again, once per turn.
  send({ event: "post_bash", command: `cat ${skill}`, exit_code: 0, duration_s: 0.5 });
  send({ event: "post_turn", status: "error", elapsed_s: 2 });
  send({ event: "pre_bash", command: "ignored" });

  const events = readEvents({}, stateDirectory);
  assert.ok(events.every((event) => event.host === "freehand"));
  assert.equal(new Set(events.map((event) => event.session)).size, 1);
  const seen = events.map(({ kind, phase, name, outcome, origin }) => [kind, phase ?? "", name ?? "", outcome ?? "", origin ?? ""].join(":"));
  for (const expected of [
    "session:start:::", "turn:end:::", "turn:end::failure:", "tool:end:shell:success:", "tool:end:shell:failure:",
    "skill-access::engineering::", "skill:start:engineering::agent", "reference-read::engineering/debugging:",
  ]) assert.ok(seen.some((line) => line.startsWith(expected)), `${expected} in ${seen.join(", ")}`);
  assert.equal(events.filter((event) => event.kind === "turn").length, 2);
  assert.deepEqual(events.filter((event) => event.kind === "turn").map((event) => event.durationMs), [12_500, 2_000]);
  assert.equal(events.filter((event) => event.kind === "skill" && event.name === "engineering").length, 2);
  const stored = JSON.stringify(events);
  for (const secret of ["secret", "20261212", "ignored"]) assert.equal(stored.includes(secret), false, secret);
});

test("a repeated Freehand delivery of the same turn adds nothing", (t) => {
  const stateDirectory = state(t);
  const at = Date.now();
  for (let repeat = 0; repeat < 2; repeat++) {
    recordHook("freehand", { ...base, event: "post_bash", command: `cat ${skill}`, exit_code: 0 }, { at, stateDirectory });
  }
  assert.equal(readEvents({}, stateDirectory).filter((event) => event.kind === "skill").length, 1);
});

test("the recorder entry point accepts the freehand host and never fails the hook", (t) => {
  const stateRoot = state(t);
  const env = { ...process.env, XDG_STATE_HOME: stateRoot };
  const good = spawnSync(process.execPath, [entry, "freehand", "--agentkit-managed"], { env, encoding: "utf8", input: JSON.stringify({ ...base, event: "on_session_start" }) + "\n" });
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout, "");
  assert.equal(readEvents({}, join(stateRoot, "agentkit", "telemetry")).filter((event) => event.host === "freehand" && event.kind === "session").length, 1);
  const bad = spawnSync(process.execPath, [entry, "freehand"], { env, encoding: "utf8", input: "not json" });
  assert.equal(bad.status, 0);
  assert.equal(bad.stdout + bad.stderr, "");
});

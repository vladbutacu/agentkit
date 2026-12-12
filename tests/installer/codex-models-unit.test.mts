import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { listCodexModels } from "../../src/installer/codex-models.mts";
import { fakePath, put, withEnv, world } from "./host-unit-fixture.mts";

const require = createRequire(import.meta.url);
const fs = require("node:fs") as typeof import("node:fs");
const childProcess = require("node:child_process") as typeof import("node:child_process");
const windows = process.platform === "win32";

// A stand-in for `codex app-server`: it answers initialize and model/list as the real one does, with the
// behaviour chosen by AGENTKIT_FAKE_CODEX.
const server = `
import { spawn } from "node:child_process";
import { closeSync } from "node:fs";
import { createInterface } from "node:readline";
const mode = process.env.AGENTKIT_FAKE_CODEX;
const send = (value) => process.stdout.write(JSON.stringify(value) + "\\n");
const efforts = (...names) => names.map((reasoningEffort) => ({ reasoningEffort }));
const good = { id: "gpt-a", model: "gpt-a", hidden: false, displayName: "GPT A", supportedReasoningEfforts: efforts("low", "high", "low", "bogus") };
const data = [
  good,
  { ...good, id: "gpt-b", model: "gpt-b", displayName: "" },
  { ...good, id: "gpt-c", model: "gpt-c", displayName: "x".repeat(201) },
  { ...good, id: "gpt-d", model: "gpt-d", displayName: 5 },
  { ...good, id: "hidden", model: "hidden", hidden: true },
  { ...good, id: "one", model: "two" },
  { ...good, id: "-bad", model: "-bad" },
  { ...good, id: 7, model: 7 },
  { ...good, id: "none", model: "none", supportedReasoningEfforts: efforts("bogus") },
  { ...good, id: "nolist", model: "nolist", supportedReasoningEfforts: "x" },
  { ...good, id: "weird", model: "weird", supportedReasoningEfforts: [3, { reasoningEffort: "medium" }] },
  "not a record",
];
if (process.argv[2] !== "app-server") process.exit(9);
if (mode === "exit") process.exit(0);
if (mode === "stubborn" || mode === "late") process.on("SIGTERM", () => {});
if (mode === "stubborn") setInterval(() => {}, 1000);
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (mode === "stubborn") return;
  if (message.id === 1) {
    if (mode === "epipe") { closeSync(0); setTimeout(() => process.exit(0), 1500); }
    if (mode === "flood") { process.stdout.write("x".repeat(2 * 1024 * 1024 + 10)); return; }
    if (mode === "noise") { process.stdout.write("not json\\n3\\n"); send({ id: 9 }); send({ id: 1 }); }
    send({ id: 1, result: {} });
    if (mode === "noise") send({ id: 1, result: {} });
  } else if (message.id === 2) {
    if (mode === "shape") return send({ id: 2, result: { data: "nope" } });
    if (mode === "grandchild") spawn(process.execPath, ["-e", "setTimeout(() => {}, 900)"], { stdio: ["ignore", "inherit", "ignore"] });
    send({ id: 2, result: { data } });
    if (mode === "late") setTimeout(() => send({ id: 3 }), 40);
  }
});
`;

function codex(t: Parameters<typeof world>[0], mode: string | undefined) {
  const w = world(t);
  const script = join(w.root, "fake-codex.mjs");
  put(script, server);
  fakePath(t, w.root, { codex: `exec '${process.execPath}' '${script}' "$@"` });
  withEnv(t, "AGENTKIT_FAKE_CODEX", mode);
  return w;
}

const expected = [
  { id: "gpt-a", label: "GPT A", efforts: ["low", "high"] },
  { id: "gpt-b", label: "gpt-b", efforts: ["low", "high"] },
  { id: "gpt-c", label: "gpt-c", efforts: ["low", "high"] },
  { id: "gpt-d", label: "gpt-d", efforts: ["low", "high"] },
  { id: "weird", label: "GPT A", efforts: ["medium"] },
];

test("Codex models come from app-server, keeping only visible models with a usable effort list", { skip: windows }, async (t) => {
  codex(t, undefined);
  assert.deepEqual(await listCodexModels(), expected);
});

test("Codex model listing ignores noise before the real answers", { skip: windows }, async (t) => {
  codex(t, "noise");
  assert.deepEqual(await listCodexModels(), expected);
});

test("a model list in the wrong shape is empty", { skip: windows }, async (t) => {
  codex(t, "shape");
  assert.deepEqual(await listCodexModels(), []);
});

test("output after the answer is ignored and a lingering child is forced to stop", { skip: windows }, async (t) => {
  codex(t, "late");
  assert.deepEqual(await listCodexModels(), expected);
});

test("a child that outlives its answer by holding the pipe open is not killed twice", { skip: windows }, async (t) => {
  codex(t, "grandchild");
  assert.deepEqual(await listCodexModels(), expected);
});

test("a server that exits at once gives an empty list", { skip: windows }, async (t) => {
  codex(t, "exit");
  assert.deepEqual(await listCodexModels(), []);
});

test("a server that stops reading its input gives an empty list", { skip: windows }, async (t) => {
  codex(t, "epipe");
  assert.deepEqual(await listCodexModels(), []);
});

test("a flood of output is cut off", { skip: windows }, async (t) => {
  codex(t, "flood");
  assert.deepEqual(await listCodexModels(), []);
});

test("a server that never answers is stopped after the timeout, by force if it ignores the signal", { skip: windows }, async (t) => {
  codex(t, "stubborn");
  assert.deepEqual(await listCodexModels(), []);
});

test("a missing codex CLI gives an empty list", async (t) => {
  const w = world(t);
  fakePath(t, w.root, {});
  assert.deepEqual(await listCodexModels(), []);
});

test("a second failure after the answer does not change the result", async (t) => {
  const original = childProcess.spawn;
  t.after(() => { childProcess.spawn = original; });
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), exitCode: 0, kill: () => true });
  childProcess.spawn = (() => child) as unknown as typeof childProcess.spawn;
  const pending = listCodexModels();
  const reply = (value: unknown) => child.stdout.write(`${JSON.stringify(value)}\n`);
  reply({ id: 1, result: {} });
  await new Promise((resolve) => setImmediate(resolve));
  reply({ id: 2, result: { data: [{ id: "m", model: "m", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low" }] }] } });
  await new Promise((resolve) => setImmediate(resolve));
  child.emit("error", new Error("late"));
  child.stdin.emit("error", new Error("late"));
  child.emit("close");
  assert.deepEqual(await pending, [{ id: "m", label: "m", efforts: ["low"] }]);
});

test("a spawn that throws gives an empty list and cleans up", async (t) => {
  const original = childProcess.spawn;
  t.after(() => { childProcess.spawn = original; });
  childProcess.spawn = (() => { throw new Error("spawn refused"); }) as typeof childProcess.spawn;
  assert.deepEqual(await listCodexModels(), []);
});

test("a temporary folder that cannot be removed is reported and the list still comes back", { skip: windows }, async (t) => {
  codex(t, undefined);
  const original = fs.rmSync;
  const errors: string[] = [];
  const log = console.error;
  console.error = (...args: unknown[]) => { errors.push(args.join(" ")); };
  const restore = () => { fs.rmSync = original; console.error = log; syncBuiltinESMExports(); };
  t.after(restore);
  fs.rmSync = () => { throw new Error("busy"); };
  syncBuiltinESMExports();
  assert.deepEqual(await listCodexModels(), expected);
  restore();
  assert.deepEqual(errors, ["Agentkit could not remove its temporary Codex model directory."]);
});

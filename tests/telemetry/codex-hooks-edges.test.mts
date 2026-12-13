import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { readCodexHookTrust, summarizeCodexHooks } from "../../hooks/telemetry/codex-hooks.mts";

const skip = process.platform === "win32" && "The stand-in app server is a shell-less Node script";
const answer = (key: string, status: string) => ({ id: 2, result: { data: [{ hooks: [{ key, pluginId: "agentkit@agentkit", trustStatus: status }] }] } });

/** A stand-in `codex` whose app server runs the given Node source. */
async function fakeCodex(t: TestContext, source: string) {
  const directory = await mkdtemp(join(tmpdir(), "agentkit codex edges "));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "codex");
  await writeFile(path, `#!/usr/bin/env node\n${source}\n`);
  await chmod(path, 0o755);
  return path;
}

test("trust summaries ignore entries that are not Agentkit hooks", () => {
  assert.deepEqual(summarizeCodexHooks({ result: { data: [5, { hooks: "no" }, { hooks: [null, { pluginId: "agentkit@agentkit" },
    { pluginId: "agentkit@agentkit", key: "k" }, { pluginId: "agentkit@agentkit", key: 1, trustStatus: "x" }] }] } }), { status: "unknown" });
  assert.deepEqual(summarizeCodexHooks({ result: { data: "no" } }), { status: "unknown" });
  assert.deepEqual(summarizeCodexHooks({ result: 5 }), { status: "unknown" });
  assert.deepEqual(summarizeCodexHooks({ result: { data: [{ hooks: [{ pluginId: "agentkit@agentkit", key: "k", trustStatus: "untrusted" }] }] } }),
    { status: "needs-review", total: 1, pending: 1 });
});

test("a command that cannot even be spawned reads as unknown", async () => {
  assert.deepEqual(await readCodexHookTrust("bad\0command"), { status: "unknown" });
});

test("junk lines, repeated greetings and trailing output do not change the answer", { skip }, async (t) => {
  const codex = await fakeCodex(t, `
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("line", line => {
  const message = JSON.parse(line);
  if (message.method === "initialize") {
    console.log("not json");
    console.log("5");
    console.log(JSON.stringify({ id: message.id, result: {} }));
    console.log(JSON.stringify({ id: message.id, result: {} }));
  }
  if (message.method === "hooks/list") {
    console.log(JSON.stringify(${JSON.stringify(answer("k1", "untrusted"))}));
    setImmediate(() => console.log(JSON.stringify(${JSON.stringify(answer("k2", "trusted"))})));
  }
});`);
  assert.deepEqual(await readCodexHookTrust(codex), { status: "needs-review", total: 1, pending: 1 });
});

test("an answer before the greeting is accepted", { skip }, async (t) => {
  const codex = await fakeCodex(t, `
process.stdin.once("data", () => console.log(JSON.stringify(${JSON.stringify(answer("k", "trusted"))})));
process.stdin.resume();`);
  assert.deepEqual(await readCodexHookTrust(codex), { status: "trusted", total: 1 });
});

test("an app server that floods the output is cut off", { skip }, async (t) => {
  const codex = await fakeCodex(t, `
process.stdin.once("data", () => {
  const chunk = "x".repeat(1024 * 1024);
  for (let index = 0; index < 6; index++) process.stdout.write(chunk);
  setInterval(() => {}, 1000);
});
process.stdin.resume();`);
  assert.deepEqual(await readCodexHookTrust(codex), { status: "unknown" });
});

test("an app server that exits without answering reads as unknown", { skip }, async (t) => {
  const codex = await fakeCodex(t, "process.exit(0);");
  assert.deepEqual(await readCodexHookTrust(codex), { status: "unknown" });
});

test("an app server that never answers is stopped after the timeout, even if it ignores the polite request", { skip, timeout: 30_000 }, async (t) => {
  const codex = await fakeCodex(t, `
process.on("SIGTERM", () => {});
process.stdin.resume();
setInterval(() => {}, 1000);`);
  assert.deepEqual(await readCodexHookTrust(codex), { status: "unknown" });
});

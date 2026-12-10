import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readCodexHookTrust, summarizeCodexHooks } from "../../hooks/telemetry/codex-hooks.mts";

const hook = (key: string, trustStatus: string, pluginId = "agentkit@agentkit") => ({ key, trustStatus, pluginId });

test("Codex hook trust counts only Agentkit hooks that Codex will skip", () => {
  const response = { id: 2, result: { data: [
    { cwd: "/a", hooks: [hook("a:1", "modified"), hook("a:2", "untrusted"), hook("a:3", "trusted"), hook("x:1", "modified", "other@other")] },
    { cwd: "/b", hooks: [hook("a:1", "modified")] },
  ] } };
  assert.deepEqual(summarizeCodexHooks(response), { status: "needs-review", total: 3, pending: 2 });
  assert.deepEqual(summarizeCodexHooks({ result: { data: [{ hooks: [hook("a:1", "trusted"), hook("a:2", "managed")] }] } }),
    { status: "trusted", total: 2 });
});

test("Codex hook trust is unknown when Codex reports no Agentkit hooks or an error", () => {
  assert.deepEqual(summarizeCodexHooks({ result: { data: [{ hooks: [hook("x", "modified", "other@other")] }] } }), { status: "unknown" });
  assert.deepEqual(summarizeCodexHooks({ id: 2, error: { message: "unsupported" } }), { status: "unknown" });
  assert.deepEqual(summarizeCodexHooks(null), { status: "unknown" });
});

test("Codex hook trust is unknown when Codex cannot start", async () => {
  assert.deepEqual(await readCodexHookTrust(join(tmpdir(), "agentkit-missing-codex-binary")), { status: "unknown" });
});

test("Codex hook trust reads the app server's hooks/list answer", { skip: process.platform === "win32" }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "agentkit codex hooks "));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fake = join(directory, "codex");
  // A stand-in app server: answer initialize, then hooks/list with two Agentkit hooks.
  await writeFile(fake, `#!/usr/bin/env node
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("line", line => {
  const message = JSON.parse(line);
  if (message.method === "initialize") console.log(JSON.stringify({ id: message.id, result: {} }));
  if (message.method === "hooks/list") console.log(JSON.stringify({ id: message.id, result: { data: [{ hooks: [
    { key: "k1", pluginId: "agentkit@agentkit", trustStatus: "modified" },
    { key: "k2", pluginId: "agentkit@agentkit", trustStatus: "trusted" } ] }] } }));
});
`);
  await chmod(fake, 0o755);
  assert.deepEqual(await readCodexHookTrust(fake), { status: "needs-review", total: 2, pending: 1 });
});

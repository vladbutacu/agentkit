import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { assertSuccess, installerFixture, put, putJson, skill, snapshot } from "./installer-fixture.mts";

test("scoped Vault choices survive refresh without changing another tool", { timeout: 15_000 }, async (t) => {
  const kit = installerFixture(t);
  const vault = join(kit.repo, "features", "obsidian", "vault");
  skill(vault, "vault");
  putJson(join(kit.repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  put(join(kit.claude, "CLAUDE.md"), "My Claude settings\n");
  assertSuccess(kit.invoke("--tools", "codex,claude", "--plugins", "none", "--delivery", "links", "--instructions", "append"));
  const before = snapshot(kit.codex);
  symlinkSync(kit.repo, join(kit.home, ".agentkit"), "junction");
  const server = spawn(process.execPath, ["--input-type=module", "-e", `
    import { startDashboard } from ${JSON.stringify(new URL("../../hooks/telemetry/dashboard.mts", import.meta.url).href)};
    console.log((await startDashboard()).url);
  `], { env: kit.env, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { server.kill(); });
  const lines = createInterface({ input: server.stdout });
  const url = new URL(String((await once(lines, "line"))[0]));
  const authorization = `Bearer ${url.hash.slice(1)}`;
  let currentClaudeVault = false;
  const post = (path: string, value: unknown) => fetch(new URL(path, url), {
    method: "POST", headers: { authorization, origin: url.origin, "content-type": "application/json" }, body: JSON.stringify(value),
  });
  async function setClaudeVault(enabled: boolean) {
    const planned = await post("/api/plan", { tool: "claude", enabled });
    assert.equal(planned.status, 200, await planned.clone().text());
    const { id, revision } = await planned.json() as { id: string; revision: string };
    assert.equal(existsSync(join(kit.claude, "skills", "vault")), currentClaudeVault);
    const accepted = await post("/api/apply", { id, revision });
    assert.equal(accepted.status, 202, await accepted.clone().text());
    let result: { status?: string } = {};
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const response = await fetch(new URL(`/api/jobs/${id}`, url), { headers: { authorization } });
      assert.equal(response.status, 200);
      result = await response.json() as typeof result;
      if (result.status === "succeeded" || result.status === "failed") break;
      await delay(50);
    }
    assert.equal(result.status, "succeeded", JSON.stringify(result));
    assert.equal(existsSync(join(kit.claude, "skills", "vault")), enabled);
    currentClaudeVault = enabled;
    const instructions = readFileSync(join(kit.claude, "CLAUDE.md"), "utf8");
    assert.match(instructions, /My Claude settings/);
    assert.equal(/vault-recall|use the vault skill/i.test(instructions), enabled);
    assert.deepEqual(snapshot(kit.codex), before);
    assert.equal((await post("/api/apply", { id, revision })).status, 409);
  }
  await setClaudeVault(false);
  await setClaudeVault(true);
  await setClaudeVault(false);
  await setClaudeVault(true);
  assertSuccess(kit.invoke("--tools", "codex,claude", "--refresh-native"));
  assert.equal(existsSync(join(kit.claude, "skills", "vault")), true);
  assert.equal(existsSync(join(kit.codex, "skills", "vault")), false);
});

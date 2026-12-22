import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { tools } from "../../hooks/runtime/tool-paths.mts";
import { controlReleaseRoute } from "../../hooks/telemetry/control-release-routes.mts";

export function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tool-check-")));
  const state = join(root, "state");
  const bin = join(root, "bin");
  mkdirSync(bin);
  const before = { ...process.env };
  Object.assign(process.env, { HOME: root, USERPROFILE: root, PATH: bin, XDG_DATA_HOME: join(root, ".local/share") });
  for (const key of Object.keys(process.env)) {
    if (/^NVM_DIR$|^UV_|^CLAUDE_CONFIG_DIR$|^CLAUDE_CODE_MAX_VERSION$|^DISABLE_AUTOUPDATER$/.test(key)) delete process.env[key];
  }
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
    rmSync(root, { force: true, recursive: true });
  });
  const put = (file: string, value: unknown) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  };
  const script = (file: string, body = "") => {
    put(file, "#!/bin/sh\n" + body);
    chmodSync(file, 0o755);
  };
  const enroll = (...ids: string[]) => put(join(state, "delivery.json"), { resolved: Object.fromEntries(ids.map(id => [id, "links"])) });
  put(join(root, ".codex-plugin/plugin.json"), { name: "agentkit", version: "1.0.0" });
  put(join(root, "hooks/runtime/install.mjs"), {});
  put(join(state, "installation.json"), { repo: root });
  put(join(state, "control-release-policy.json"), { policy: "manual" });
  enroll(...tools);
  const origin = "http://127.0.0.1:1234";
  const call = async (body?: unknown, source = origin) => {
    const reply = await controlReleaseRoute({ method: body ? "POST" : "GET", headers: { origin: source } } as IncomingMessage,
      "/api/tool-updates", origin, async () => body, state);
    assert.ok(reply);
    return { status: reply.status, ...reply.body as { manualOnly: boolean; rows: Array<{ tool: string; manager: string; manualUpdate?: boolean; checkedAt?: number; path: string; id?: string; installed?: string; latest?: string; message?: string; npx?: string }>; error?: string } };
  };
  return { root, state, bin, put, script, enroll, call };
}

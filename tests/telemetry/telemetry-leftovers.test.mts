import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { readCodexHookTrust } from "../../hooks/telemetry/codex-hooks.mts";
import { createDashboardBrowserHandoff, run, startDashboardService } from "../../hooks/telemetry/dashboard.mts";
import { controlReleaseRoute } from "../../hooks/telemetry/control-release-routes.mts";
import { managedInstallationRoot, readInstallationInventory } from "../../hooks/telemetry/inventory.mts";
import { recordHook } from "../../hooks/telemetry/record.mts";
import { readEvents } from "../../hooks/telemetry/store.mts";
import { startServiceTransport } from "../../hooks/telemetry/service-transport.mts";
import { fakeHome, managedInstall, writeJson } from "./managed-install.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const posix = process.platform !== "win32";
const hash = "a".repeat(64);

function folder(t: TestContext, name = "agentkit leftovers ") {
  const path = mkdtempSync(join(tmpdir(), name));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("an app server's late output and a closed input pipe are ignored once the answer is in", { skip: !posix && "Node-script stand-ins need a shebang" }, async (t) => {
  const directory = folder(t);
  const late = join(directory, "late");
  writeFileSync(late, `#!/usr/bin/env node
process.on("SIGTERM", () => {});
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") console.log(JSON.stringify({ id: message.id, result: {} }));
  if (message.method === "hooks/list") {
    console.log(JSON.stringify({ id: 2, result: { data: [{ hooks: [{ key: "k", pluginId: "agentkit@agentkit", trustStatus: "trusted" }] }] } }));
    setTimeout(() => console.log("late output"), 60);
    setTimeout(() => process.exit(0), 400);
  }
});
`, { mode: 0o755 });
  chmodSync(late, 0o755);
  assert.deepEqual(await readCodexHookTrust(late), { status: "trusted", total: 1 });
  const closed = join(directory, "closed");
  writeFileSync(closed, `#!/usr/bin/env node
const lines = require("node:readline").createInterface({ input: process.stdin });
lines.once("line", (line) => {
  require("node:fs").closeSync(0);
  console.log(JSON.stringify({ id: JSON.parse(line).id, result: {} }));
  setTimeout(() => process.exit(0), 300);
});
`, { mode: 0o755 });
  chmodSync(closed, 0o755);
  assert.deepEqual(await readCodexHookTrust(closed), { status: "unknown" });
});

test("release routes read the default state folder, and shared features widen the update scope", async (t) => {
  const home = fakeHome(t);
  const request = (method: string, path: string, body?: unknown, state?: string) => controlReleaseRoute(
    { method, headers: { origin: "http://127.0.0.1:1" } } as IncomingMessage, path, "http://127.0.0.1:1", async () => body, state);
  assert.equal((await request("GET", "/api/releases"))?.status, 200);
  assert.equal(managedInstallationRoot(), undefined);
  assert.ok(home);
  const { state } = managedInstall(t);
  writeJson(join(state, "delivery.json"), { complete: true, resolved: { codex: "links" } });
  writeJson(join(state, "plugins.json"), { selected: ["desloppify"], offered: ["desloppify"] });
  t.mock.method(globalThis, "fetch", async () => Response.json([]));
  assert.equal((await request("GET", "/api/releases", undefined, state))?.status, 200);
});

test("the inventory skips tools with no folder and Codex configs whose plugins table is not a table", (t) => {
  const home = fakeHome(t);
  const repo = join(home, "release");
  const state = join(home, "state");
  writeJson(join(repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  writeJson(join(state, "delivery.json"), { resolved: { codex: "plugin" }, complete: true });
  const codex = join(home, "codex");
  mkdirSync(codex, { recursive: true });
  writeFileSync(join(codex, "config.toml"), "plugins = 5\n");
  const inventory = readInstallationInventory({ repo, state, toolPaths: { codex, claude: undefined } });
  assert.equal(inventory.tools.find((tool) => tool.id === "codex")?.status, "missing");
});

test("shell reads are understood on Windows quoting, vault references count, and a missing manifest loses only the version", (t) => {
  fakeHome(t);
  const state = folder(t);
  const reference = join(root, "features", "obsidian", "vault", "references", "vault-capture.md");
  const engineering = join(root, "skills", "engineering", "references", "debugging.md");
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: "win32" });
  try {
    recordHook("codex", { hook_event_name: "PostToolUse", session_id: "s", tool_name: "Bash", tool_use_id: "w1", turn_id: "t",
      tool_input: { command: `type x; cat "${engineering}" ~\\x $HOME\\y ${reference}` } }, { stateDirectory: state });
  } finally { Object.defineProperty(process, "platform", platform); }
  const names = readEvents({}, state).filter((event) => event.kind === "reference-read").map((event) => event.name).sort();
  assert.ok(names.includes("engineering/debugging"));
  assert.ok(names.includes("vault/vault-capture"));

  const readFileSync = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (...args: Parameters<typeof readFileSync>) => {
    if (String(args[0]).endsWith("plugin.json")) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    return readFileSync(...args);
  });
  syncBuiltinESMExports();
  try {
    recordHook("cursor", { hook_event_name: "sessionStart", conversation_id: "c" }, { stateDirectory: state });
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
  assert.equal(readEvents({ host: "cursor" }, state).some((event) => event.kind === "plugin-version"), false);
  assert.equal(readEvents({ host: "cursor" }, state).some((event) => event.kind === "session"), true);
});

test("a handoff whose page cannot be written, and one that cannot clean up on its own, still report only the real failure", async (t) => {
  const directory = folder(t);
  const rmdir = fsPromises.rmdir;
  t.mock.method(fsPromises, "writeFile", async () => { throw new Error("disk full"); });
  t.mock.method(fsPromises, "rmdir", async (...args: Parameters<typeof rmdir>) => { throw Object.assign(new Error(String(args[0])), { code: "EBUSY" }); });
  syncBuiltinESMExports();
  try { await assert.rejects(createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`, directory), /disk full/); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }

  t.mock.timers.enable({ apis: ["setTimeout"] });
  const handoff = await createDashboardBrowserHandoff(`http://127.0.0.1:1/#${hash}`, directory);
  t.mock.method(fsPromises, "unlink", async () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
  syncBuiltinESMExports();
  try {
    t.mock.timers.tick(5 * 60_000);
    const unlinkCalls = (fsPromises.unlink as unknown as { mock: { calls: unknown[] } }).mock.calls;
    const deadline = Date.now() + 5_000;
    while (!unlinkCalls.length && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(unlinkCalls.length, 1);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); t.mock.timers.reset(); }
  await handoff.cleanup();
});

test("a service that fails to publish and fails to close its transport still reports the publish error", { skip: !posix && "endpoint files are Unix sockets" }, async (t) => {
  const directory = folder(t);
  const open = fsPromises.open;
  const rm = fsPromises.rm;
  t.mock.method(fsPromises, "open", async (...args: Parameters<typeof open>) => {
    if (String(args[0]).endsWith(".tmp")) throw new Error("cannot publish");
    return open(...args);
  });
  t.mock.method(fsPromises, "rm", async (...args: Parameters<typeof rm>) => {
    if (String(args[0]).endsWith(".sock")) throw Object.assign(new Error("cannot remove"), { code: "EACCES" });
    return rm(...args);
  });
  // The listener unlinks its own path on close; report the path as still present so the transport tries to remove it too.
  const stat = fsPromises.stat;
  const remembered = new Map<string, Awaited<ReturnType<typeof stat>>>();
  t.mock.method(fsPromises, "stat", async (...args: Parameters<typeof stat>) => {
    if (!String(args[0]).endsWith(".sock")) return stat(...args);
    const key = String(args[0]);
    if (!remembered.has(key)) remembered.set(key, await stat(...args));
    return remembered.get(key)!;
  });
  syncBuiltinESMExports();
  try { await assert.rejects(startDashboardService(join(directory, "service"), 0, directory), /cannot publish/); }
  finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

test("a command failure that is not an Error still reports a plain message", async (t) => {
  fakeHome(t);
  const messages: unknown[] = [];
  t.mock.method(console, "error", (message: unknown) => { messages.push(message); });
  t.mock.method(console, "log", () => { throw "not an error object"; });
  const code = process.exitCode;
  const argv = process.argv;
  t.after(() => { process.exitCode = code; process.argv = argv; });
  process.argv = [argv[0]!, argv[1]!, "--status"];
  await run();
  assert.deepEqual(messages, ["Could not open the Agentkit dashboard."]);
  process.exitCode = code;
});

test("recovery notices an endpoint that disappears between the two checks", { skip: !posix && "endpoint files are Unix sockets" }, async (t) => {
  const directory = folder(t);
  if (posix) chmodSync(directory, 0o700);
  const endpoint = join(directory, "dashboard-service.sock");
  const { createServer } = await import("node:net");
  const leftover = createServer();
  await new Promise<void>((resolve) => leftover.listen(endpoint, resolve));
  fs.renameSync(endpoint, `${endpoint}.moved`);
  await new Promise<void>((resolve) => leftover.close(() => resolve()));
  fs.renameSync(`${endpoint}.moved`, endpoint);
  const stat = fsPromises.stat;
  let seen = 0;
  t.mock.method(fsPromises, "stat", async (...args: Parameters<typeof stat>) => {
    if (args[0] === endpoint && ++seen === 2) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    return stat(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(startServiceTransport({ stateDirectory: directory, openDashboard: async () => "x" }), /changed during recovery/);
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); }
});

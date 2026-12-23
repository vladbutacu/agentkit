import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { mkdirSync, rmSync, symlinkSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { inspectTool, upgrade } from "../../src/installer/updates/tool-installations.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import { tools } from "../../hooks/runtime/tool-paths.mts";

import { fixture } from "./tool-update-fixture.mts";

test("Control upgrades only the selected Homebrew copy and consumes its selection once", { skip: process.platform === "win32" }, async t => {
  const { root, bin, script, put, enroll, call } = fixture(t);
  enroll("codex");
  const base = join(root, "Caskroom/codex");
  const receipt = join(base, ".metadata/INSTALL_RECEIPT.json");
  put(receipt, { source: { tap: "homebrew/cask", version: "1.0.0" } });
  for (const v of ["1.0.0", "1.1.0"]) script(join(base, v, "bin/codex"));
  symlinkSync(join(base, "1.0.0/bin/codex"), join(bin, "codex"));
  const app = join(root, "ChatGPT.app/Contents/MacOS");
  script(join(app, "codex"), "exit 1");
  process.env.PATH += ":" + app;
  script(join(bin, "brew"), `[ "$*" = "upgrade --cask codex" ] || exit 1
/bin/ln -sf "${base}/1.1.0/bin/codex" "${bin}/codex"
echo '{"source":{"tap":"homebrew/cask","version":"1.1.0"}}' > "${receipt}"`);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ version: "1.1.0" }));
  assert.equal((await call({}, "null")).status, 403);
  assert.equal((await call([])).status, 400);
  assert.equal((await call({ cmd: "brew" })).status, 400);
  await call();
  assert.equal(fetch.mock.callCount(), 0);
  const first = await call({});
  assert.equal(first.rows.length, 2);
  const selection = first.rows.find(row => row.id);
  assert.ok(selection?.id);
  assert.equal(selection.installed, "1.0.0");
  assert.equal(selection.latest, "1.1.0");
  const body = { id: selection.id };
  assert.equal((await call({ ...body, command: "anything" })).status, 400);
  const [result, duplicate] = await Promise.all([call(body), call(body)]);
  assert.equal(duplicate.status, 409);
  assert.equal(result.rows.find(row => row.manager === "Homebrew")?.installed, "1.1.0");
  assert.equal((await call(body)).status, 409);
});

test("all eleven integrations have a check or installer guidance, never inferred npm ownership", async t => {
  const { call } = fixture(t);
  const { rows } = await call({});
  assert.deepEqual([...new Set(rows.map(r => r.tool))], [...tools]);
  assert.ok(rows.every(r => !r.id && r.message));
  assert.equal(rows.find(r => r.tool === "kilo")?.npx, "npx @kilocode/cli@latest");
});

test("global npm checks reject stale targets, offline responses, changed enrollment and false success", { skip: process.platform === "win32" }, async t => {
  const { bin, root, script, put, call, enroll } = fixture(t);
  enroll("pi");
  const pkg = join(root, "lib/node_modules/@earendil-works/pi-coding-agent");
  script(join(pkg, "cli.js"));
  symlinkSync(join(pkg, "cli.js"), join(bin, "pi"));
  put(join(pkg, "package.json"), { name: "@earendil-works/pi-coding-agent", version: "1.0.0", bin: { pi: "cli.js" } });
  const marker = join(root, "ran");
  const npm = (latest: string) => script(join(bin, "npm"), `case "$1" in
root) echo "${root}/lib/node_modules";;
config) echo https://registry.npmjs.org/;;
view) echo "${latest}";;
install) echo "$*" > "${marker}";;
esac`);
  npm("1.2.0");
  const first = (await call({})).rows[0]!;
  assert.ok(first.id);
  npm("1.3.0");
  assert.equal((await call({ id: first.id })).status, 409);
  assert.ok(!existsSync(marker));
  const next = (await call({})).rows[0]!;
  assert.equal((await call({ id: next.id })).status, 409);
  assert.ok(existsSync(marker));
  assert.ok(!(await call()).rows[0]?.id);
  npm("offline");
  const stale = (await call({})).rows[0]!;
  assert.equal(stale.latest, "1.3.0");
  assert.ok(!stale.id && stale.message);
  npm("1.3.0");
  const fresh = (await call({})).rows[0]!;
  enroll();
  assert.equal((await call({ id: fresh.id })).status, 409);
  assert.deepEqual((await call()).rows, []);
});

test("Homebrew formula pins, changed executable, interrupted jobs and automatic refresh", { skip: process.platform === "win32" }, async t => {
  const { root, state, bin, script, put, enroll, call } = fixture(t);
  enroll("opencode");
  const base = join(root, "Cellar/opencode/1.0.0");
  put(join(base, "INSTALL_RECEIPT.json"), { source: { tap: "homebrew/core", spec: "stable" } });
  const exe = join(base, "bin/opencode");
  script(exe);
  symlinkSync(exe, join(bin, "opencode"));
  const linked = join(root, "var/homebrew/linked/opencode");
  mkdirSync(dirname(linked), { recursive: true });
  symlinkSync(base, linked);
  const marker = join(root, "ran");
  script(join(bin, "brew"), `echo ran > "${marker}"`);
  const pin = join(root, "var/homebrew/pinned/opencode");
  put(pin, "");
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ versions: { stable: "1.1.0" } }));
  await call({ refresh: true });
  assert.equal(fetch.mock.callCount(), 0);
  put(join(state, "control-release-policy.json"), { policy: "check" });
  assert.equal((await call({ refresh: true })).rows[0]?.message, "Pinned in Homebrew");
  await call({ refresh: true });
  assert.equal(fetch.mock.callCount(), 1);
  rmSync(pin);
  rmSync(linked);
  symlinkSync(root, linked);
  assert.ok(!(await call({})).rows[0]?.id);
  rmSync(linked);
  symlinkSync(base, linked);
  const result = await call({});
  const id = result.rows[0]?.id;
  assert.ok(id);
  script(exe, "echo replaced");
  assert.equal((await call({ id })).status, 409);
  assert.ok(!existsSync(marker));
  const file = join(state, "control-tool-updates.json");
  const checked = await call({});
  const interrupted = checked.rows[0]?.id;
  put(file, { attemptedAt: Date.now(), running: interrupted, rows: checked.rows });
  assert.ok(!(await call()).rows[0]?.id);
  assert.ok(!(await call({ refresh: true })).rows[0]?.id);
  assert.equal((await call({ id: interrupted })).status, 409);
  assert.ok((await call({})).rows[0]?.id);
  assert.ok(!existsSync(marker));
});

test("uv matches package sources and refuses an unrelated Kiro Crew package", { skip: process.platform === "win32" }, async t => {
  const { root, bin, script, put, enroll, call } = fixture(t);
  enroll("vibe", "crew", "freehand");
  const uv = join(root, "uv");
  script(join(bin, "uv"), `case "$2" in
dir) echo "${uv}";;
list) printf 'kirocrew v1.0.0\\nfreehand-ai v1.0.0\\nmistral-vibe v1.0.0\\n';;
esac`);
  for (const [name, cli] of [["mistral-vibe", "vibe"], ["kirocrew", "kirocrew"], ["freehand-ai", "freehand"]] as const) {
    const file = join(uv, name, "bin", cli);
    script(file);
    symlinkSync(file, join(bin, cli));
    put(join(uv, name, "uv-receipt.toml"), `[tool]\nrequirements = [{name="${name}"}]`);
  }
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return Response.json({ info: { version: "2.0.0" }, version: "2.0.0" });
  });
  const { rows } = await call({});
  assert.equal(rows.filter(row => row.id).length, 2);
  assert.ok(!rows.find(row => row.tool === "crew")?.id);
  assert.ok(!urls.some(url => url.includes("kirocrew")));
  put(join(uv, "kirocrew/uv-receipt.toml"), '[tool]\nrequirements = [{name="kirocrew"}]\n[[tool.options.index]]\nurl = "https://updates.crew.kiro.dev/feed/stable/simple/"');
  assert.ok((await call({})).rows.find(row => row.tool === "crew")?.id);
  assert.ok(urls.includes("https://updates.crew.kiro.dev/feed/stable/latest-cli.json"));
  put(join(uv, "mistral-vibe/uv-receipt.toml"), '[tool]\nrequirements = [{name="mistral-vibe"}]\n[[tool.options.index]]\nurl = "https://example.org/simple/"');
  const verified = await call({});
  assert.ok(!verified.rows.find(row => row.tool === "vibe")?.id);
  const crew = verified.rows.find(row => row.tool === "crew");
  assert.ok(crew?.id);
  script(join(bin, "uv"), `case "$2" in
dir) echo "${uv}";;
list) if [ -f "${root}/changed" ]; then echo "kirocrew v2.0.0"; else echo "kirocrew v1.0.0"; fi;;
upgrade) echo changed > "${root}/changed"
echo '[tool]
requirements = [{name="kirocrew"}]' > "${uv}/kirocrew/uv-receipt.toml";;
esac`);
  const ready = (await call({})).rows.find(row => row.tool === "crew");
  assert.ok(ready?.id);
  assert.equal((await call({ id: ready.id })).status, 409);
  assert.ok(existsSync(join(root, "changed")));
});

test("native installers respect Claude's channel and distinguish Kiro CLI from the IDE", { skip: process.platform === "win32" }, async t => {
  const { root, script, put, enroll, call } = fixture(t);
  enroll("claude", "opencode", "kiro-cli", "kiro-ide");
  const cli = join(root, ".local/bin");
  const claude = join(root, ".local/share/claude/versions/1.0.0");
  script(claude);
  script(join(cli, "kiro-cli"), 'if [ "$1" = "--version" ]; then echo "kiro-cli 1.0.0"; else echo "Update available: 2.0.0"; fi');
  symlinkSync(claude, join(cli, "claude"));
  put(join(root, ".claude/settings.json"), { autoUpdatesChannel: "stable" });
  script(join(root, ".opencode/bin/opencode"), "echo 1.0.0");
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/stable") ? new Response("1.2.0") : Response.json({ tag_name: "v2.0.0" }));
  const { rows } = await call({});
  assert.equal(rows.find(row => row.tool === "claude")?.latest, "1.2.0");
  assert.ok(rows.find(row => row.tool === "opencode")?.id);
  assert.ok(rows.find(row => row.tool === "kiro-cli")?.id);
  assert.ok(!rows.find(row => row.tool === "kiro-ide")?.id);
  for (const tool of ["claude", "opencode", "kiro-cli"] as const) {
    const [local] = await inspectTool(tool, true);
    assert.equal(local?.installed, "1.0.0");
    assert.equal(local?.latest, undefined);
  }
  put(join(root, ".claude/settings.json"), { autoUpdatesChannel: "unknown" });
  assert.ok(!(await call({})).rows.find(row => row.tool === "claude")?.id);
  rmSync(join(root, ".claude/settings.json"));
  script(join(cli, "kiro-cli"), 'if [ "$1" = "--version" ]; then echo "kiro-cli 1.0.0"; else echo "Up to date"; fi');
  assert.equal((await call({})).rows.find(row => row.tool === "kiro-cli")?.message, "Up to date");
  script(join(cli, "kiro-cli"), 'if [ "$1" = "--version" ]; then echo "kiro-cli 1.0.0"; else echo "Update available: 2.0.0"; fi');
  denyWrites(t);
  assert.ok((await call({})).rows.every(row => !row.id));
});

test("Cursor and Kiro IDE use their own Homebrew casks and respect the app's actual version", { skip: process.platform === "win32" }, async t => {
  const { root, bin, script, put, enroll, call } = fixture(t);
  enroll("cursor", "kiro-ide");
  script(join(bin, "brew"));
  for (const [app, token, cli, v] of [["Grok Build", "grok-build-app", "cursor", "1.0.0,abc"], ["Kiro", "kiro", "kiro", "1.0.0"]] as const) {
    const bundle = join(root, "Applications", app + ".app");
    const file = join(bundle, "Contents/Resources/app/bin/code");
    script(file);
    put(join(bundle, "Contents/Resources/app/package.json"), { version: "1.0.0" });
    put(join(bundle, "Contents/Resources/app/product.json"), { commit: "abc" });
    symlinkSync(file, join(bin, cli));
    const base = join(root, "Caskroom", token);
    put(join(base, ".metadata/INSTALL_RECEIPT.json"), { source: { tap: "homebrew/cask", version: v } });
    mkdirSync(join(base, v));
    symlinkSync(bundle, join(base, v, app + ".app"));
  }
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json({ version: url.includes("grok-build-app") ? "1.1.0,abc" : "1.2.0" }));
  const { rows } = await call({});
  assert.equal(rows.filter(row => row.id).length, 2);
  put(join(root, "Applications/Kiro.app/Contents/Resources/app/package.json"), { version: "1.3.0" });
  assert.equal((await call({ id: rows.find(row => row.tool === "kiro-ide")?.id })).status, 409);
  rmSync(join(root, "Caskroom/grok-build-app/1.0.0,abc/Grok Build.app"));
  assert.ok(!(await call({})).rows.some(row => row.id));
});

test("concurrent checks share remote lookups and leave maintenance free", { skip: process.platform === "win32" }, async t => {
  const { root, state, script, enroll, call } = fixture(t);
  enroll("opencode");
  script(join(root, ".opencode/bin/opencode"), "echo 1.0.0");
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<Response>();
  t.mock.method(globalThis, "fetch", async () => {
    if (!waiting) {
      waiting = true;
      started.resolve();
      return finish.promise;
    }
    return Response.json({ tag_name: "v3.0.0" });
  });
  let waiting = false;
  const slow = call({});
  await started.promise;
  const lock = acquireWriterLock(state);
  lock?.release();
  const concurrent = call({});
  finish.resolve(Response.json({ tag_name: "v2.0.0" }));
  const [first, second] = await Promise.all([slow, concurrent]);
  assert.ok(lock);
  assert.equal(first.rows[0]?.latest, "2.0.0");
  assert.deepEqual(first, second);
  assert.equal((await call()).rows[0]?.latest, "2.0.0");
});

test("an installer cannot launch after the owner lost its lease", async t => {
  const { root, state } = fixture(t);
  const lock = acquireWriterLock(state)!;
  lock.release();
  const marker = join(root, "ran");
  await assert.rejects(upgrade([process.execPath, "-e", "require('node:fs').writeFileSync(process.argv[1], '')", marker], lock));
  assert.ok(!existsSync(marker));
});

test("the installer itself holds the lease before its first instruction", { skip: process.platform === "win32" }, async t => {
  const { root, state, script } = fixture(t);
  const lock = acquireWriterLock(state)!;
  const file = join(root, "manager");
  script(file, `for marker in "${lock.path}/$$-"*; do [ -f "$marker" ] && exit 0; done; exit 1`);
  try { await upgrade([file], lock); } finally { lock.release(); }
  assert.ok(!existsSync(lock.path));
});

test("replacing the lock just before registration prevents the old worker from starting", t => {
  const { root, state } = fixture(t);
  const lock = acquireWriterLock(state)!;
  // Interpose on registration to force recovery after the worker starts but before its marker exists.
  const replace = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const original = fs.writeFileSync;
    fs.writeFileSync = (...args) => {
      fs.renameSync(${JSON.stringify(lock.path)}, ${JSON.stringify(join(root, "previous"))});
      fs.mkdirSync(${JSON.stringify(lock.path)});
      return original(...args);
    };
    syncBuiltinESMExports();
  `;
  const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(replace),
    "--import", lock.preload, "-e", "process.exit(0)"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /writer lock owner is missing/);
  acquireWriterLock(state)!.release();
});

test("Control exiting leaves the running installer protected", { skip: process.platform === "win32", timeout: 15_000 }, async t => {
  const { state } = fixture(t);
  const server = createServer();
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const manager = `require("node:net").connect(${address.port}, "127.0.0.1").resume()`;
  const updates = new URL("../../src/installer/updates/", import.meta.url);
  const parent = spawn(process.execPath, ["--input-type=module", "-e", `
    import { acquireWriterLock } from "${updates}writer-lock.mts";
    import { inspectTool, upgrade } from "${updates}tool-installations.mts";
    const lock = acquireWriterLock(${JSON.stringify(state)});
    await upgrade([process.execPath, "-e", ${JSON.stringify(manager)}], lock);
  `], { stdio: "ignore" });
  t.after(() => { if (parent.exitCode === null && !parent.signalCode) parent.kill(); });
  const exit = once(parent, "exit");
  const [socket] = await Promise.race([once(server, "connection", { signal: t.signal }), exit.then(() => { throw new Error("Installer never started"); })]);
  try {
    parent.kill();
    await exit;
    assert.equal(acquireWriterLock(state), undefined);
  } finally { socket.end(); }
  await once(socket, "close");
});

function denyWrites(t: TestContext) {
  const access = fs.accessSync;
  const mock = t.mock.method(fs, "accessSync", (file: string, mode: number) => {
    if (mode === fs.constants.W_OK) throw new Error("read-only");
    access(file, mode);
  });
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
}

test("untrusted cask receipts, failed release requests and stale checks cannot launch an installer", { skip: process.platform === "win32" }, async t => {
  const { root, state, bin, script, enroll, call, put } = fixture(t);
  enroll("codex");
  const base = join(root, "Caskroom/codex");
  const file = join(base, ".metadata/INSTALL_RECEIPT.json");
  script(join(bin, "brew"), "exit 1");
  script(join(base, "1.0.0/bin/codex"));
  symlinkSync(join(base, "1.0.0/bin/codex"), join(bin, "codex"));
  let response = () => Response.json({ version: "2.0.0" });
  t.mock.method(globalThis, "fetch", async () => response());
  for (const source of [{}, { tap: "homebrew/cask" }, { tap: "homebrew/cask", version: "0.9.9" }]) {
    put(file, { source });
    assert.ok(!(await call({})).rows[0]?.id);
  }
  put(file, { source: { tap: "homebrew/cask", version: "1.0.0" } });
  const result = await call({});
  assert.equal((await call({ id: result.rows[0]?.id })).status, 409);
  put(join(state, "control-tool-updates.json"), { rows: result.rows.map(row => ({ ...row, checkedAt: 1 })) });
  assert.ok(!(await call()).rows[0]?.id);
  for (response of [() => new Response(null, { status: 503 }), () => new Response("x".repeat(2_000_001))]) {
    assert.match((await call({})).rows[0]!.message!, /Check failed/);
  }
  response = () => Response.json({ version: "0.1.0" });
  assert.match((await call({})).rows[0]!.message!, /Newer/);
  response = () => Response.json({ version: "1.1.0" });
  const descriptor = Object.getOwnPropertyDescriptor(process, "execve")!;
  Object.defineProperty(process, "execve", { value: undefined });
  try { assert.ok(!(await call({})).rows[0]?.id); }
  finally { Object.defineProperty(process, "execve", descriptor); }
  denyWrites(t);
  assert.match((await call({})).rows[0]!.message!, /write access/);
});

test("global npm requires the right root, package name, bin and permissions for Kilo", { skip: process.platform === "win32" }, async t => {
  const { root, bin, script, enroll, call, put } = fixture(t);
  enroll("kilo");
  const dir = join(root, "node_modules/@kilocode/cli");
  script(join(dir, "kilo.js"));
  symlinkSync(join(dir, "kilo.js"), join(bin, "kilo"));
  script(join(bin, "npm"), "echo relative");
  assert.ok(!(await call({})).rows[0]?.id);
  script(join(bin, "npm"), `case "$1" in root) echo "${root}/node_modules";; config) if [ "$3" = registry ]; then echo https://registry.npmjs.org/; else echo undefined; fi;; view) echo 2.0.0;; esac`);
  assert.ok(!(await call({})).rows[0]?.id);
  const pkg = { name: "@kilocode/cli", version: "1.0.0", bin: "missing" };
  put(join(dir, "package.json"), pkg);
  assert.ok(!(await call({})).rows[0]?.id);
  put(join(dir, "package.json"), { ...pkg, bin: "kilo.js" });
  assert.ok((await call({})).rows[0]?.id);
  denyWrites(t);
  assert.ok(!(await call({})).rows[0]?.id);
});

test("Freehand validates the uv source before checking the Microsoft version", { skip: process.platform === "win32" }, async t => {
  const { root, bin, script, enroll, call, put } = fixture(t);
  enroll("freehand");
  const dir = join(root, "uv/freehand-ai");
  script(join(dir, "bin/freehand"));
  symlinkSync(join(dir, "bin/freehand"), join(bin, "freehand"));
  script(join(bin, "uv"), "echo relative");
  assert.ok(!(await call({})).rows[0]?.id);
  script(join(bin, "uv"), `if [ "$2" = dir ]; then echo "${root}/uv"; else echo "freehand-ai v1.0.0"; fi`);
  const file = join(dir, "uv-receipt.toml");
  for (const value of ["", 'name="other"', 'name="freehand-ai", git="https://example.org"']) {
    put(file, `[tool]\nrequirements = [${value && "{" + value + "}"}]`);
    assert.ok(!(await call({})).rows[0]?.id);
  }
  put(file, '[tool]\nrequirements = [{name="freehand-ai", git="https://github.com/microsoft/FreeHand"}]');
  process.env.UV_INDEX = "https://example.org";
  assert.ok(!(await call({})).rows[0]?.id);
  delete process.env.UV_INDEX;
  t.mock.method(globalThis, "fetch", async () => new Response('__version__ = "1.1.0"'));
  assert.ok((await call({})).rows[0]?.id);
  denyWrites(t);
  assert.ok(!(await call({})).rows[0]?.id);
});

test("a missing PATH cannot imply a global installation", async t => {
  const { call, enroll } = fixture(t);
  enroll("codex");
  delete process.env.PATH;
  assert.equal((await call({})).rows[0]?.manager, "Not found");
});

test("Kiro Crew desktop reads only its own stable app feed", { skip: process.platform !== "darwin" }, async t => {
  const { root, bin, call, put, enroll, script } = fixture(t);
  enroll("crew");
  const contents = join(root, "Applications/KiroCrew.app/Contents");
  put(join(contents, "Info.plist"), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>1.0.0</string></dict></plist>');
  const resources = join(contents, "Resources");
  put(join(resources, "app/package.json"), { version: "1.0.0" });
  put(join(resources, "app-update.yml"), "url: https://updates.crew.kiro.dev/feed/stable/");
  const exists = fs.existsSync;
  const mock = t.mock.method(fs, "existsSync", (file: string) => file !== "/Applications/KiroCrew.app" && exists(file));
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
  process.env.PATH += ":/usr/bin";
  let latest = "1.0.0";
  t.mock.method(globalThis, "fetch", async () => new Response("version: " + latest));
  assert.equal((await call({})).rows[0]?.message, "Up to date");
  latest = "2.0.0";
  script(join(resources, "kirocrew"));
  symlinkSync(join(resources, "kirocrew"), join(bin, "kirocrew"));
  const { rows } = await call({});
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.latest, latest);
  assert.ok(!rows[0]?.id);
});

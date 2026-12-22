import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import { fixture } from "./tool-update-fixture.mts";

const posix = { skip: process.platform === "win32" };
function npmCopy(kit: ReturnType<typeof fixture>, prefix: string) {
  const { put, script } = kit;
  const name = "@openai/codex";
  const pkg = join(prefix, "lib/node_modules", name);
  const bin = join(prefix, "bin");
  const marker = join(prefix, "installed");
  const manifest = (version: string) => JSON.stringify({ name, version, bin: { codex: "cli.js" } });
  put(join(pkg, "package.json"), manifest("1.0.0"));
  script(join(pkg, "cli.js"), `if [ -f "${marker}" ] && [ ! -f "${prefix}/stale" ]; then echo "codex-cli 1.1.0"; else echo "codex-cli 1.0.0"; fi`);
  if (prefix !== kit.root) {
    script(join(bin, "npm"), `echo called > "${kit.root}/probed"`);
    script(join(bin, "node"), `echo called > "${kit.root}/probed"`);
  } else {
    script(join(bin, "npm"), `prefix="${prefix}"
for arg in "$@"; do case "$arg" in --prefix=*) prefix=\${arg#--prefix=};; esac; done
case "$1" in
root) [ ! -f "$prefix/down" ] || exit 1; echo "$prefix/lib/node_modules";;
config) if [ -f "$prefix/other" ]; then echo https://example.com/; else echo https://registry.npmjs.org/; fi;;
diff) if [ -f "$prefix/modified" ]; then echo cli.js; fi;;
view) [ ! -f "$prefix/installed" ] || exit 1; echo 1.1.0;;
install) case "$*" in *--registry=https://registry.npmjs.org/*--@openai:registry=https://registry.npmjs.org/*) ;; *) exit 2;; esac
echo yes > "$prefix/installed"
echo '${manifest("1.1.0")}' > "$prefix/lib/node_modules/${name}/package.json";;
esac`);
  }
  symlinkSync(join(pkg, "cli.js"), join(bin, "codex"));
  return marker;
}

test("global npm matches the owning prefix and verifies locally even if the registry goes down", posix, async t => {
  const kit = fixture(t);
  kit.enroll("codex");
  const first = npmCopy(kit, kit.root);
  kit.put(join(kit.root, ".nvm/versions/node/README"), "ignored");
  const second = npmCopy(kit, join(kit.root, ".nvm/versions/node/v26.1.0"));
  const { rows } = await kit.call({});
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.id));
  const other = (await kit.call({})).rows;
  assert.deepEqual(rows.map(row => row.id), other.map(row => row.id));
  kit.put(join(kit.root, "down"), "");
  const result = await kit.call({ id: rows[1]!.id });
  assert.ok(!existsSync(join(kit.root, "probed")));
  assert.equal(result.status, 200);
  assert.equal(result.rows[1]?.installed, "1.1.0");
  assert.ok(!existsSync(first) && existsSync(second));
});

test("npm source changes, modified contents and manager failures disable stale actions", posix, async t => {
  const kit = fixture(t);
  kit.enroll("codex");
  const marker = npmCopy(kit, kit.root);
  const first = (await kit.call({})).rows[0]!;
  assert.ok(first.id);
  kit.put(join(kit.root, "other"), "");
  assert.equal((await kit.call({ id: first.id })).status, 409);
  assert.ok(!existsSync(marker));
  rmSync(join(kit.root, "other"));
  kit.put(join(kit.root, "modified"), "");
  assert.ok(!(await kit.call({})).rows[0]?.id);
  rmSync(join(kit.root, "modified"));
  const ready = (await kit.call({})).rows[0]!;
  kit.put(join(kit.root, "down"), "");
  const stale = (await kit.call({})).rows[0]!;
  assert.ok(!stale.id);
  assert.equal(stale.checkedAt, ready.checkedAt);
  assert.equal(stale.latest, ready.latest);
  assert.match(stale.message!, /Previous result/);
});

test("Homebrew formula revisions and cask builds remain distinct targets", posix, async t => {
  const { enroll, root, bin, script, put, call } = fixture(t);
  enroll("opencode", "cursor");
  const base = join(root, "Cellar/opencode/1.2.3_1");
  script(join(base, "bin/opencode"));
  symlinkSync(join(base, "bin/opencode"), join(bin, "opencode"));
  put(join(base, "INSTALL_RECEIPT.json"), { source: { tap: "homebrew/core" } });
  mkdirSync(join(root, "var/homebrew/linked"), { recursive: true });
  symlinkSync(base, join(root, "var/homebrew/linked/opencode"));
  const app = join(root, "Cursor.app");
  const cask = join(root, "Caskroom/cursor");
  script(join(app, "Contents/Resources/app/bin/code"));
  put(join(app, "Contents/Resources/app/package.json"), { version: "1.2.3" });
  symlinkSync(join(app, "Contents/Resources/app/bin/code"), join(bin, "cursor"));
  put(join(cask, ".metadata/INSTALL_RECEIPT.json"), { source: { tap: "homebrew/cask", version: "1.2.3,100" } });
  mkdirSync(join(cask, "1.2.3,100"));
  symlinkSync(app, join(cask, "1.2.3,100/Cursor.app"));
  mkdirSync(join(cask, "1.2.3,101"));
  symlinkSync(app, join(cask, "1.2.3,101/Cursor.app"));
  put(join(app, "Contents/Resources/app/product.json"), { commit: "100" });
  put(join(app, "Contents/Info.plist"), "<plist version='1.0'><dict><key>CFBundleVersion</key><string>100</string></dict></plist>");
  script(join(bin, "brew"), `/usr/bin/touch "${app}/Contents/Resources/app/package.json"
echo '{"source":{"tap":"homebrew/cask","version":"1.2.3,101"}}' > "${cask}/.metadata/INSTALL_RECEIPT.json"`);
  let revision = 2;
  let version = "1.2.3,101";
  t.mock.method(globalThis, "fetch", async () => Response.json({ versions: { stable: "1.2.3" }, revision, version }));
  const { rows } = await call({});
  assert.deepEqual(rows.map(row => row.latest), ["1.2.3,101", "1.2.3_2"]);
  assert.ok(rows.every(row => row.id));
  revision++;
  assert.equal((await call({ id: rows[1]!.id })).status, 409);
  assert.match((await call({ id: rows[0]!.id })).error!, /Could not verify/);
  if (process.platform === "darwin") assert.match((await call({})).rows[0]!.message!, /build differs/);
  put(join(app, "Contents/Resources/app/product.json"), { commit: "101" });
  assert.equal((await call({})).rows[0]!.message, "Up to date");
  version = "1.2.3,99";
  assert.match((await call({})).rows[0]!.message!, /Newer/);
  version = "1.2.3,abc";
  assert.ok((await call({})).rows[0]!.id);
  version = "1.2.3,";
  assert.match((await call({})).rows[0]!.message!, /Unsupported/);
});

test("independent uv owners verify the selected installation locally", posix, async t => {
  const { root, script, put, enroll, call } = fixture(t);
  enroll("vibe");
  process.env.PATH += ":" + join(root, ".local/bin");
  for (const prefix of [root, join(root, ".local")]) {
    const dir = join(prefix, "tools");
    const file = join(dir, "mistral-vibe/bin/vibe");
    script(file);
    put(join(dir, "mistral-vibe/uv-receipt.toml"), '[tool]\nrequirements = [{name="mistral-vibe"}]');
    script(join(prefix, "bin/uv"), `case "$2" in
dir) echo "${dir}";;
list) if [ -f "${dir}/changed" ]; then echo "mistral-vibe v2.0.0"; else echo "mistral-vibe v1.0.0"; fi;;
upgrade) echo changed > "${dir}/changed";;
esac`);
    symlinkSync(file, join(prefix, "bin/vibe"));
  }
  t.mock.method(globalThis, "fetch", async () => Response.json({ info: { version: "2.0.0" } }));
  const { rows } = await call({});
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.id));
  const result = await call({ id: rows[1]!.id });
  assert.equal(result.status, 200);
  assert.deepEqual(result.rows.map(row => row.installed), ["1.0.0", "2.0.0"]);
});

test("in-flight progress never publishes actions or overwrites changed enrollment", posix, async t => {
  const { root, script, put, enroll, call } = fixture(t);
  enroll("opencode", "codex");
  script(join(root, ".opencode/bin/opencode"), "echo 1.0.0");
  put(join(root, ".nvm/versions/node"), "not a directory");
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<Response>();
  const initial = Promise.withResolvers<void>();
  let waiting = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (!waiting) { initial.resolve(); return Response.json({ tag_name: "v2.0.0" }); }
    started.resolve();
    return gate.promise;
  });
  const first = call({});
  await initial.promise;
  assert.equal((await call()).rows.length, 2);
  await first;
  waiting = true;
  const refresh = call({});
  await started.promise;
  const partial = await call();
  assert.ok(partial.rows.every(row => !row.id));
  assert.equal(partial.rows.find(row => row.tool === "opencode")?.latest, "2.0.0");
  enroll("codex");
  gate.resolve(Response.json({ tag_name: "v3.0.0" }));
  assert.equal((await refresh).status, 409);
});

test("installer and release errors give actionable guidance without exposing output", posix, async t => {
  const { root, script, enroll, call } = fixture(t);
  enroll("opencode");
  script(join(root, ".opencode/bin/opencode"), 'if [ "$1" = "--version" ]; then echo 1.0.0; else echo "EACCES private-path" >&2; exit 1; fi');
  let reply = () => Response.json({ tag_name: "v2.0.0" });
  t.mock.method(globalThis, "fetch", async () => reply());
  const result = await call({ id: (await call({})).rows[0]!.id });
  assert.match(result.error!, /write permissions/);
  assert.doesNotMatch(result.error!, /private-path/);
  reply = () => new Response(null, { status: 503 });
  assert.match((await call({})).rows[0]!.message!, /service unavailable/);
  reply = () => { throw new DOMException("private-path", "TimeoutError"); };
  assert.match((await call({})).rows[0]!.message!, /timed out/);
  reply = () => { throw Object.assign(new Error("private-path"), { code: "EPERM" }); };
  assert.match((await call({})).rows[0]!.message!, /permissions/);
});

test("supplemental tool locations cannot supply managers outside PATH", posix, async t => {
  const kit = fixture(t);
  const { root, script, enroll, call } = kit;
  enroll("codex", "vibe");
  const bin = join(root, ".local/bin");
  npmCopy(kit, join(root, ".local"));
  script(join(bin, "vibe"));
  script(join(bin, "uv"), `echo called > "${root}/ran"`);
  const { rows } = await call({});
  assert.ok(!rows.some(row => row.id));
  assert.ok(!existsSync(join(root, "ran")));
});

test("a failed check cannot restore actions when another writer blocks the result", posix, async t => {
  const { state, root, script, enroll, call } = fixture(t);
  enroll("opencode");
  script(join(root, ".opencode/bin/opencode"), "echo 1.0.0");
  let lock: ReturnType<typeof acquireWriterLock>;
  let offline = false;
  t.mock.method(globalThis, "fetch", async () => {
    if (!offline) return Response.json({ tag_name: "v2.0.0" });
    lock = acquireWriterLock(state);
    return new Response(null, { status: 503 });
  });
  const first = (await call({})).rows[0]!;
  assert.ok(first.id);
  offline = true;
  try { assert.equal((await call({})).status, 409); }
  finally { lock?.release(); }
  assert.ok(!(await call()).rows[0]!.id);
  assert.equal((await call({ id: first.id })).status, 409);
});

test("unscoped npm rejects a manifest-only upgrade when offline payload verification fails", posix, async t => {
  const { root, bin, script, put, enroll, call } = fixture(t);
  enroll("opencode");
  const pkg = join(root, "node_modules/opencode-ai");
  const manifest = (version: string) => JSON.stringify({ name: "opencode-ai", version, bin: "cli.js" });
  put(join(pkg, "package.json"), manifest("1.0.0"));
  script(join(pkg, "cli.js"));
  symlinkSync(join(pkg, "cli.js"), join(bin, "opencode"));
  script(join(bin, "npm"), `case "$1" in
root) echo "${root}/node_modules";;
config) echo https://registry.npmjs.org/;;
view) echo 2.0.0;;
install) echo '${manifest("2.0.0")}' > "${pkg}/package.json";;
diff) case "$*" in *--offline*) echo cli.js;; esac;;
esac`);
  const row = (await call({})).rows[0]!;
  assert.ok(row.id);
  assert.match((await call({ id: row.id })).error!, /Could not verify/);
});

test("npm's wrapper cannot certify an older platform binary", posix, async t => {
  const kit = fixture(t);
  kit.enroll("codex");
  npmCopy(kit, kit.root);
  kit.put(join(kit.root, "stale"), "");
  const row = (await kit.call({})).rows[0]!;
  assert.ok(row.id);
  assert.match((await kit.call({ id: row.id })).error!, /Could not verify/);
  rmSync(join(kit.root, "installed"));
  assert.match((await kit.call({})).rows[0]!.message!, /executable/);
  rmSync(join(kit.root, "stale"));
  kit.script(join(kit.root, "lib/node_modules/@openai/codex/cli.js"), "echo codex-cli 1.1.0");
  assert.equal((await kit.call({})).rows[0]!.message, "Up to date");
});

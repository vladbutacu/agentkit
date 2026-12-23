import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

test("manual-only platforms check installer metadata without offering or running updates", async t => {
  const commands: string[] = [];
  const outputs = new Map<string, string>();
  // The adapter captures the promisified function at import. Stub the process
  // boundary so these checks need neither a shell nor executable symlinks.
  function run(file: string, args: string[]) {
    const key = [file, ...args.slice(0, 2)].join(" ");
    commands.push(key);
    const stdout = outputs.get(key);
    assert.notEqual(stdout, undefined, key);
    return Object.assign(Promise.resolve({ stdout }), { child: {} });
  }
  const original = childProcess.execFile;
  const descriptor = Object.getOwnPropertyDescriptor(process, "execve");
  t.after(() => {
    if (descriptor) Object.defineProperty(process, "execve", descriptor);
    else Reflect.deleteProperty(process, "execve");
  });
  Object.defineProperty(process, "execve", { value: undefined, configurable: true });
  Object.assign(childProcess, { execFile: Object.assign(() => assert.fail(), { [promisify.custom]: run }) });
  syncBuiltinESMExports();
  const { fixture } = await import("./tool-update-fixture.mts").finally(() => {
    childProcess.execFile = original;
    syncBuiltinESMExports();
  });
  const { bin, root, call, put, enroll, script } = fixture(t);
  enroll("codex", "pi", "vibe", "crew", "freehand", "kiro-cli", "opencode");
  const paths = [bin];
  const modules = join(root, "lib/node_modules");
  const pkg = join(modules, "@earendil-works/pi-coding-agent");
  paths.push(pkg);
  put(join(pkg, "package.json"), { name: "@earendil-works/pi-coding-agent", version: "1.0.0", bin: "pi" });
  script(join(pkg, "pi"));
  const npm = join(bin, "npm");
  script(npm);
  outputs.set(npm + " root -g", modules);
  outputs.set(npm + " config get", "https://registry.npmjs.org/");
  outputs.set(npm + " view @earendil-works/pi-coding-agent@latest", "1.1.0");
  outputs.set(npm + " diff --diff=file:" + pkg, "");

  const uv = join(bin, "uv");
  const tools = join(root, "tools");
  script(uv);
  outputs.set(uv + " tool dir", tools);
  outputs.set(uv + " tool list", "mistral-vibe v1.0.0\nkirocrew v1.0.0\nfreehand-ai v1.0.0");
  for (const [name, cli, source] of [
    ["mistral-vibe", "vibe", ""],
    ["kirocrew", "kirocrew", ""],
    ["freehand-ai", "freehand", ', git = "https://github.com/microsoft/FreeHand"'],
  ] as const) {
    const dir = join(tools, name);
    paths.push(join(dir, "bin"));
    script(join(dir, "bin", cli));
    put(join(dir, "uv-receipt.toml"), `[tool]\nrequirements = [{name="${name}"${source}}]`);
  }
  const cask = join(root, "Caskroom/codex");
  paths.push(join(cask, "1.0.0,12"));
  script(join(cask, "1.0.0,12/codex"));
  script(join(bin, "brew"));
  put(join(cask, ".metadata/INSTALL_RECEIPT.json"), { source: { tap: "homebrew/cask", version: "1.0.0,12" } });

  const kiro = join(root, ".local/bin/kiro-cli");
  const opencode = join(root, ".opencode/bin/opencode");
  script(kiro);
  script(opencode);
  outputs.set(kiro + " --version", "kiro-cli 1.0.0");
  outputs.set(kiro + " update --check", "Update available: 1.1.0");
  outputs.set(opencode + " --version", "1.0.0");
  process.env.PATH = paths.join(delimiter);
  process.env.PATHEXT = delimiter + ".EXE";
  let offline = false;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (offline) return new Response(null, { status: 503 });
    if (url.includes("FreeHand")) return new Response('__version__ = "1.1.0"');
    if (url.includes("formulae.brew.sh")) return Response.json({ version: "1.0.0,13" });
    if (url.includes("opencode")) return Response.json({ tag_name: "v1.1.0" });
    return Response.json({ info: { version: "1.1.0" }, version: "1.1.0" });
  });
  const first = await call({});
  assert.equal(first.manualOnly, true);
  assert.equal(first.rows.length, 7);
  for (const row of first.rows) {
    assert.equal(row.id, undefined);
    if (row.tool === "crew") {
      assert.equal(row.latest, undefined);
      continue;
    }
    assert.equal(row.latest, row.tool === "codex" ? "1.0.0,13" : "1.1.0", JSON.stringify(row));
    assert.equal(row.manualUpdate, true);
    assert.match(row.message!, /original installer/);
  }
  put(join(tools, "kirocrew/uv-receipt.toml"), '[tool]\nrequirements = [{name="kirocrew"}]\n[[tool.options.index]]\nurl = "https://updates.crew.kiro.dev/feed/stable/simple/"');
  const ready = await call({});
  assert.ok(ready.rows.every(row => row.manualUpdate && !row.id));
  offline = true;
  const stale = await call({});
  for (const row of stale.rows.filter(row => row.manager === "uv" || row.manager === "Homebrew")) {
    assert.match(row.message!, /Previous result/);
    assert.equal(row.checkedAt, ready.rows.find(item => item.tool === row.tool)?.checkedAt);
    assert.ok(!row.manualUpdate && !row.id);
  }
  assert.equal((await call({ id: "x".repeat(36) })).status, 409);
  assert.ok(commands.every(command => outputs.has(command)));
});

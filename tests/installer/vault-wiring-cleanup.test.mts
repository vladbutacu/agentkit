import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { InstallerFiles } from "../../src/installer/files.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { removeVaultHooks } from "../../src/installer/vault-wiring.mts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit-vault-wiring-"));
  const previous = process.env.KIRO_AGENT_CONFIG_DIR;
  delete process.env.KIRO_AGENT_CONFIG_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.KIRO_AGENT_CONFIG_DIR; else process.env.KIRO_AGENT_CONFIG_DIR = previous;
    rmSync(root, { recursive: true, force: true });
  });
  const home = join(root, "home");
  const repo = join(root, "repo");
  const base = installPaths(repo);
  const paths = {
    ...base, home, state: join(root, "state"), data: join(root, "data"),
    tools: {
      ...base.tools, claude: join(home, ".claude"), codex: join(home, ".codex"), cursor: join(home, ".cursor"),
      crew: join(home, ".crew"), "kiro-cli": join(home, ".kiro"),
    },
  };
  const files = new InstallerFiles(home, repo, paths.state, paths.data);
  const write = (path: string, value: unknown) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
  };
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as unknown;
  const ours = `py "${join(repo, "features", "obsidian", "scripts", "vault_hook.py")}" start`;
  const bare = join(repo, "features", "obsidian", "scripts", "vault_hook.py");
  return { paths, files, write, read, ours, bare, legacy: join(paths.data, "hooks") };
}

test("with no host files present cleanup changes nothing", (t) => {
  const { files, paths } = fixture(t);
  removeVaultHooks(files, paths);
  assert.equal(existsSync(paths.tools.claude), false);
});

test("Claude settings lose only our hooks and drop an emptied hooks key", (t) => {
  const { files, paths, write, read, ours } = fixture(t);
  const claude = join(paths.tools.claude, "settings.json");
  write(claude, { keep: 1, hooks: { Stop: [{ command: ours }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(claude), { keep: 1 });
  write(claude, { keep: 1 });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(claude), { keep: 1 });
  write(claude, { hooks: { Stop: [], Start: [{ command: ours }, { command: "mine" }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(claude), { hooks: { Stop: [], Start: [{ command: "mine" }] } });
});

test("hook maps and entries of the wrong shape are rejected", (t) => {
  const { files, paths, write } = fixture(t);
  const claude = join(paths.tools.claude, "settings.json");
  write(claude, { hooks: [] });
  assert.throws(() => removeVaultHooks(files, paths), /Expected a hook event map/);
  write(claude, { hooks: { Stop: "nope" } });
  assert.throws(() => removeVaultHooks(files, paths), /Expected hook entries for Stop/);
});

test("Codex and Cursor files are rewritten, kept, or deleted depending on what else they hold", (t) => {
  const { files, paths, write, read, ours } = fixture(t);
  const codex = join(paths.tools.codex, "hooks.json");
  const cursor = join(paths.tools.cursor, "hooks.json");
  write(codex, { hooks: { Start: [{ command: "mine" }] } });
  write(cursor, { version: 1, hooks: { Start: [{ command: ours }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(codex), { hooks: { Start: [{ command: "mine" }] } });
  assert.equal(existsSync(cursor), false);
  write(codex, { extra: true, hooks: { Start: [{ command: ours }] } });
  write(cursor, { version: 1, other: 2, hooks: { Start: [{ command: ours }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(codex), { extra: true, hooks: {} });
  assert.deepEqual(read(cursor), { version: 1, other: 2, hooks: {} });
  write(codex, { hooks: {} });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(codex), { hooks: {} });
  write(codex, { hooks: { Start: [{ command: ours }] } });
  removeVaultHooks(files, paths);
  assert.equal(existsSync(codex), false);
});

test("Crew config keeps its agent block and only loses our Kiro hooks", (t) => {
  const { files, paths, write, read, ours } = fixture(t);
  const crew = join(paths.tools.crew, "config.json");
  write(crew, { agent: "oops" });
  assert.throws(() => removeVaultHooks(files, paths), /Expected an agent object/);
  write(crew, { other: 1 });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(crew), { other: 1 });
  write(crew, { agent: { name: "a", kiro_hooks: { Start: [{ command: ours }, { command: "mine" }] } } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(crew), { agent: { name: "a", kiro_hooks: { Start: [{ command: "mine" }] } } });
  write(crew, { agent: { name: "a", kiro_hooks: { Start: [{ command: ours }] } } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(crew), { agent: { name: "a" } });
});

test("the Kiro agent spec loses our hooks only when it is the agentkit agent", (t) => {
  const { files, paths, write, read, ours } = fixture(t);
  const spec = join(paths.tools["kiro-cli"], "agents", "agentkit.json");
  write(spec, { name: "someone-else", hooks: { Start: [{ command: ours }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(spec), { name: "someone-else", hooks: { Start: [{ command: ours }] } });
  write(spec, { name: "agentkit", hooks: { Start: [{ command: "mine" }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(spec), { name: "agentkit", hooks: { Start: [{ command: "mine" }] } });
  write(spec, { name: "agentkit", hooks: { Start: [{ command: ours }, { command: "mine" }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(spec), { name: "agentkit", hooks: { Start: [{ command: "mine" }] } });
  write(spec, { name: "agentkit", hooks: { Start: [{ command: ours }] } });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(spec), { name: "agentkit" });
});

test("legacy shim files are removed only when every hook that named them was ours", (t) => {
  const { files, paths, write, ours, bare, legacy } = fixture(t);
  const claude = join(paths.tools.claude, "settings.json");
  const names = ["vault-a.sh", "vault-b.sh", "vault-c.sh", "vault-d.sh", "vault-e.sh", "notvault.sh"].map((name) => join(legacy, name));
  for (const name of names) write(name, "x");
  const quoted = (name: string) => ({ command: `${ours} --shim "${name}"` });
  write(claude, { hooks: {
    Start: [
      quoted(names[0]!),
      { command: `${ours} --shim '${names[1]}'` },
      { command: `${bare} start ${names[2]}` },
      { command: `${ours} relative/vault-x.sh`, nested: [{ path: names[5] }, 5, null] },
      { command: `${ours} ${join(dirname(legacy), "vault-outside.sh")}` },
    ],
    Stop: [{ command: `run "${names[4]}"`, hooks: [quoted(names[4]!), { command: "mine" }] }],
  } });
  removeVaultHooks(files, paths);
  assert.equal(existsSync(names[0]!), false);
  assert.equal(existsSync(names[1]!), false);
  assert.equal(existsSync(names[2]!), false);
  assert.equal(existsSync(names[3]!), true);
  assert.equal(existsSync(names[4]!), true);
  assert.equal(existsSync(names[5]!), true);
});

test("a legacy shim that is already gone is not an error", (t) => {
  const { files, paths, write, ours, legacy } = fixture(t);
  write(join(paths.tools.claude, "settings.json"), { hooks: { Start: [{ command: `${ours} --shim "${join(legacy, "vault-gone.sh")}"` }] } });
  removeVaultHooks(files, paths);
});

test("grouped hooks lose only our members and a host file without hooks is left alone", (t) => {
  const { files, paths, write, read, ours } = fixture(t);
  const claude = join(paths.tools.claude, "settings.json");
  write(claude, { hooks: { Start: [{ hooks: [{ command: ours }, { command: "mine" }] }, { hooks: [{ command: ours }] }] } });
  const codex = join(paths.tools.codex, "hooks.json");
  write(codex, { unrelated: true });
  removeVaultHooks(files, paths);
  assert.deepEqual(read(claude), { hooks: { Start: [{ hooks: [{ command: "mine" }] }] } });
  assert.deepEqual(read(codex), { unrelated: true });
});

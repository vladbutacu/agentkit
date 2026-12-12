import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { parse } from "smol-toml";
import { InstallerFiles } from "../../src/installer/files.mts";
import type * as freehandModule from "../../src/installer/hosts/freehand/hooks.mts";
import type * as vibeModule from "../../src/installer/hosts/vibe/hooks.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { installerFixture, put, putJson } from "./installer-fixture.mts";

const { syncVibeHooks } =
  await import(new URL("../../.typescript-build/src/installer/hosts/vibe/hooks.mjs", import.meta.url).href) as typeof vibeModule;
const { syncFreehandHooks } =
  await import(new URL("../../.typescript-build/src/installer/hosts/freehand/hooks.mjs", import.meta.url).href) as typeof freehandModule;

function setup(t: Parameters<typeof installerFixture>[0]) {
  const kit = installerFixture(t);
  const paths = installPaths(kit.repo);
  const fixture = { ...paths, home: kit.home, tools: { ...paths.tools, vibe: join(kit.home, ".vibe"), freehand: join(kit.home, ".freehand") } };
  return { kit, paths: fixture, writer: new InstallerFiles(kit.home, kit.repo, kit.state, kit.data) };
}

type Hook = { name: string; type: string; command: string; timeout: number };
const userHook = '[[hooks]]\nname = "mine"\ntype = "pre_tool"\ncommand = "echo mine"\n';

test("Vibe records Analytics through a managed block in hooks.toml that keeps the user's own hooks", (t) => {
  const { paths, writer } = setup(t);
  const file = join(paths.tools.vibe, "hooks.toml");
  put(file, `# my notes\n${userHook}`);
  syncVibeHooks(writer, paths, true);
  const first = readFileSync(file, "utf8");
  const hooks = parse(first).hooks as Hook[];
  assert.deepEqual(hooks.map((hook) => hook.type), ["pre_tool", "session_start", "pre_agent", "post_tool", "post_agent", "session_end"]);
  assert.ok(first.startsWith("# my notes\n"));
  assert.ok(hooks.slice(1).every((hook) => hook.name.startsWith("agentkit-analytics-") && /record\.mjs["']? "?vibe"?$/.test(hook.command) && hook.timeout <= 5));
  syncVibeHooks(writer, paths, true);
  assert.equal(readFileSync(file, "utf8"), first);
  syncVibeHooks(writer, paths, false);
  assert.equal(readFileSync(file, "utf8"), `# my notes\n${userHook}`);
});

test("Vibe creates hooks.toml when none exists and removes it when it holds only Agentkit's block", (t) => {
  const { paths, writer } = setup(t);
  const file = join(paths.tools.vibe, "hooks.toml");
  syncVibeHooks(writer, paths, false);
  assert.equal(existsSync(file), false);
  syncVibeHooks(writer, paths, true);
  assert.equal((parse(readFileSync(file, "utf8")).hooks as Hook[]).length, 5);
  syncVibeHooks(writer, paths, false);
  assert.equal(existsSync(file), false);
});

test("Vibe keeps a hooks.toml it cannot own: invalid TOML fails an install and a same-named hook is left alone", (t) => {
  const { paths, writer } = setup(t);
  const file = join(paths.tools.vibe, "hooks.toml");
  put(file, "[[hooks\n");
  assert.throws(() => syncVibeHooks(writer, paths, true), /Invalid Vibe hooks/);
  syncVibeHooks(writer, paths, false);
  assert.equal(readFileSync(file, "utf8"), "[[hooks\n");
  const foreign = '[[hooks]]\nname = "agentkit-analytics-session-start"\ntype = "session_start"\ncommand = "echo foreign"\n';
  put(file, foreign);
  syncVibeHooks(writer, paths, true);
  syncVibeHooks(writer, paths, false);
  assert.equal(readFileSync(file, "utf8"), foreign);
});

test("Freehand records Analytics through config.json hooks that install, reinstall and uninstall manage alone", (t) => {
  const { paths, writer } = setup(t);
  const file = join(paths.tools.freehand, "config.json");
  const mine = { command: "~/.freehand/hooks/notify.sh", timeout_s: 10 };
  putJson(file, { theme: "dark", hooks: { post_turn: "~/.freehand/hooks/old.sh", pre_bash: [mine] } });
  syncFreehandHooks(writer, paths, true);
  const first = readFileSync(file, "utf8");
  const saved = JSON.parse(first);
  assert.equal(saved.theme, "dark");
  assert.deepEqual(Object.keys(saved.hooks).sort(), ["on_session_start", "post_bash", "post_turn", "pre_bash"]);
  assert.deepEqual(saved.hooks.pre_bash, [mine]);
  assert.deepEqual(saved.hooks.post_turn[0], "~/.freehand/hooks/old.sh");
  for (const event of ["on_session_start", "post_bash", "post_turn"]) {
    const ours = saved.hooks[event].filter((hook: unknown) => typeof hook === "object");
    assert.equal(ours.length, 1);
    assert.match(ours[0].command, /record\.mjs["']? "?freehand"? "?--agentkit-managed"?$/);
    assert.ok(ours[0].timeout_s <= 5);
  }
  syncFreehandHooks(writer, paths, true);
  assert.equal(readFileSync(file, "utf8"), first);
  syncFreehandHooks(writer, paths, false);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { theme: "dark", hooks: { post_turn: ["~/.freehand/hooks/old.sh"], pre_bash: [mine] } });
});

test("Freehand leaves a missing config.json missing on uninstall and refuses an invalid hooks value", (t) => {
  const { paths, writer } = setup(t);
  const file = join(paths.tools.freehand, "config.json");
  syncFreehandHooks(writer, paths, false);
  assert.equal(existsSync(file), false);
  syncFreehandHooks(writer, paths, true);
  assert.equal(existsSync(file), true);
  syncFreehandHooks(writer, paths, false);
  assert.equal(existsSync(file), false);
  putJson(file, { hooks: "nope" });
  assert.throws(() => syncFreehandHooks(writer, paths, true), /Invalid Freehand hooks/);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { hooks: "nope" });
});

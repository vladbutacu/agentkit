import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { installKiro, uninstallKiro } from "../../src/installer/hosts/kiro/installation.mts";
import { syncCrew, syncKiroAgent, syncKiroCliProfileProse, syncKiroProse } from "../../src/installer/hosts/kiro/settings.mts";
import { opencodeKey, syncOpenCode } from "../../src/installer/hosts/opencode/settings.mts";
import {
  piManifestPresent, piPackageRegistered, reconcilePiPackage, removePiPackage, syncPiExtension,
} from "../../src/installer/hosts/pi/installation.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import { captureLog, fakePath, put, withEnv, world } from "./host-unit-fixture.mts";

const readJsonFile = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;
const rules = "# Rules\n\n## Prose\n\nRead the prose reference.\n";
const windows = process.platform === "win32";

function withRules(w: ReturnType<typeof world>, text = rules): void {
  put(join(w.repo, "instructions", "global.md"), text);
}

test("the Kiro CLI agent is created once, migrated from the old rules path and removed only when it is ours", (t) => {
  const w = world(t);
  captureLog(t);
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  const file = join(w.tools["kiro-cli"], "agents", "agentkit.json");
  syncKiroAgent(w.writer, w.paths, true);
  assert.equal(existsSync(file), false);
  syncKiroAgent(w.writer, w.paths);
  const created = readFileSync(file, "utf8");
  assert.equal(readJsonFile(file).name, "agentkit");
  syncKiroAgent(w.writer, w.paths);
  assert.equal(readFileSync(file, "utf8"), created);
  syncKiroAgent(w.writer, w.paths, true);
  assert.equal(existsSync(file), false);

  const former = `file://${join(w.repo, "AGENTS.md").replaceAll("\\", "/")}`;
  put(file, JSON.stringify({ name: "agentkit", resources: [former, "mine"] }));
  syncKiroAgent(w.writer, w.paths);
  assert.deepEqual(readJsonFile(file).resources, [`file://${join(w.repo, "instructions", "global.md").replaceAll("\\", "/")}`, "mine"]);
  put(file, JSON.stringify({ name: "agentkit", resources: "none" }));
  syncKiroAgent(w.writer, w.paths);
  assert.equal(readJsonFile(file).resources, "none");
  syncKiroAgent(w.writer, w.paths, true);
  assert.equal(existsSync(file), true);
  put(file, JSON.stringify({ name: "agentkit", resources: [former] }));
  syncKiroAgent(w.writer, w.paths, true);
  assert.equal(existsSync(file), false);
  put(file, JSON.stringify({ name: "mine", resources: [former] }));
  syncKiroAgent(w.writer, w.paths, true);
  assert.equal(existsSync(file), true);
});

test("the Kiro agent file follows KIRO_AGENT_CONFIG_DIR", (t) => {
  const w = world(t);
  captureLog(t);
  const folder = join(w.root, "custom-agents");
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", folder);
  syncKiroAgent(w.writer, w.paths);
  assert.equal(existsSync(join(folder, "agentkit.json")), true);
});

test("Kiro steering carries the prose rule, keeps the user's own file and leaves with the uninstall", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const file = join(w.home, ".kiro", "steering", "agentkit-prose.md");
  withRules(w);
  syncKiroProse(w.writer, w.paths);
  assert.match(readFileSync(file, "utf8"), /Read the prose reference\./);
  syncKiroProse(w.writer, w.paths, true);
  assert.equal(existsSync(file), false);
  put(file, "My own steering.\n");
  syncKiroProse(w.writer, w.paths);
  assert.ok(log.some((line) => line.startsWith("PENDING: Keeping unmanaged instructions")));
  syncKiroProse(w.writer, w.paths, true);
  assert.equal(readFileSync(file, "utf8"), "My own steering.\n");
});

test("a custom Kiro CLI profile gets the prose rule and the writing skill, and gives both back", (t) => {
  const w = world(t);
  const log = captureLog(t);
  syncKiroCliProfileProse(w.writer, w.paths);
  syncKiroCliProfileProse(w.writer, w.paths, true);
  const profile = join(w.root, "kiro-profile");
  const paths = { ...w.paths, kiroCliProfile: profile };
  const rule = join(profile, "steering", "agentkit-prose.md");
  const writing = join(profile, "skills", "writing");
  withRules(w);
  syncKiroCliProfileProse(w.writer, paths);
  assert.equal(existsSync(rule), false);
  put(join(w.repo, "skills", "writing", "SKILL.md"), "---\nname: writing\n---\n");
  syncKiroCliProfileProse(w.writer, paths);
  assert.match(readFileSync(rule, "utf8"), /prose reference/);
  assert.equal(existsSync(join(writing, "SKILL.md")), true);
  syncKiroCliProfileProse(w.writer, paths, true);
  assert.equal(existsSync(rule), false);
  assert.equal(existsSync(writing), false);

  put(join(writing, "SKILL.md"), "mine");
  syncKiroCliProfileProse(w.writer, paths);
  assert.ok(log.some((line) => line.startsWith("PENDING: Keeping unmanaged writing skill")));
  assert.equal(readFileSync(join(writing, "SKILL.md"), "utf8"), "mine");
  syncKiroCliProfileProse(w.writer, paths, true);
  assert.equal(readFileSync(join(writing, "SKILL.md"), "utf8"), "mine");

  withRules(w, "# no prose here\n");
  const bare = { ...paths, kiroCliProfile: join(w.root, "other-profile") };
  syncKiroCliProfileProse(w.writer, bare);
  assert.equal(existsSync(join(bare.kiroCliProfile, "skills", "writing")), false);
});

test("Kiro Crew skill roots are added once, managed leftovers are dropped and the user's roots stay", (t) => {
  const w = world(t);
  const log = captureLog(t);
  const config = join(w.tools.crew, "config.json");
  syncCrew(w.writer, w.paths, [], true);
  assert.equal(existsSync(config), false);
  put(config, JSON.stringify({ skills: "x" }));
  syncCrew(w.writer, w.paths, [], true);
  assert.equal(readJsonFile(config).skills, "x");
  assert.throws(() => syncCrew(w.writer, w.paths, [join(w.repo, "skills")]), /Expected an object for skills/);

  const mine = join(w.root, "my-skills");
  const old = join(w.repo, "old-skills");
  const stale = join(w.data, "plugins", "gone", "skills");
  const current = join(w.repo, "skills");
  put(config, JSON.stringify({ skills: { extra_paths: [mine, old, stale, 7, current, "~/.agentkit/x"] }, other: true }));
  syncCrew(w.writer, w.paths, [current, join(w.repo, "extra")]);
  const first = readFileSync(config, "utf8");
  assert.deepEqual(readJsonFile(config).skills.extra_paths, [mine, 7, current, "~/.agentkit/x", join(w.repo, "extra")]);
  assert.ok(log.some((line) => line.startsWith("Crew: external skill roots configured")));
  syncCrew(w.writer, w.paths, [current, join(w.repo, "extra")]);
  assert.equal(readFileSync(config, "utf8"), first);
  syncCrew(w.writer, w.paths, [], true);
  assert.deepEqual(readJsonFile(config).skills.extra_paths, [mine, 7, "~/.agentkit/x"]);
  assert.equal(readJsonFile(config).other, true);

  put(config, JSON.stringify({ skills: { extra_paths: "bad" } }));
  assert.throws(() => syncCrew(w.writer, w.paths, [current]), /Expected a list for skills.extra_paths/);
});

test("Kiro install and uninstall cover each selection and put the user's files back", (t) => {
  const w = world(t);
  captureLog(t);
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  withRules(w);
  put(join(w.repo, "skills", "own", "SKILL.md"), "x");
  const own = { own: join(w.repo, "skills", "own") };
  const steering = join(w.home, ".kiro", "steering", "agentkit-prose.md");
  const agent = join(w.tools["kiro-cli"], "agents", "agentkit.json");
  const hooks = join(w.tools["kiro-cli"], "hooks");
  const crew = join(w.tools.crew, "config.json");

  installKiro(w.writer, w.paths, new Set(["codex"]), own, {}, []);
  assert.equal(existsSync(steering) || existsSync(hooks) || existsSync(crew), false);

  installKiro(w.writer, w.paths, new Set(["kiro-ide", "crew", "kiro-cli"]), own, {}, [join(w.repo, "skills")]);
  assert.equal(existsSync(join(w.tools["kiro-cli"], "skills", "own")), true);
  assert.equal(existsSync(steering), true);
  assert.equal(existsSync(agent), true);
  assert.equal(readdirSync(hooks).length, 2);
  assert.deepEqual(readJsonFile(crew).skills.extra_paths, [join(w.repo, "skills")]);
  const snapshot = [steering, agent, crew].map((file) => readFileSync(file, "utf8"));
  installKiro(w.writer, w.paths, new Set(["kiro-ide", "crew", "kiro-cli"]), own, {}, [join(w.repo, "skills")]);
  assert.deepEqual([steering, agent, crew].map((file) => readFileSync(file, "utf8")), snapshot);

  uninstallKiro(w.writer, w.paths);
  assert.equal(existsSync(steering) || existsSync(agent) || existsSync(hooks) && readdirSync(hooks).length > 0, false);
  assert.deepEqual(readJsonFile(crew).skills.extra_paths, []);

  // kiro-cli with a custom profile does not write the shared steering file
  const profile = { ...w.paths, kiroCliProfile: join(w.root, "profile") };
  installKiro(w.writer, profile, new Set(["kiro-cli"]), own, {}, []);
  assert.equal(existsSync(steering), false);
  assert.equal(existsSync(join(w.tools["kiro-cli"], "skills", "own")), true);
});

function openCodeWorld(t: Parameters<typeof world>[0]) {
  const w = world(t);
  const log = captureLog(t);
  withRules(w);
  const file = join(w.tools.opencode, "opencode.json");
  const prose = join(w.tools.opencode, "agentkit-prose.md");
  return { w, log, file, prose };
}

test("OpenCode gets its plugin entries, instructions and prose rule once and gives them back", (t) => {
  const { w, file, prose } = openCodeWorld(t);
  const upstream = join(w.data, "plugins", "superpowers");
  put(join(upstream, "b.mjs"), "x");
  put(join(upstream, "a.mjs"), "x");
  const empty = join(w.data, "plugins", "empty");
  mkdirSync(empty, { recursive: true });
  const missing = join(w.data, "plugins", "missing");
  const original = { plugin: ["mine", { package: "named@1" }, 5], keep: true };
  put(file, JSON.stringify(original));
  const upstreams = { superpowers: upstream, empty, missing, named: join(w.data, "plugins", "named") };
  syncOpenCode(w.writer, w.paths, upstreams);
  const installed = readFileSync(file, "utf8");
  const settings = readJsonFile(file);
  assert.deepEqual(settings.plugin, ["mine", { package: "named@1" }, 5, join(upstream, "a.mjs"), empty, missing]);
  assert.deepEqual(settings.instructions, [prose]);
  assert.match(readFileSync(prose, "utf8"), /prose reference/);
  syncOpenCode(w.writer, w.paths, upstreams);
  assert.equal(readFileSync(file, "utf8"), installed);
  syncOpenCode(w.writer, w.paths, upstreams, true);
  assert.deepEqual(readJsonFile(file), original);
  assert.equal(existsSync(prose), false);
});

test("OpenCode with the plugins key also registers Agentkit's own plugin and keeps the user's instructions", (t) => {
  const { w, file, prose } = openCodeWorld(t);
  const upstream = join(w.data, "plugins", "superpowers");
  mkdirSync(upstream, { recursive: true });
  put(file, JSON.stringify({ plugins: [], instructions: ["/my/rules.md", prose] }));
  syncOpenCode(w.writer, w.paths, { superpowers: upstream });
  assert.deepEqual(readJsonFile(file).plugins, [upstream, join(w.repo, "hooks", "opencode")]);
  assert.deepEqual(readJsonFile(file).instructions, ["/my/rules.md", prose]);
  syncOpenCode(w.writer, w.paths, { superpowers: upstream }, true);
  assert.deepEqual(readJsonFile(file), { plugins: [], instructions: ["/my/rules.md"] });
});

test("OpenCode uninstall copes with a missing config, no plugin lists, a user-owned prose file and no prose rule", (t) => {
  const { w, file, prose } = openCodeWorld(t);
  put(prose, "# mine\n");
  syncOpenCode(w.writer, w.paths, {}, true);
  assert.equal(readFileSync(prose, "utf8"), "# mine\n");

  put(file, JSON.stringify({ instructions: [prose, "/other"], theme: "x" }));
  syncOpenCode(w.writer, w.paths, {}, true);
  assert.deepEqual(readJsonFile(file), { instructions: [prose, "/other"], theme: "x" });

  put(file, JSON.stringify({ instructions: ["/other"], theme: "x" }));
  syncOpenCode(w.writer, w.paths, {}, true);
  assert.deepEqual(readJsonFile(file), { instructions: ["/other"], theme: "x" });

  const bare = openCodeWorld(t);
  put(bare.file, JSON.stringify({ plugin: [] }));
  put(join(bare.w.repo, "instructions", "global.md"), "# nothing\n");
  syncOpenCode(bare.w.writer, bare.w.paths, {});
  assert.deepEqual(readJsonFile(bare.file), { plugin: [] });
  assert.equal(existsSync(bare.prose), false);
});

test("OpenCode only-prose uninstall removes the instruction entry and the file", (t) => {
  const { w, file, prose } = openCodeWorld(t);
  put(file, JSON.stringify({ plugin: [] }));
  syncOpenCode(w.writer, w.paths, {});
  assert.deepEqual(readJsonFile(file).instructions, [prose]);
  syncOpenCode(w.writer, w.paths, {}, true);
  assert.deepEqual(readJsonFile(file), { plugin: [] });
});

test("OpenCode refuses a JSONC file that has settings of its own", (t) => {
  const { w, file } = openCodeWorld(t);
  put(file, "{}");
  put(join(w.tools.opencode, "opencode.jsonc"), JSON.stringify({ $schema: "x", theme: "dark" }));
  assert.throws(() => syncOpenCode(w.writer, w.paths, {}), /OpenCode JSONC needs a reviewed structural edit/);
  put(join(w.tools.opencode, "opencode.jsonc"), JSON.stringify({ $schema: "x" }));
  // The plugin key comes from the settings, so no OpenCode CLI is needed on PATH.
  put(file, JSON.stringify({ plugin: [] }));
  assert.doesNotThrow(() => syncOpenCode(w.writer, w.paths, {}));
});

test("OpenCode picks the plugin key from its settings and otherwise from the installed version", { skip: windows }, (t) => {
  const w = world(t);
  assert.equal(opencodeKey({ plugin: [] }), "plugin");
  assert.equal(opencodeKey({ plugins: [] }), "plugins");
  assert.equal(opencodeKey({ permission: {} }), "plugin");
  assert.equal(opencodeKey({ permissions: {} }), "plugins");
  const before = process.env.PATH;
  t.after(() => { process.env.PATH = before; });
  process.env.PATH = join(w.root, "empty-bin");
  assert.throws(() => opencodeKey({}), /OpenCode version unknown/);
  for (const [output, key] of [["opencode 2.1.0", "plugins"], ["v1.9.9", "plugin"]] as const) {
    fakePath(t, w.root, { opencode: `echo '${output}'` });
    assert.equal(opencodeKey({}), key);
  }
  fakePath(t, w.root, { opencode: "echo 'no version'" });
  assert.throws(() => opencodeKey({}), /Cannot determine OpenCode configuration version/);
});

function piWorld(t: Parameters<typeof world>[0]) {
  const w = world(t);
  const log = captureLog(t);
  const settings = join(w.tools.pi, "settings.json");
  put(join(w.repo, "package.json"), JSON.stringify({ pi: { skills: ["skills"] } }));
  return { w, log, settings };
}

test("Pi package detection reads the manifest and the profile's package list", (t) => {
  const { w, settings } = piWorld(t);
  assert.equal(piManifestPresent(w.paths), true);
  put(join(w.repo, "package.json"), JSON.stringify({ pi: {} }));
  assert.equal(piManifestPresent(w.paths), false);
  put(join(w.repo, "package.json"), JSON.stringify({}));
  assert.equal(piManifestPresent(w.paths), false);
  assert.equal(piPackageRegistered(w.paths), false);
  put(settings, JSON.stringify({ packages: "x" }));
  assert.equal(piPackageRegistered(w.paths), false);
  put(settings, JSON.stringify({ packages: ["npm:foo", "git:bar", "https://x.test/y", 4, { source: 5 }, "../other", { source: "../../repository" }] }));
  assert.equal(piPackageRegistered(w.paths), true);
  put(settings, JSON.stringify({ packages: [w.repo] }));
  assert.equal(piPackageRegistered(w.paths), true);
  put(settings, JSON.stringify({ packages: [join(w.root, "elsewhere")] }));
  assert.equal(piPackageRegistered(w.paths), false);
});

test("Pi package install and removal use the pi CLI and report when they cannot", { skip: windows }, (t) => {
  const { w, log, settings } = piWorld(t);
  assert.equal(reconcilePiPackage(w.writer, { ...w.paths, repo: join(w.root, "no-manifest") }), false);
  assert.equal(removePiPackage(w.writer, w.paths), true);
  fakePath(t, w.root, {});
  assert.equal(reconcilePiPackage(w.writer, w.paths), false);
  assert.ok(log.some((line) => line.startsWith("PENDING: put the pi CLI on PATH")));

  fakePath(t, w.root, {
    pi: `case "$1" in install) printf '{"packages":["%s"]}' "$2" > '${settings}';; remove) printf '{"packages":[]}' > '${settings}';; esac`,
  });
  mkdirSync(w.tools.pi, { recursive: true });
  assert.equal(reconcilePiPackage(new InstallerFiles(w.home, w.repo, w.state, w.data, true), w.paths), true);
  assert.equal(existsSync(settings), false);
  assert.equal(reconcilePiPackage(w.writer, w.paths), true);
  assert.equal(piPackageRegistered(w.paths), true);
  assert.equal(reconcilePiPackage(w.writer, w.paths), true);
  assert.equal(removePiPackage(new InstallerFiles(w.home, w.repo, w.state, w.data, true), w.paths), true);
  assert.equal(piPackageRegistered(w.paths), true);
  assert.equal(removePiPackage(w.writer, w.paths), true);
  assert.equal(piPackageRegistered(w.paths), false);

  fakePath(t, w.root, { pi: "exit 3" });
  assert.equal(reconcilePiPackage(w.writer, w.paths), false);
  assert.ok(log.some((line) => line.startsWith("PENDING: Pi package install failed")));
  fakePath(t, w.root, { pi: `case "$1" in install) printf '{"packages":["%s"]}' "$2" > '${settings}';; remove) exit 3;; esac` });
  assert.equal(reconcilePiPackage(w.writer, w.paths), true);
  assert.equal(removePiPackage(w.writer, w.paths), false);
  assert.ok(log.some((line) => line.startsWith("PENDING: Pi package removal failed")));
  fakePath(t, w.root, { pi: "exit 0" });
  assert.equal(removePiPackage(w.writer, w.paths), false);
  fakePath(t, w.root, {});
  assert.equal(removePiPackage(w.writer, w.paths), false);
  assert.ok(log.some((line) => line.startsWith("PENDING: restore the pi CLI to PATH")));
  fakePath(t, w.root, { pi: "exit 0" });
  put(settings, JSON.stringify({ packages: [w.repo] }));
  assert.equal(reconcilePiPackage(w.writer, w.paths), true);
  fakePath(t, w.root, { pi: "exit 0" });
  put(settings, "{}");
  assert.equal(reconcilePiPackage(w.writer, w.paths), false);
});

test("the Pi extension module is written once, replaced when ours and left alone when the user wrote it", (t) => {
  const { w, log } = piWorld(t);
  const file = join(w.tools.pi, "extensions", "agentkit.mjs");
  syncPiExtension(w.writer, w.paths, false);
  assert.equal(existsSync(file), false);
  syncPiExtension(w.writer, w.paths, true);
  const first = readFileSync(file, "utf8");
  assert.match(first, /^\/\/ agentkit: generated Pi extension/);
  syncPiExtension(w.writer, w.paths, true);
  assert.equal(readFileSync(file, "utf8"), first);
  syncPiExtension(w.writer, w.paths, false);
  assert.equal(existsSync(file), false);
  put(file, "export default {};\n");
  syncPiExtension(w.writer, w.paths, true);
  assert.ok(log.some((line) => line.includes("is an extension you wrote")));
  syncPiExtension(w.writer, w.paths, false);
  assert.equal(readFileSync(file, "utf8"), "export default {};\n");
});

test("a symlink where the Pi extension belongs is never followed", { skip: windows }, (t) => {
  const { w } = piWorld(t);
  const file = join(w.tools.pi, "extensions", "agentkit.mjs");
  put(join(w.root, "mine.mjs"), "x");
  mkdirSync(join(w.tools.pi, "extensions"), { recursive: true });
  symlinkSync(join(w.root, "mine.mjs"), file);
  syncPiExtension(w.writer, w.paths, true);
  syncPiExtension(w.writer, w.paths, false);
  assert.equal(lstatSync(file).isSymbolicLink(), true);
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  applyDeliveryPreferences, cleanDelivery, hasCompletedDelivery, installedDeliveryTools, legacySharedSkills,
  removeDeliveryTool,
} from "../../src/installer/delivery.mts";
import type { Delivery, Preference } from "../../src/installer/delivery.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import type { Tool } from "../../src/installer/paths.mts";
import { captureLog, fakePath, git, gitCheckout, isolateGit, put, withEnv, world } from "./host-unit-fixture.mts";

const windows = process.platform === "win32";
const origin = "https://agentkit.invalid/test/agentkit.git";
const core = "agentkit@agentkit";

type World = ReturnType<typeof world>;
const stateFile = (w: World) => join(w.state, "delivery.json");
const saved = (w: World) => JSON.parse(readFileSync(stateFile(w), "utf8")) as Record<string, any>;
const save = (w: World, value: Record<string, unknown>) => put(stateFile(w), JSON.stringify(value));
const calls = (w: World) => existsSync(join(w.root, "calls.log")) ? readFileSync(join(w.root, "calls.log"), "utf8").trim().split("\n").filter(Boolean) : [];
const apply = (w: World, selected: Tool[], ...rest: [Preference?, boolean?, boolean?, boolean?]) =>
  applyDeliveryPreferences(w.writer, w.paths, new Set(selected), ...rest);

/** A world whose PATH holds a fake `claude`, `codex` and `pi` (each logging its arguments) and git. */
function setup(t: Parameters<typeof world>[0], clis: readonly ("claude" | "codex" | "pi")[] = ["claude", "codex", "pi"]) {
  const w = world(t);
  const log = captureLog(t);
  isolateGit(t, w.root);
  const record = join(w.root, "calls.log");
  const script = (name: string) => `echo '${name} '"$*" >> '${record}'\nif [ -n "$AGENTKIT_FAIL" ]; then case "$*" in *"$AGENTKIT_FAIL"*) echo failed >&2; exit 1;; esac; fi`;
  fakePath(t, w.root, Object.fromEntries(clis.map((name) => [name, script(name)])), true);
  withEnv(t, "AGENTKIT_FAIL", undefined);
  return { w, log };
}

const claudeManifest = (w: World) => put(join(w.repo, ".claude-plugin", "marketplace.json"), "{}");
const codexManifest = (w: World) => put(join(w.repo, ".agents", "plugins", "marketplace.json"), "{}");
const piManifest = (w: World) => put(join(w.repo, "package.json"), JSON.stringify({ pi: { skills: ["skills"] } }));
const claudeSettings = (w: World, value: Record<string, unknown>) => put(join(w.tools.claude, "settings.json"), JSON.stringify(value));
const ownedClaude = (w: World, id = core, extra: Record<string, unknown> = {}) => claudeSettings(w, {
  enabledPlugins: { [id]: true },
  extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: w.repo } } }, ...extra,
});
const codexConfig = (w: World, id: string | undefined, source: "local" | "other" = "local") => put(join(w.tools.codex, "config.toml"), [
  ...(id ? [`[plugins.${JSON.stringify(id)}]`, "enabled = true"] : []),
  "[marketplaces.agentkit]", `source_type = "${source === "local" ? "local" : "git"}"`, `source = ${JSON.stringify(source === "local" ? w.repo : "https://example.test/x.git")}`,
].join("\n"));

test("delivery state reports only completed installs", (t) => {
  const { w } = setup(t);
  assert.equal(hasCompletedDelivery(w.paths), false);
  assert.deepEqual(installedDeliveryTools(w.paths), []);
  save(w, { resolved: { codex: "links", pi: "bogus", nothing: "links" }, preferences: { codex: "native" } });
  assert.deepEqual(installedDeliveryTools(w.paths), ["codex"]);
  assert.equal(hasCompletedDelivery(w.paths), true);
  save(w, { resolved: { codex: "links" }, complete: false });
  assert.deepEqual(installedDeliveryTools(w.paths), []);
  assert.equal(hasCompletedDelivery(w.paths), false);
  assert.equal(legacySharedSkills(w.paths), join(w.home, ".agents", "skills"));
});

test("a tool outside the native channels is delivered as links and its choice is remembered", (t) => {
  const { w } = setup(t);
  const result = apply(w, ["kilo", "opencode"], "native");
  assert.deepEqual(result.modes, { kilo: "links", opencode: "links" });
  assert.deepEqual([...result.deliveryTools].sort(), ["kilo", "opencode"]);
  assert.equal(saved(w).complete, false);
  result.complete();
  assert.deepEqual(saved(w), {
    preference: "native", preferences: { kilo: "native", opencode: "native" }, resolved: { kilo: "links", opencode: "links" }, complete: true,
  });
});

test("an explicit links request overrides a saved native choice, and a saved links choice carries over", (t) => {
  const { w } = setup(t);
  save(w, { preference: "links", preferences: { codex: "native", claude: "links" }, resolved: { codex: "links", claude: "links" } });
  const result = apply(w, ["claude"], undefined);
  assert.deepEqual(result.modes, { codex: "links", claude: "links" });
  result.complete();
  assert.equal(saved(w).preference, "links");
  apply(w, ["kilo"]).complete();
  assert.equal(saved(w).preferences.kilo, "links");
  apply(w, ["kilo"], "native").complete();
  assert.equal(saved(w).preferences.kilo, "native");
});

test("a scoped run and a dry run leave the state file alone until completed", (t) => {
  const { w } = setup(t);
  apply(w, ["kilo"], "links", false, true);
  assert.equal(existsSync(stateFile(w)), false);
  const dry = new InstallerFiles(w.home, w.repo, w.state, w.data, true);
  const result = applyDeliveryPreferences(dry, w.paths, new Set<Tool>(["kilo"]));
  result.complete();
  assert.equal(existsSync(stateFile(w)), false);
});

test("hosts that read the shared skills folder are refreshed when it still holds our links", { skip: windows }, (t) => {
  const { w } = setup(t);
  const shared = legacySharedSkills(w.paths);
  put(join(w.repo, "skills", "example", "SKILL.md"), "x");
  mkdirSync(shared, { recursive: true });
  symlinkSync(join(w.repo, "skills", "example"), join(shared, "example"));
  save(w, { preference: "links", preferences: { codex: "links", claude: "links" }, resolved: { codex: "links", claude: "links" } });
  assert.deepEqual([...apply(w, ["kilo"], "links").deliveryTools].sort(), ["codex", "kilo"]);
  assert.deepEqual([...apply(w, ["kilo"], "links", false, true).deliveryTools], ["kilo"]);
  put(join(shared, "mine", "SKILL.md"), "mine");
  unlinkSync(join(shared, "example"));
  assert.deepEqual([...apply(w, ["kilo"], "links").deliveryTools], ["kilo"]);
});

test("Claude gets the native plugin installed from the install itself, or falls back to links", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w, log } = setup(t);
  assert.deepEqual(apply(w, ["claude"]).modes, { claude: "links" });
  claudeManifest(w);
  const result = apply(w, ["claude"]);
  assert.deepEqual(result.modes, { claude: "plugin" });
  assert.deepEqual(calls(w), [`claude plugin marketplace add ${w.repo}`, `claude plugin install ${core}`]);
  assert.ok(log.some((line) => line.startsWith("PENDING: review native hook trust")));
  result.complete();
  assert.deepEqual(saved(w).resolved, { claude: "plugin" });
});

test("Claude without a manifest in the install uses the repository's own origin", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  gitCheckout(w.repo, origin);
  assert.deepEqual(apply(w, ["claude"]).modes, { claude: "plugin" });
  assert.deepEqual(calls(w), [`claude plugin marketplace add ${origin}`, `claude plugin install ${core}`]);
});

test("a package folder is a native source even without a Git origin", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  put(join(w.repo, ".agentkit-package"), "");
  assert.deepEqual(apply(w, ["claude"]).modes, { claude: "plugin" });
  assert.equal(calls(w)[0], `claude plugin marketplace add ${w.repo}`);
});

test("strict native delivery and refresh stop when the plugin cannot be handled", (t) => {
  const { w } = setup(t);
  assert.throws(() => apply(w, ["claude"], "native", false, false, true), /Native Agentkit delivery could not be verified for claude/);
  save(w, { resolved: { claude: "plugin" }, preferences: { claude: "native" } });
  assert.throws(() => apply(w, ["claude"], "native", true), /Could not refresh the Agentkit plugin for claude/);
  assert.deepEqual(apply(w, ["claude"], "native", false).modes, { claude: "links" });
});

test("a refresh updates the plugin that this installer owns", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  claudeManifest(w);
  ownedClaude(w);
  save(w, { resolved: { claude: "plugin" }, preferences: { claude: "native" } });
  assert.deepEqual(apply(w, ["claude"], "native", true).modes, { claude: "plugin" });
  assert.deepEqual(calls(w), [`claude plugin update ${core} --scope user`]);
});

test("Codex follows the same native route with its own manifest and command names", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  codexManifest(w);
  assert.deepEqual(apply(w, ["codex"]).modes, { codex: "plugin" });
  assert.deepEqual(calls(w), [`codex plugin marketplace add ${w.repo}`, `codex plugin add ${core}`]);
});

test("an existing foreign plugin blocks linked delivery and an owned one is removed first", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  claudeSettings(w, { enabledPlugins: { "agentkit@other": true } });
  assert.throws(() => apply(w, ["claude"], "links"), /Disable the existing Agentkit plugin in claude before installing linked skills/);
  ownedClaude(w);
  assert.throws(() => apply(w, ["claude"], "links"), /Disable the existing Agentkit plugin in claude/);
  save(w, { resolved: { claude: "plugin" } });
  assert.deepEqual(apply(w, ["claude"], "links").modes, { claude: "links" });
  assert.deepEqual(calls(w), [`claude plugin uninstall ${core}`]);
  claudeSettings(w, { enabledPlugins: { [core]: true } });
  assert.throws(() => apply(w, ["claude"], "links"), /Disable the existing Agentkit plugin in claude/);
});

test("linked delivery stops when the owned plugin cannot be removed", (t) => {
  const { w } = setup(t);
  ownedClaude(w);
  save(w, { resolved: { claude: "plugin" } });
  withEnv(t, "AGENTKIT_FAIL", "uninstall");
  assert.throws(() => apply(w, ["claude"], "links"), /Retry the install after removing the native Agentkit plugin from claude/);
});

test("Pi is delivered as a package when the CLI can register it and as links when it cannot", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t, ["pi"]);
  assert.deepEqual(apply(w, ["pi"]).modes, { pi: "links" });
  piManifest(w);
  const settings = join(w.tools.pi, "settings.json");
  fakePath(t, w.root, { pi: `printf '{"packages":["%s"]}' "$2" > '${settings}'` });
  mkdirSync(w.tools.pi, { recursive: true });
  assert.deepEqual(apply(w, ["pi"]).modes, { pi: "plugin" });
  unlinkSync(stateFile(w));
  assert.throws(() => apply(w, ["pi"], "links"), /Disable the existing Agentkit plugin in pi/);
  save(w, { resolved: { pi: "plugin" } });
  fakePath(t, w.root, { pi: `printf '{"packages":[]}' > '${settings}'` });
  assert.deepEqual(apply(w, ["pi"], "links").modes, { pi: "links" });
  fakePath(t, w.root, {});
  piManifest(w);
  assert.throws(() => apply(w, ["pi"], "native", false, false, true), /could not be verified for Pi/);
});

test("Cursor installs its plugin from the install, or stays on links", { skip: windows && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  put(join(w.repo, ".cursor-plugin", "plugin.json"), "{}");
  gitCheckout(w.repo, origin);
  assert.deepEqual(apply(w, ["cursor"], "native", false, false, false).modes, { cursor: "links" });
  git(w.repo, "tag", "v1.0.0");
  assert.deepEqual(apply(w, ["cursor"]).modes, { cursor: "plugin" });
  assert.deepEqual(apply(w, ["cursor"]).modes, { cursor: "plugin" });
  unlinkSync(stateFile(w));
  assert.throws(() => apply(w, ["cursor"], "links"), /Disable the existing Agentkit plugin in cursor/);
  save(w, { resolved: { cursor: "plugin" } });
  assert.deepEqual(apply(w, ["cursor"], "links").modes, { cursor: "links" });
  assert.equal(existsSync(join(w.tools.cursor, "plugins", "local", "agentkit")), false);
});

test("Cursor refuses a plugin folder it does not manage, and strict mode reports a fallback", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  put(join(w.repo, ".cursor-plugin", "plugin.json"), "{}");
  gitCheckout(w.repo, origin);
  put(join(w.tools.cursor, "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"), "{}");
  assert.throws(() => apply(w, ["cursor"]), /managed outside this installer/);
  const fresh = setup(t);
  put(join(fresh.w.repo, ".cursor-plugin", "plugin.json"), "{}");
  gitCheckout(fresh.w.repo, origin);
  assert.throws(() => apply(fresh.w, ["cursor"], "native", false, false, true), /could not be verified for Cursor/);
});

test("cleaning up removes the native plugins that were installed and then the state file", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w, log } = setup(t);
  cleanDelivery(w.writer, w.paths);
  ownedClaude(w);
  codexConfig(w, core);
  save(w, { resolved: { claude: "plugin", codex: "plugin", kilo: "links" } });
  cleanDelivery(w.writer, w.paths);
  assert.deepEqual(calls(w), [`codex plugin remove ${core}`, `claude plugin uninstall ${core}`]);
  assert.ok(log.includes(`Remove native claude plugin ${core}`));
  assert.equal(existsSync(stateFile(w)), false);
});

test("cleaning up keeps the state and says what to restore when a plugin cannot be removed", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w, log } = setup(t);
  ownedClaude(w);
  save(w, { preference: "native", preferences: { claude: "native", kilo: "native" }, resolved: { claude: "plugin", kilo: "links" } });
  withEnv(t, "AGENTKIT_FAIL", "uninstall");
  assert.throws(() => cleanDelivery(w.writer, w.paths), /Could not remove the native Agentkit plugin from claude\. Retry uninstall/);
  assert.ok(log.some((line) => line.startsWith("PENDING: claude plugin removal failed")));
  assert.equal(saved(w).resolved.claude, "plugin");
  save(w, { resolved: { kilo: "plugin" } });
  assert.throws(() => cleanDelivery(w.writer, w.paths), /Could not remove the native Agentkit plugin from kilo/);
});

test("cleaning up reports a missing host CLI instead of guessing", (t) => {
  const { w, log } = setup(t, []);
  ownedClaude(w);
  save(w, { resolved: { claude: "plugin" } });
  assert.throws(() => cleanDelivery(w.writer, w.paths), /Could not remove/);
  assert.ok(log.some((line) => line.startsWith("PENDING: restore the claude CLI to PATH or disable the native agentkit plugin in")));
  codexConfig(w, core);
  save(w, { resolved: { codex: "plugin" } });
  assert.throws(() => cleanDelivery(w.writer, w.paths), /Could not remove/);
  assert.ok(log.some((line) => line.includes("config.toml")));
  claudeSettings(w, { enabledPlugins: {}, extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: w.repo } } } });
  save(w, { resolved: { claude: "plugin" } });
  cleanDelivery(w.writer, w.paths);
  assert.equal(existsSync(stateFile(w)), false);
});

test("a plugin that the host manages itself is left for the host to remove", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  claudeSettings(w, { enabledPlugins: { [core]: true }, extraKnownMarketplaces: { agentkit: { source: { source: "github", repo: "x/y" } } } });
  save(w, { resolved: { claude: "plugin" } });
  cleanDelivery(w.writer, w.paths);
  assert.deepEqual(calls(w), []);
  claudeSettings(w, { enabledPlugins: { "agentkit@other": true, [core]: true }, extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: w.repo } } } });
  save(w, { resolved: { claude: "plugin" } });
  cleanDelivery(w.writer, w.paths);
  assert.deepEqual(calls(w), [`claude plugin uninstall ${core}`]);
  claudeSettings(w, { enabledPlugins: { "agentkit@other": true }, extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: w.repo } } } });
  save(w, { resolved: { claude: "plugin" } });
  cleanDelivery(w.writer, w.paths);
});

test("a removal that throws is reported as pending and keeps the state", { skip: windows }, (t) => {
  const { w, log } = setup(t);
  put(join(w.root, "elsewhere.json"), "{}");
  mkdirSync(w.tools.claude, { recursive: true });
  symlinkSync(join(w.root, "elsewhere.json"), join(w.tools.claude, "settings.json"));
  save(w, { resolved: { claude: "plugin" } });
  assert.throws(() => cleanDelivery(w.writer, w.paths), /Could not remove the native Agentkit plugin from claude/);
  assert.ok(log.some((line) => line.startsWith("PENDING: claude plugin removal failed (Refusing to rewrite symlinked native configuration")));
});

test("a dry run of a removal reports it and changes nothing", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w, log } = setup(t);
  ownedClaude(w);
  save(w, { resolved: { claude: "plugin" } });
  const dry = new InstallerFiles(w.home, w.repo, w.state, w.data, true);
  cleanDelivery(dry, w.paths);
  assert.deepEqual(calls(w), []);
  assert.ok(log.includes(`Remove native claude plugin ${core}`));
  assert.equal(existsSync(stateFile(w)), true);
});

test("Cursor and Pi plugins are removed through their own helpers", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  const settings = join(w.tools.pi, "settings.json");
  put(settings, JSON.stringify({ packages: [w.repo] }));
  fakePath(t, w.root, { pi: `printf '{"packages":[]}' > '${settings}'` });
  save(w, { resolved: { pi: "plugin", cursor: "plugin" } });
  cleanDelivery(w.writer, w.paths);
  assert.equal(existsSync(stateFile(w)), false);
});

test("removing one tool's delivery keeps the others", (t) => {
  const { w } = setup(t);
  assert.throws(() => removeDeliveryTool(w.writer, w.paths, "claude"), /No Agentkit delivery is recorded for claude/);
  save(w, { preference: "native", preferences: { kilo: "native", codex: "native" }, resolved: { kilo: "links", codex: "links" } });
  removeDeliveryTool(w.writer, w.paths, "kilo");
  assert.deepEqual(saved(w), { preference: "native", preferences: { codex: "native" }, resolved: { codex: "links" }, complete: true });
  removeDeliveryTool(w.writer, w.paths, "codex");
  assert.equal(existsSync(stateFile(w)), false);
});

test("removing a plugin-delivered tool uninstalls the plugin and refuses a host-managed one", { skip: process.platform === "win32" && "uses POSIX shell stand-ins for the tool CLIs" }, (t) => {
  const { w } = setup(t);
  ownedClaude(w);
  save(w, { preferences: { claude: "native" }, resolved: { claude: "plugin" } });
  withEnv(t, "AGENTKIT_FAIL", "uninstall");
  assert.throws(() => removeDeliveryTool(w.writer, w.paths, "claude"), /Could not remove the native Agentkit plugin from claude/);
  withEnv(t, "AGENTKIT_FAIL", undefined);
  removeDeliveryTool(w.writer, w.paths, "claude");
  assert.deepEqual(calls(w).slice(-1), [`claude plugin uninstall ${core}`]);
  assert.equal(existsSync(stateFile(w)), false);
  claudeSettings(w, { extraKnownMarketplaces: { agentkit: { source: { source: "github", repo: "x/y" } } } });
  save(w, { resolved: { claude: "plugin" } });
  assert.throws(() => removeDeliveryTool(w.writer, w.paths, "claude"), /Open claude to remove its host-managed Agentkit plugin first/);
  save(w, { resolved: { cursor: "plugin", kilo: "links" } });
  removeDeliveryTool(w.writer, w.paths, "cursor");
  assert.deepEqual(saved(w).resolved, { kilo: "links" });
});

const modes: Delivery[] = ["plugin", "links"];
void modes;

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";
import { readInstallationInventory } from "../../hooks/telemetry/inventory.mts";

test("inventory separates saved global selections from owned per-tool evidence", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "agentkit inventory "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, "release");
  const state = join(root, "state");
  const codex = join(root, "codex");
  const claude = join(root, "claude");
  await mkdir(join(codex, "skills", "vault"), { recursive: true });
  await mkdir(claude, { recursive: true });
  await mkdir(state, { recursive: true });
  await writeFile(join(codex, "skills", "vault", ".agentkit-source"), join(repo, "features/obsidian/vault"));
  const vault = join(repo, "features", "obsidian", "vault");
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, "SKILL.md"), "current");
  await writeFile(join(codex, "skills", "vault", "SKILL.md"), "old");
  await mkdir(join(repo, "skills", "design"), { recursive: true });
  await writeFile(join(repo, "skills", "design", "SKILL.md"), "# Design");
  await symlink(join(repo, "skills", "design"), join(codex, "skills", "design"), "junction");
  await writeFile(join(state, "checkouts.json"), JSON.stringify({ desloppify: { ref: "HEAD", sha: "a".repeat(40) } }));
  await mkdir(join(repo, ".codex-plugin"), { recursive: true });
  await writeFile(join(repo, ".codex-plugin", "plugin.json"), JSON.stringify({ version: "0.26.0" }));
  await writeFile(join(state, "plugins.json"), JSON.stringify({ selected: ["obsidian", "desloppify"], offered: ["obsidian", "desloppify"] }));
  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { codex: "links" }, complete: true }));

  const inventory = readInstallationInventory({ repo, state, toolPaths: { codex, claude } });
  assert.deepEqual(inventory.globalSelection.features, ["desloppify", "obsidian"]);
  assert.equal(inventory.tools.find((tool) => tool.id === "codex")?.features[0]?.status, "drifted");
  assert.equal(inventory.tools.find((tool) => tool.id === "claude")?.features[0]?.status, "missing");
  assert.equal(inventory.tools.find((tool) => tool.id === "codex")?.delivery, "links");
  assert.deepEqual(inventory.tools.find((tool) => tool.id === "codex")?.actions, [
    { id: "repair" }, { id: "remove" }, { id: "delivery", value: "native" }, { id: "delivery", value: "links" },
  ]);
  assert.deepEqual(inventory.tools.find((tool) => tool.id === "claude")?.actions, [{ id: "install" }]);
  assert.deepEqual(inventory.tools.find((tool) => tool.id === "claude")?.hostActions, []);
  assert.equal(inventory.tools.find((tool) => tool.id === "codex")?.features[0]?.managed, true);
  assert.equal(inventory.tools.find((tool) => tool.id === "claude")?.features[0]?.managed, true);
  assert.equal(inventory.tools.find((tool) => tool.id === "crew")?.features[0]?.managed, true);
  assert.deepEqual(inventory.tools.find((tool) => tool.id === "codex")?.features.find((feature) => feature.id === "desloppify"), {
    id: "desloppify", status: "enabled", managed: false, scope: "shared",
    controlNotice: "Desloppify is a shared CLI dependency. Change it in Agentkit setup.",
  });
  assert.equal(inventory.agentkit.version, "0.26.0");
  assert.deepEqual(inventory.tools.find((tool) => tool.id === "codex")?.version, { value: "0.26.0", status: "current" });
  assert.deepEqual(inventory.cachedPlugins, [{ id: "desloppify", ref: "HEAD", revision: "a".repeat(40) }]);
  await mkdir(join(repo, "skills", "engineering"));
  await writeFile(join(repo, "skills", "engineering", "SKILL.md"), "# Engineering");
  const missingSkill = readInstallationInventory({ repo, state, toolPaths: { codex } }).tools.find((tool) => tool.id === "codex");
  assert.equal(missingSkill?.status, "drifted");
  assert.equal(missingSkill?.version, null);

  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { codex: "links" }, complete: false }));
  const interrupted = readInstallationInventory({ repo, state, toolPaths: { codex } }).tools.find((tool) => tool.id === "codex");
  assert.equal(interrupted?.enrolled, false);
  assert.equal(interrupted?.status, "incomplete");
});

test("a dashboard launched from a plugin copy locates the permanent release", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "agentkit inventory "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const release = join(root, "release");
  const plugin = join(root, "plugin");
  const codex = join(root, "codex");
  await mkdir(state, { recursive: true });
  for (const [repo, version] of [[release, "0.26.0"], [plugin, "0.25.0"]] as const) {
    await mkdir(join(repo, ".codex-plugin"), { recursive: true });
    await writeFile(join(repo, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version }));
  }
  await mkdir(join(release, "features", "obsidian", "vault"), { recursive: true });
  await mkdir(join(codex, "skills"), { recursive: true });
  await symlink(join(release, "features", "obsidian", "vault"), join(codex, "skills", "vault"), "junction");
  await writeFile(join(state, "update-schedule.json"), JSON.stringify({ repo: release }));
  const inventory = readInstallationInventory({ repo: plugin, state, toolPaths: { codex } });
  assert.equal(inventory.agentkit.version, "0.26.0");
  assert.equal(inventory.tools.find((tool) => tool.id === "codex")?.features[0]?.status, "enabled");
  await rm(join(state, "update-schedule.json"));
  await mkdir(join(release, "skills", "design"), { recursive: true });
  await writeFile(join(release, "skills", "design", "SKILL.md"), "# Design");
  await symlink(join(release, "skills", "design"), join(codex, "skills", "design"), "junction");
  assert.equal(readInstallationInventory({ repo: plugin, state, toolPaths: { codex } }).agentkit.version, "0.26.0");
});

test("Freehand inventories linked skills and per-tool Vault at its configured home", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "agentkit freehand inventory "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, "release");
  const state = join(root, "state");
  const freehand = join(root, "Freehand profile");
  const design = join(repo, "skills", "design");
  const vault = join(repo, "features", "obsidian", "vault");
  await Promise.all([design, vault, state, join(repo, ".codex-plugin"), join(freehand, "skills")]
    .map(path => mkdir(path, { recursive: true })));
  await writeFile(join(design, "SKILL.md"), "# Design");
  await writeFile(join(vault, "SKILL.md"), "# Vault");
  await writeFile(join(repo, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "0.26.0" }));
  const getFreehand = () => readInstallationInventory({ repo, state, toolPaths: { freehand } })
    .tools.find(tool => tool.id === "freehand");
  assert.equal(getFreehand()?.detected, true);
  assert.deepEqual(getFreehand()?.actions, [{ id: "install" }]);

  await symlink(design, join(freehand, "skills", "design"), "junction");
  await symlink(vault, join(freehand, "skills", "vault"), "junction");
  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { freehand: "links" }, complete: true }));
  await writeFile(join(state, "vault-profiles.json"), JSON.stringify({ tools: { freehand: true } }));
  const enrolled = getFreehand();
  assert.equal(enrolled?.status, "current");
  assert.equal(enrolled?.delivery, "links");
  assert.deepEqual(enrolled?.features.find(feature => feature.id === "obsidian"), {
    id: "obsidian", status: "enabled", managed: true, scope: "per-tool", configured: true,
  });
  assert.deepEqual(enrolled?.actions, [{ id: "repair" }, { id: "remove" }, { id: "delivery", value: "links" }]);
});

async function piFixture(t: { after: (fn: () => Promise<void>) => void }, version = "0.26.0") {
  const root = await mkdtemp(join(tmpdir(), "agentkit pi inventory "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, "release");
  const state = join(root, "state");
  const pi = join(root, "custom pi dir");
  const design = join(repo, "skills", "design");
  await Promise.all([design, state, join(repo, ".codex-plugin"), pi].map(path => mkdir(path, { recursive: true })));
  await writeFile(join(design, "SKILL.md"), "# Design");
  await writeFile(join(repo, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version }));
  const getPi = () => readInstallationInventory({ repo, state, toolPaths: { pi } }).tools.find(tool => tool.id === "pi");
  return { root, repo, state, pi, design, getPi };
}

test("Pi reports the Agentkit version for a native package registered in its profile settings", async (t) => {
  const { repo, state, pi, getPi } = await piFixture(t);
  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { pi: "plugin" }, complete: true }));
  await writeFile(join(pi, "settings.json"), JSON.stringify({ packages: ["npm:other", repo] }));
  const native = getPi();
  assert.equal(native?.delivery, "plugin");
  assert.deepEqual(native?.version, { value: "0.26.0", status: "current" });
  assert.equal(native?.status, "current");
  // A relative source resolves against the profile directory.
  await writeFile(join(pi, "settings.json"), JSON.stringify({ packages: [{ source: relative(pi, repo) }] }));
  assert.deepEqual(getPi()?.version, { value: "0.26.0", status: "current" });
});

test("Pi native package without a registration in its profile stays unknown", async (t) => {
  const { state, pi, getPi } = await piFixture(t);
  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { pi: "plugin" }, complete: true }));
  await writeFile(join(pi, "settings.json"), JSON.stringify({ packages: ["npm:other"] }));
  assert.equal(getPi()?.version, null);
  assert.equal(getPi()?.status, "unknown");
});

test("Pi reports the Agentkit version for linked skills in a custom profile", async (t) => {
  const { state, pi, design, getPi } = await piFixture(t);
  await mkdir(join(pi, "skills"), { recursive: true });
  await symlink(design, join(pi, "skills", "design"), "junction");
  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { pi: "links" }, complete: true }));
  const linked = getPi();
  assert.equal(linked?.delivery, "links");
  assert.deepEqual(linked?.version, { value: "0.26.0", status: "current" });
});

test("Crew and disabled Claude preserve distinct status with a custom install", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "agentkit inventory "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const release = join(root, "custom");
  const crew = join(root, "crew");
  const claude = join(root, "claude");
  await mkdir(join(release, "skills", "design"), { recursive: true });
  await writeFile(join(release, "skills", "design", "SKILL.md"), "# Design");
  await mkdir(join(release, ".codex-plugin"));
  await mkdir(join(claude, "plugins"), { recursive: true });
  await mkdir(crew);
  await mkdir(state);
  await writeFile(join(release, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "0.26.0" }));
  await writeFile(join(state, "delivery.json"), JSON.stringify({ resolved: { crew: "links", claude: "plugin" }, complete: true }));
  await writeFile(join(crew, "config.json"), JSON.stringify({ skills: { extra_paths: [join(release, "skills")] } }));
  await writeFile(join(claude, "settings.json"), JSON.stringify({ enabledPlugins: { "agentkit@agentkit": false } }));
  await writeFile(join(claude, "plugins", "installed_plugins.json"), JSON.stringify({
    plugins: { "agentkit@agentkit": [{ installPath: release, version: "0.26.0" }] }
  }));
  const inventory = readInstallationInventory({ repo: join(root, "cache"), state, toolPaths: { crew, claude } });
  assert.equal(inventory.agentkit.version, "0.26.0");
  assert.equal(inventory.tools.find((tool) => tool.id === "crew")?.status, "current");
  assert.equal(inventory.tools.find((tool) => tool.id === "claude")?.status, "disabled");
  assert.deepEqual(inventory.tools.find((tool) => tool.id === "claude")?.hostActions, ["Open Claude Code to manage this plugin."]);
  await rm(join(release, "skills", "design", "SKILL.md"));
  assert.equal(readInstallationInventory({ repo: release, state, toolPaths: { crew } }).tools.find((tool) => tool.id === "crew")?.status, "missing");
});

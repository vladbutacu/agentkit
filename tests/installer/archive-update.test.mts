import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { assertSuccess, installerFixture, put, putJson } from "./installer-fixture.mts";

const { archiveBackup, updateArchive } = await import(new URL(
  "../../.typescript-build/src/installer/archive-update.mjs", import.meta.url,
).href) as typeof import("../../src/installer/archive-update.mjs");

function releases(t: Parameters<typeof installerFixture>[0]) {
  const kit = installerFixture(t);
  const makeRelease = (version: string) => {
    const root = join(kit.root, version);
    put(join(root, ".agentkit-package"), "agentkit\n");
    putJson(join(root, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
    for (const file of [".node-version", "hooks/runtime/install.mjs"]) {
      put(join(root, file), readFileSync(join(kit.repo, file), "utf8"));
    }
    put(join(root, "instructions", "global.md"), "Rules for " + version);
    return root;
  };
  const old = makeRelease("1.2.0");
  const latest = makeRelease("1.2.1");
  const release = (version: string) => ({ version, digest: "fixture", size: 1 });
  const source = {
    latest: async () => release("1.2.1"),
    published: async (version: string) => release(version),
    stage: async ({ version }: { version: string }, dir: string) => {
      const root = join(dir, "agentkit");
      cpSync(version === "1.2.0" ? old : latest, root, { recursive: true });
      return root;
    },
  };
  const installed = join(kit.root, "Agentkit package");
  cpSync(old, installed, { recursive: true });
  const rules = () => readFileSync(join(installed, "instructions", "global.md"), "utf8");
  mkdirSync(kit.state, { recursive: true });
  return { ...kit, installed, rules, source };
}

test("archive upgrade keeps the path and retries host refresh without replacing the new package again", async (t) => {
  const kit = releases(t);
  let calls = 0;
  const options = { source: kit.source, validate: () => {}, refresh: () => ++calls === 1 ? 7 : 0 };
  assert.equal(await updateArchive(kit.installed, kit.state, options), 7);
  assert.equal(kit.rules(), "Rules for 1.2.1");
  assert.ok(existsSync(archiveBackup(kit.installed)));
  assert.equal(await updateArchive(kit.installed, kit.state, options), 0);
  assert.equal(calls, 2);
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
  assert.equal(await updateArchive(kit.installed, kit.state, options), 0);
  assert.equal(calls, 2);
});

test("archive upgrade preserves local edits and leaves an invalid release inactive", async (t) => {
  const kit = releases(t);
  const options = { source: kit.source, validate: () => { throw new Error("Invalid installer"); }, refresh: () => assert.fail() };
  await assert.rejects(updateArchive(kit.installed, kit.state, options), /Invalid installer/);
  assert.equal(kit.rules(), "Rules for 1.2.0");
  put(join(kit.installed, "user-notes.txt"), "Keep this");
  await assert.rejects(updateArchive(kit.installed, kit.state, { ...options, validate: () => {} }), /locally modified/i);
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(readFileSync(join(kit.installed, "user-notes.txt"), "utf8"), "Keep this");
});

test("archive recovery restores the previous package if the update stopped between renames", async (t) => {
  const kit = releases(t);
  const options = { source: kit.source, validate: () => {}, refresh: () => 7 };
  await updateArchive(kit.installed, kit.state, options);
  renameSync(kit.installed, join(kit.root, "interrupted-package"));
  assert.equal(await updateArchive(kit.installed, kit.state, { ...options, refresh: () => 0 }), 0);
  assert.equal(kit.rules(), "Rules for 1.2.1");
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
});

test("archive upgrades preserve locally changed executable permissions", { skip: process.platform === "win32" }, async (t) => {
  const kit = releases(t);
  const path = join(kit.installed, "instructions", "global.md");
  const mode = (statSync(path).mode & 0o777) ^ 0o100;
  chmodSync(path, mode);
  await assert.rejects(updateArchive(kit.installed, kit.state, {
    source: kit.source, validate: () => {}, refresh: () => assert.fail("The archive should stay in place"),
  }), /locally modified/i);
  assert.equal(statSync(path).mode & 0o777, mode);
});

test("a manual archive update can recover without an automatic schedule", async (t) => {
  const kit = releases(t);
  await updateArchive(kit.installed, kit.state, { source: kit.source, validate: () => {}, refresh: () => 7 });
  renameSync(kit.installed, join(kit.root, "interrupted-package"));
  const release = {
    tag_name: "v1.2.0", draft: false, prerelease: false, immutable: true,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", size: 1, digest: "sha256:" + "0".repeat(64) }],
  };
  const metadata = join(kit.root, "release.json");
  putJson(metadata, release);
  const preload = new URL("./archive-release-preload.mjs", import.meta.url).href;
  const entry = join(archiveBackup(kit.installed), "hooks", "runtime", "install.mjs");
  assertSuccess(spawnSync(process.execPath, ["--import", preload, entry, "--update", "--recover-archive", kit.installed], {
    cwd: kit.root, env: { ...kit.env, AGENTKIT_TEST_RELEASE_METADATA: metadata }, encoding: "utf8",
  }));
  assert.equal(kit.rules(), "Rules for 1.2.0");
  assert.equal(existsSync(archiveBackup(kit.installed)), false);
});

test("archive updates refresh native delivery, global instructions and every Codex profile", { skip: process.platform === "win32" }, async (t) => {
  const kit = installerFixture(t);
  const agents = ["blind-reviewer", "implementer", "scout"];
  const prepare = (root: string, version: string) => {
    put(join(root, ".agentkit-package"), "agentkit\n");
    putJson(join(root, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
    putJson(join(root, ".agents", "plugins", "marketplace.json"), { name: "agentkit" });
    put(join(root, "instructions", "global.md"), "Rules for " + version + "\n");
    for (const agent of agents) put(join(root, "agents", agent + ".md"), `---\nname: ${agent}\ndescription: Review work\n---\nProfile for ${version}\n`);
  };
  prepare(kit.repo, "1.2.0");
  const previous = join(kit.root, "previous release");
  const latest = join(kit.root, "latest release");
  cpSync(kit.repo, previous, { recursive: true });
  cpSync(previous, latest, { recursive: true });
  prepare(latest, "1.2.1");

  const receipt = join(kit.root, "native-refresh.json");
  writeFileSync(join(kit.root, "codex"), '#!/bin/sh\nif [ "$2" = add ]; then cp "$AGENTKIT_TEST_INSTALL/.codex-plugin/plugin.json" "$AGENTKIT_TEST_RECEIPT"; fi\n', { mode: 0o755 });
  kit.env.PATH = [kit.root, kit.env.PATH].join(delimiter);
  kit.env.AGENTKIT_TEST_INSTALL = kit.repo;
  kit.env.AGENTKIT_TEST_RECEIPT = receipt;
  assertSuccess(kit.invoke("--tools", "codex", "--plugins", "none"));
  const savedChoices = readFileSync(join(kit.state, "plugins.json"), "utf8");
  put(join(kit.codex, "config.toml"), `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "local"\nsource = ${JSON.stringify(kit.repo)}\n`);
  put(join(kit.codex, "agents", "custom.toml"), "# personal agent\n");
  const release = (version: string) => ({ version, digest: "fixture", size: 1 });
  const status = await updateArchive(kit.repo, kit.state, {
    source: {
      latest: async () => release("1.2.1"), published: async (version) => release(version),
      stage: async (asset, dir) => {
        const staged = join(dir, "agentkit");
        cpSync(asset.version === "1.2.0" ? previous : latest, staged, { recursive: true });
        return staged;
      },
    },
    validate: () => {},
    refresh() {
      const result = kit.invoke("--tools", "codex", "--refresh-native");
      assertSuccess(result);
      return result.status!;
    },
  });
  assert.equal(status, 0);
  assert.equal(JSON.parse(readFileSync(receipt, "utf8")).version, "1.2.1");
  assert.match(readFileSync(join(kit.codex, "AGENTS.md"), "utf8"), /Rules for 1\.2\.1/);
  for (const agent of agents) assert.match(readFileSync(join(kit.codex, "agents", agent + ".toml"), "utf8"), /Profile for 1\.2\.1/);
  assert.equal(readFileSync(join(kit.codex, "agents", "custom.toml"), "utf8"), "# personal agent\n");
  assert.equal(readFileSync(join(kit.state, "plugins.json"), "utf8"), savedChoices);
});

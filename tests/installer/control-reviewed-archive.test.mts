import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import { test } from "node:test";
import { archiveBackup, archiveJournal, updateArchive, type ArchiveSource } from "../../src/installer/updates/archive-update.mts";

test("the archive swap uses the reviewed version and retains its recovery state if health fails", async (t) => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit-reviewed-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = join(root, "state");
  const installed = join(root, "agentkit");
  const manifest = ".codex-plugin/plugin.json";
  const entry = "hooks/runtime/install.mjs";
  const create = (folder: string, version: string) => {
    mkdirSync(dirname(join(folder, manifest)), { recursive: true });
    mkdirSync(dirname(join(folder, entry)), { recursive: true });
    writeFileSync(join(folder, manifest), JSON.stringify({ name: "agentkit", version }));
    writeFileSync(join(folder, ".agentkit-package"), "agentkit\n");
    writeFileSync(join(folder, entry), "// Fixture.\n");
  };
  const old = join(root, "0.26.0");
  const target = join(root, "0.27.0");
  create(old, "0.26.0");
  create(target, "0.27.0");
  cpSync(old, installed, { recursive: true });
  mkdirSync(state);
  const release = (version: string) => ({ version, digest: "fixture", size: 1 });
  const sequence: string[] = [];
  const source: ArchiveSource = {
    latest: async () => { throw new Error("Unreviewed latest release was requested."); },
    published: async version => { sequence.push(`load:${version}`); return release(version); },
    stage: async ({ version }, directory) => {
      const packaged = join(directory, "agentkit");
      cpSync(version === "0.26.0" ? old : target, packaged, { recursive: true });
      return packaged;
    },
  };
  const options = {
    source,
    target: "0.27.0",
    validate: () => { sequence.push("validate"); },
    beforeApply: async () => { sequence.push("stop"); },
    refresh: () => { sequence.push("verify tools"); return 0; },
    afterRefresh: async () => { sequence.push("check health"); throw new Error("Health check failed"); },
  };
  await assert.rejects(updateArchive(installed, state, options), /Health check failed/);
  assert.equal(JSON.parse(readFileSync(join(installed, manifest), "utf8")).version, "0.27.0");
  assert.deepEqual(sequence, ["load:0.27.0", "load:0.26.0", "validate", "stop", "verify tools", "check health"]);
  assert.ok(existsSync(archiveBackup(installed)));
  assert.ok(existsSync(archiveJournal(state, installed)));
  await assert.rejects(updateArchive(installed, state, { ...options, target: "0.28.0" }), /Finish the pending/);
  assert.equal(await updateArchive(installed, state, { ...options, afterRefresh: async () => {} }), 0);
  assert.equal(existsSync(archiveBackup(installed)), false);
  assert.equal(existsSync(archiveJournal(state, installed)), false);
});

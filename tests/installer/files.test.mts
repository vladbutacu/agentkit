import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { InstallerFiles, linkOrigin } from "../../src/installer/files.mts";

test("native writes keep a recoverable backup and don't replace user-owned skills", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit installer files "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = join(home, "repo");
  const state = join(home, "state");
  const target = join(home, "settings.json");
  const links = join(home, "skills");
  const source = join(repo, "example");
  mkdirSync(source, { recursive: true });
  mkdirSync(join(links, "foreign"), { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "# Example\n");
  writeFileSync(target, '{"before":true}\n');

  new InstallerFiles(home, repo, state, join(home, "data"), true).writeJson(target, { after: true });
  assert.equal(readFileSync(target, "utf8"), '{"before":true}\n');

  const writer = new InstallerFiles(home, repo, state, join(home, "data"));
  writer.writeJson(target, { after: true });
  assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), { after: true });
  assert.equal(readFileSync(join(writer.backup, "settings.json"), "utf8"), '{"before":true}\n');
  writer.writeJson(target, { after: true });
  assert.deepEqual(readdirSync(writer.backup), ["settings.json"]);

  writer.syncLinks(links, { example: source });
  assert.equal(readFileSync(join(links, "example", "SKILL.md"), "utf8"), "# Example\n");
  assert.equal(linkOrigin(join(links, "example")), realpathSync(source));
  assert.throws(() => writer.syncLinks(links, { foreign: source }), /Refusing to replace existing content/);
  writer.syncLinks(links, {});
  assert.deepEqual(readdirSync(links), ["foreign"]);
});

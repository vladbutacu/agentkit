import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readJson } from "../../src/installer/files.mts";
import { assertSuccess, installerFixture, put, putJson, skill } from "./installer-fixture.mts";

const repository = "https://agentkit.invalid/vendor/example.git";

test("a dependency checkout uses the manifest pin, rereads it and records the resolved commit", (t) => {
  const kit = installerFixture(t);
  const upstream = join(kit.root, "vendor");
  kit.init(upstream);
  skill(join(upstream, "skills", "vendor"), "vendor");
  put(join(upstream, "version.txt"), "one\n");
  const first = kit.commit(upstream, "First version");
  kit.git(upstream, "tag", "v1");
  put(join(upstream, "version.txt"), "two\n");
  const second = kit.commit(upstream, "Second version");
  kit.git(upstream, "tag", "v2");
  kit.mirror(upstream, repository);
  const request = ["--tools", "kiro-cli", "--plugins", "example", "--delivery", "links"];
  const cache = join(kit.data, "plugins", "example");
  const record = join(kit.state, "checkouts.json");
  const linked = join(kit.home, ".kiro", "skills", "vendor");

  putJson(kit.manifest, { example: { repository, skills: "skills", ref: "v1" } });
  assertSuccess(kit.invoke(...request));
  assert.equal(readFileSync(join(cache, "version.txt"), "utf8"), "one\n");
  assert.deepEqual(readJson(record).example, { ref: "v1", sha: first });
  assert.equal(realpathSync(linked), realpathSync(join(cache, "skills", "vendor")));

  putJson(kit.manifest, { example: { repository, skills: "skills", ref: "v2" } });
  assertSuccess(kit.invoke(...request));
  assert.equal(readFileSync(join(cache, "version.txt"), "utf8"), "two\n");
  assert.deepEqual(readJson(record).example, { ref: "v2", sha: second });

  put(join(upstream, "version.txt"), "three\n");
  const latest = kit.commit(upstream, "Latest version");
  putJson(kit.manifest, { example: { repository, skills: "skills" } });
  assertSuccess(kit.invoke(...request));
  assert.equal(readFileSync(join(cache, "version.txt"), "utf8"), "three\n");
  assert.deepEqual(readJson(record).example, { ref: "HEAD", sha: latest });
  assertSuccess(kit.invoke("--tools", "kiro-cli", "--plugins", "none", "--delivery", "links"));
  assert.equal(existsSync(linked), false);
  assert.equal(existsSync(cache), true);
});

test("dependency refresh refuses local edits or an unrelated origin", (t) => {
  const kit = installerFixture(t);
  const cache = join(kit.data, "plugins", "example");
  kit.init(cache);
  const edited = join(cache, "user.txt");
  put(edited, "original\n");
  kit.commit(cache, "Local cache");
  kit.git(cache, "remote", "add", "origin", repository);
  putJson(kit.manifest, { example: { repository, skills: "skills" } });
  const args = ["--tools", "codex", "--plugins", "example", "--delivery", "links"];
  put(edited, "edited\n");
  const dirty = kit.invoke(...args);
  assert.notEqual(dirty.status, 0);
  assert.match(dirty.stderr, /Local dependency edits must be resolved first/);
  assert.equal(readFileSync(edited, "utf8"), "edited\n");
  kit.git(cache, "restore", "user.txt");
  kit.git(cache, "remote", "set-url", "origin", "https://agentkit.invalid/another.git");
  const foreign = kit.invoke(...args);
  assert.notEqual(foreign.status, 0);
  assert.match(foreign.stderr, /Checkout origin differs from manifest/);
  assert.equal(readFileSync(edited, "utf8"), "original\n");
  assert.equal(existsSync(join(kit.state, "checkouts.json")), false);
});

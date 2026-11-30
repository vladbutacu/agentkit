import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { installerFixture, put, putJson } from "./installer-fixture.mts";

test("the installer reports pending publication and cleanup failures together", (t) => {
  const kit = installerFixture(t);
  const source = join(kit.root, "release source");
  const origin = join(kit.root, "origin.git");
  const publisher = join(kit.root, "publisher");
  const preload = join(kit.root, "fail-pending-update.mjs");
  kit.init(source);
  mkdirSync(join(source, "hooks/runtime"), { recursive: true });
  for (const name of ["hooks/runtime/install.mjs", "hooks/runtime/process.mjs", "hooks/runtime/install-dependencies.json", ".node-version"]) {
    mkdirSync(join(source, name, ".."), { recursive: true });
    copyFileSync(new URL(`../../${name}`, import.meta.url), join(source, name));
  }
  put(join(source, "hooks/runtime/plugins/manifest.json"), "{}\n");
  put(join(source, "instructions/global.md"), "Shared instructions\n");
  kit.commit(source, "first release");
  kit.git(source, "tag", "v1.0.0");
  kit.git(kit.root, "clone", "--bare", source, origin);

  rmSync(kit.repo, { recursive: true, force: true });
  kit.git(kit.root, "clone", origin, kit.repo);
  kit.git(kit.repo, "checkout", "--detach", "v1.0.0");
  kit.git(kit.root, "clone", origin, publisher);
  kit.git(publisher, "config", "user.name", "Agentkit test");
  kit.git(publisher, "config", "user.email", "agentkit@example.test");
  kit.git(publisher, "config", "commit.gpgsign", "false");
  put(join(publisher, "release.txt"), "second release\n");
  kit.commit(publisher, "second release");
  kit.git(publisher, "tag", "v2.0.0");
  kit.git(publisher, "push", "origin", "main", "--tags");

  const pendingPrefix = `pending-update-${createHash("sha256").update(kit.repo).digest("hex")}`;
  const pending = join(kit.state, pendingPrefix);
  putJson(join(kit.state, "update-schedule.json"), { repo: kit.repo, enabled: true });
  putJson(join(kit.state, "delivery.json"), { complete: true, resolved: { codex: "links" } });
  const before = kit.git(kit.repo, "rev-parse", "HEAD");
  writeFileSync(preload, `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const originalRename = fs.renameSync;
const originalRemove = fs.rmSync;
fs.renameSync = (from, to) => String(from).includes(".pending-update-")
  ? (() => { throw new Error("pending publication failed token=publish-secret"); })()
  : originalRename(from, to);
fs.rmSync = (path, options) => String(path).includes(".pending-update-")
  ? (() => { throw new Error("pending cleanup failed password=cleanup-secret"); })()
  : originalRemove(path, options);
syncBuiltinESMExports();
`);

  const result = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, join(kit.repo, "hooks/runtime/install.mjs"), "--run-auto-update"], {
    cwd: kit.repo,
    encoding: "utf8",
    env: kit.env,
  });

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /Operation and cleanup failed at pending update publication/);
  assert.match(result.stderr, /pending publication failed token=\[redacted\]/);
  assert.match(result.stderr, /pending cleanup failed password=\[redacted\]/);
  assert.equal(kit.git(kit.repo, "rev-parse", "HEAD"), before);
  assert.equal(existsSync(pending), false);
  assert.ok(readdirSync(kit.state).some((name) => name.startsWith(".pending-update-")));
});

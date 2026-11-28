import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertSuccess, installerFixture } from "./installer-fixture.mts";

test("OpenCode selects the plugin key from its CLI version on a clean install", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const command = join(kit.root, "opencode");
  kit.env.PATH = kit.root;
  writeFileSync(command, "#!/bin/sh\nprintf 'v2.4.1\\n'\n");
  chmodSync(command, 0o755);
  assertSuccess(kit.invoke("--tools", "opencode", "--plugins", "none"));
  const config = JSON.parse(readFileSync(join(kit.config, "opencode", "opencode.json"), "utf8"));
  assert.ok(config.plugins.length, "OpenCode 2 uses the plural plugins key");
});

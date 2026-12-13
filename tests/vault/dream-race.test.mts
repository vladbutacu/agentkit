import assert from "node:assert/strict";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { prepare } from "../../features/obsidian/scripts/vault-dream.mts";

const KEYS = ["HOME", "XDG_STATE_HOME", "XDG_CONFIG_HOME"] as const;

test("an approval whose target appears after the existence check stays in the inbox", (t) => {
  const home = mkdtempSync(join(tmpdir(), "agentkit dream race "));
  const saved = KEYS.map((key) => [key, process.env[key]] as const);
  const check = fs.existsSync;
  t.after(() => {
    fs.existsSync = check;
    syncBuiltinESMExports();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(home, { recursive: true, force: true });
  });
  process.env.HOME = home;
  process.env.XDG_STATE_HOME = join(home, "state");
  process.env.XDG_CONFIG_HOME = join(home, "config");
  const root = join(home, "knowledge");
  const put = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  put("AGENTS.md", "# Vault rules\n");
  put(".obsidian/app.json", "{}\n");
  put("00 Inbox/Raced.md", "---\napproved: true\n---\nReady\n");
  put("10 Notes/Raced.md", "Written by someone else\n");
  // The file is there, but the existence check does not see it yet, as when another writer creates it in between.
  fs.existsSync = (path: Parameters<typeof existsSync>[0]) => String(path).endsWith(join("10 Notes", "Raced.md")) ? false : check(path);
  syncBuiltinESMExports();
  const info = prepare([]);
  fs.existsSync = check;
  syncBuiltinESMExports();
  assert.equal(readFileSync(join(info.vault, "10 Notes/Raced.md"), "utf8"), "Written by someone else\n");
  assert.ok(existsSync(join(info.vault, "00 Inbox/Raced.md")));
});

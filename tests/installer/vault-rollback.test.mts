import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { withVaultRollback } from "../../src/installer/vault-rollback.mts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "vault undo "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("a failed Vault change restores the owned projection and preference", (t) => {
  const root = fixture(t);
  const target = join(root, "vault");
  const preferences = join(root, "prefs.json");
  mkdirSync(target);
  writeFileSync(join(target, "SKILL.md"), "owned");
  writeFileSync(preferences, "before");
  assert.throws(() => withVaultRollback((undo) => {
    undo.projection(target, false, () => assert.fail("disable should keep a recovery copy"));
    undo.write(preferences, "after", () => writeFileSync(preferences, "after"));
    throw new Error("schedule failed");
  }), /schedule failed/);
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "owned");
  assert.equal(readFileSync(preferences, "utf8"), "before");
});

test("Vault rollback leaves an externally edited file intact", (t) => {
  const preferences = join(fixture(t), "prefs.json");
  writeFileSync(preferences, "before");
  assert.throws(() => withVaultRollback((undo) => {
    undo.write(preferences, "after", () => writeFileSync(preferences, "after"));
    writeFileSync(preferences, "external");
    throw new Error("schedule failed");
  }), /rollback was incomplete/);
  assert.equal(readFileSync(preferences, "utf8"), "external");
});

test("failed projection creation does not remove another writer's target", (t) => {
  const target = join(fixture(t), "vault");
  assert.throws(() => withVaultRollback((undo) => {
    undo.projection(target, true, () => {
      mkdirSync(target);
      writeFileSync(join(target, "SKILL.md"), "foreign");
      throw new Error("target was created elsewhere");
    });
  }), /target was created elsewhere/);
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "foreign");
});

test("rollback restores a registered side effect after restoring local files", (t) => {
  const settings = join(fixture(t), "settings");
  writeFileSync(settings, "before");
  let schedule = "paused";
  assert.throws(() => withVaultRollback((undo) => {
    undo.recover(() => {
      assert.equal(readFileSync(settings, "utf8"), "before");
      schedule = "active";
    });
    undo.write(settings, "after", () => writeFileSync(settings, "after"));
    throw new Error("write failed");
  }), /write failed/);
  assert.equal(schedule, "active");
});

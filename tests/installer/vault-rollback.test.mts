import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { vaultProjectionSignature, withVaultRollback } from "../../src/installer/vault-rollback.mts";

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

test("a created projection is removed on failure unless someone changed it", (t) => {
  const root = fixture(t);
  const target = join(root, "vault");
  assert.throws(() => withVaultRollback((undo) => {
    undo.projection(target, true, () => { mkdirSync(target); writeFileSync(join(target, "SKILL.md"), "mine"); });
    throw new Error("later failure");
  }), /later failure/);
  assert.equal(existsSync(target), false);
  const other = join(root, "other");
  assert.throws(() => withVaultRollback((undo) => {
    undo.projection(other, true, () => { mkdirSync(other); writeFileSync(join(other, "SKILL.md"), "mine"); });
    writeFileSync(join(other, "extra"), "edit");
    throw new Error("later failure");
  }), /rollback was incomplete/);
  assert.equal(readFileSync(join(other, "extra"), "utf8"), "edit");
});

test("projections that are already in the wanted state are left alone", (t) => {
  const root = fixture(t);
  const present = join(root, "present");
  mkdirSync(present);
  const before = vaultProjectionSignature(present);
  withVaultRollback((undo) => {
    undo.projection(present, true, () => assert.fail("already enabled"));
    undo.projection(join(root, "absent"), false, () => assert.fail("already disabled"));
  });
  assert.equal(vaultProjectionSignature(present), before);
  assert.equal(vaultProjectionSignature(join(root, "absent")), undefined);
});

test("a disabled projection comes back only when its place is still free, and the recovery copy goes on success", (t) => {
  const root = fixture(t);
  const target = join(root, "vault");
  mkdirSync(target);
  writeFileSync(join(target, "SKILL.md"), "owned");
  assert.throws(() => withVaultRollback((undo) => {
    undo.projection(target, false, () => assert.fail("kept as recovery copy"));
    mkdirSync(target);
    throw new Error("later failure");
  }), /rollback was incomplete/);
  assert.deepEqual(readdirSync(root).filter((name) => name.startsWith(".agentkit-vault-")).length, 1);
  const other = join(root, "other");
  mkdirSync(other);
  withVaultRollback((undo) => undo.projection(other, false, () => assert.fail("kept as recovery copy")));
  assert.equal(existsSync(other), false);
  assert.deepEqual(readdirSync(root).filter((name) => name.startsWith(".agentkit-vault-")).length, 1);
});

test("a disabled projection that cannot be moved keeps its place and leaves no recovery folder", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const root = fixture(t);
  const target = join(root, "vault");
  mkdirSync(target);
  chmodSync(target, 0o555);
  try {
    assert.throws(() => withVaultRollback((undo) => undo.projection(target, false, () => assert.fail("moved"))), /EACCES|EPERM/);
  } finally { chmodSync(target, 0o755); }
  assert.equal(existsSync(target), true);
  assert.deepEqual(readdirSync(root), ["vault"]);
});

test("a write that is already in place is skipped, and a file the change created is removed on failure", (t) => {
  const root = fixture(t);
  const settings = join(root, "settings");
  writeFileSync(settings, "same");
  withVaultRollback((undo) => undo.write(settings, "same", () => assert.fail("already written")));
  const created = join(root, "created");
  assert.throws(() => withVaultRollback((undo) => {
    undo.write(created, "new", () => writeFileSync(created, "new"));
    throw new Error("later failure");
  }), /later failure/);
  assert.equal(existsSync(created), false);
});

test("rollback keeps going when the file is already back to what it was, or never changed", (t) => {
  const root = fixture(t);
  const settings = join(root, "settings");
  writeFileSync(settings, "before");
  assert.throws(() => withVaultRollback((undo) => {
    undo.write(settings, "after", () => writeFileSync(settings, "after"));
    writeFileSync(settings, "before");
    throw new Error("later failure");
  }), /^Error: later failure$/);
  const missing = join(root, "missing");
  assert.throws(() => withVaultRollback((undo) => {
    undo.write(missing, "after", () => { /* the write never happened */ });
    throw new Error("later failure");
  }), /^Error: later failure$/);
  const preserved = join(root, "preserved");
  assert.throws(() => withVaultRollback((undo) => {
    undo.write(preserved, "after", () => writeFileSync(preserved, "after"));
    rmSync(preserved);
    writeFileSync(preserved, "outside");
    throw new Error("later failure");
  }), /rollback was incomplete/);
});

test("a settings file that is not a plain small file is refused", (t) => {
  const root = fixture(t);
  const folder = join(root, "folder");
  mkdirSync(folder);
  assert.throws(() => withVaultRollback((undo) => undo.write(folder, "x", () => assert.fail("refused"))), /regular file/);
  const big = join(root, "big");
  writeFileSync(big, Buffer.alloc(1024 * 1024 + 1));
  assert.throws(() => withVaultRollback((undo) => undo.write(big, "x", () => assert.fail("refused"))), /regular file/);
});

test("a restored settings file keeps its permissions", { skip: process.platform === "win32" }, (t) => {
  const root = fixture(t);
  const settings = join(root, "settings");
  writeFileSync(settings, "before", { mode: 0o600 });
  chmodSync(settings, 0o600);
  assert.throws(() => withVaultRollback((undo) => {
    undo.write(settings, "after", () => writeFileSync(settings, "after"));
    throw new Error("later failure");
  }), /later failure/);
  assert.equal(readFileSync(settings, "utf8"), "before");
  assert.equal(statSync(settings).mode & 0o777, 0o600);
});

test("the projection signature changes with content and covers nested entries", (t) => {
  const root = fixture(t);
  const folder = join(root, "tree");
  mkdirSync(join(folder, "sub"), { recursive: true });
  writeFileSync(join(folder, "sub", "a"), "1");
  const first = vaultProjectionSignature(folder);
  writeFileSync(join(folder, "sub", "a"), "22");
  assert.notEqual(vaultProjectionSignature(folder), first);
});

import { createHash } from "node:crypto";
import { chmodSync, lstatSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

function fileContents(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error("Vault settings must be a regular file.");
  return { bytes: readFileSync(path), mode: stat.mode & 0o777 };
}

export function vaultProjectionSignature(path: string): string | undefined {
  const hash = createHash("sha256");
  function visit(entry: string): boolean {
    const stat = lstatSync(entry, { throwIfNoEntry: false });
    if (!stat) return false;
    hash.update(JSON.stringify([entry, stat.dev, stat.ino, stat.mode, stat.size, stat.mtimeMs, stat.ctimeMs]));
    if (stat.isDirectory()) for (const name of readdirSync(entry).sort()) visit(join(entry, name));
    return true;
  }
  return visit(path) ? hash.digest("hex") : undefined;
}

function restoreFile(path: string, before: NonNullable<ReturnType<typeof fileContents>>) {
  const temporary = mkdtempSync(join(dirname(path), ".agentkit-vault-"));
  try {
    const staged = join(temporary, "previous");
    writeFileSync(staged, before.bytes, { flag: "wx", mode: before.mode });
    chmodSync(staged, before.mode);
    renameSync(staged, path);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

type VaultRollback = {
  recover(restore: () => void): void;
  write(path: string, expected: string, apply: () => void): void;
  projection(path: string, enabled: boolean, apply: () => void): void;
};

export function withVaultRollback<T>(operation: (rollback: VaultRollback) => T): T {
  const undo: Array<() => void> = [];
  const cleanup: Array<() => void> = [];
  const rollback: VaultRollback = {
    recover: (restore) => { undo.push(restore); },
    write(path, expected, apply) {
      const before = fileContents(path);
      if (before?.bytes.equals(Buffer.from(expected))) return;
      undo.push(() => {
        const observed = fileContents(path);
        if (!observed?.bytes.equals(Buffer.from(expected))) {
          if (before ? observed?.bytes.equals(before.bytes) : !observed) return;
          throw new Error("Vault settings changed outside Agentkit.");
        }
        if (before) restoreFile(path, before);
        else rmSync(path);
      });
      apply();
    },
    projection(path, enabled, apply) {
      const before = vaultProjectionSignature(path);
      if (enabled) {
        if (before) return;
        apply();
        const created = vaultProjectionSignature(path);
        if (created) undo.push(() => {
          if (vaultProjectionSignature(path) !== created) throw new Error("Vault projection changed outside Agentkit.");
          rmSync(path, { recursive: true });
        });
        return;
      }
      if (!before) return;
      const backup = mkdtempSync(join(dirname(path), ".agentkit-vault-"));
      const previous = join(backup, "previous");
      try { renameSync(path, previous); } catch (error) {
        rmSync(backup, { recursive: true, force: true });
        throw error;
      }
      cleanup.push(() => rmSync(backup, { recursive: true, force: true }));
      undo.push(() => {
        if (vaultProjectionSignature(path)) throw new Error("Vault projection changed outside Agentkit.");
        renameSync(previous, path);
        rmSync(backup, { recursive: true, force: true });
      });
    },
  };
  let result: T;
  try {
    result = operation(rollback);
  } catch (error) {
    const failures: unknown[] = [];
    for (const step of undo.reverse()) {
      try { step(); } catch (failure) { failures.push(failure); }
    }
    if (failures.length) throw new AggregateError([error, ...failures], "Vault change failed and rollback was incomplete.");
    throw error;
  }
  for (const clean of cleanup) clean();
  return result;
}

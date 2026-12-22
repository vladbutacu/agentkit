import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync, type Dirent } from "node:fs";
import { basename, join } from "node:path";
import { withCleanup } from "../../../hooks/runtime/value.mts";

type InheritedLease = { state: string; path: string; owner: string; child: string };
const inheritedLeaseKey = Symbol.for("agentkit.writer-lock.inherited-lease");
type GlobalWithLease = typeof globalThis & { [inheritedLeaseKey]?: InheritedLease };

export type WriterLock = { path: string; release: () => void; releaseChild: (pid: number) => void; preload: string };

function processRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    throw error;
  }
}

function removeEmptyLock(path: string, contended = false): void {
  try {
    rmdirSync(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTEMPTY" || code === "EEXIST") return;
    // Windows refuses to remove a folder another process is removing or reading. A waiting
    // writer treats that as "still held" and tries again; only the owner's release must succeed.
    if (contended && process.platform === "win32" && (code === "EPERM" || code === "EBUSY")) return;
    throw error;
  }
}

function installerLeasePreload(path: string, nonce: string, owner: string): string {
  return "data:text/javascript," + encodeURIComponent(`
    import { existsSync, rmSync, writeFileSync } from "node:fs";
    import { join, resolve } from "node:path";
    const path = ${JSON.stringify(path)};
    const state = resolve(path, "..");
    const owner = join(path, ${JSON.stringify(owner)});
    const child = join(path, process.pid + "-${nonce}");
    writeFileSync(child, "", { flag: "wx" });
    process.on("exit", () => rmSync(child, { force: true }));
    if (!existsSync(owner)) throw new Error("Agentkit writer lock owner is missing");
    const lease = { state, path, owner, child };
    Object.defineProperty(globalThis, Symbol.for("agentkit.writer-lock.inherited-lease"), { value: lease, configurable: true });
  `);
}

export function acquireWriterLock(state: string): WriterLock | undefined {
  mkdirSync(state, { recursive: true });
  const path = join(state, "update.lock");
  const candidate = mkdtempSync(join(state, ".update-lock-"));
  const nonce = basename(candidate);
  const owner = `${process.pid}-${nonce}`;
  return withCleanup(`update lock candidate at ${candidate}`, () => {
    writeFileSync(join(candidate, owner), "");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        renameSync(candidate, path);
        return {
          path,
          release: () => {
            unlinkSync(join(path, owner));
            removeEmptyLock(path);
          },
          releaseChild: pid => rmSync(join(path, `${pid}-${nonce}`), { force: true }),
          preload: installerLeasePreload(path, nonce, owner),
        };
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EEXIST" && code !== "ENOTEMPTY" && !(process.platform === "win32" && code === "EPERM")) throw error;
      }
      let previous: string[];
      try {
        previous = readdirSync(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        continue;
      }
      if (previous.some((marker) => {
        const pid = /^(\d+)-\.update-lock-[a-zA-Z0-9]+$/.exec(marker)?.[1];
        return !pid || Number(pid) < 1 || processRunning(Number(pid));
      })) return undefined;
      for (const marker of previous) rmSync(join(path, marker), { force: true });
      removeEmptyLock(path, true);
    }
    return undefined;
  }, () => rmSync(candidate, { recursive: true, force: true }));
}

// The v0.26.0 updater registered its delegated writer on disk without publishing the lease symbol.
function shippedLeasePreload(lock: string, nonce: string, owner: string): string {
  return "data:text/javascript," + encodeURIComponent(`
    import { existsSync, rmSync, writeFileSync } from "node:fs";
    import { join } from "node:path";
    const lock = ${JSON.stringify(lock)};
    const child = join(lock, process.pid + "-" + ${JSON.stringify(nonce)});
    writeFileSync(child, "", { flag: "wx" });
    process.on("exit", () => rmSync(child, { force: true }));
    if (!existsSync(join(lock, ${JSON.stringify(owner)}))) {
      throw new Error("Agentkit update lock was released before the installer started");
    }
  `);
}

function hasShippedLease(path: string): boolean {
  if (!process.argv.includes("--refresh-native") || process.ppid <= 1) return false;
  const imports = process.execArgv.filter((arg, index) =>
    process.execArgv[index - 1] === "--import" && arg.startsWith("data:text/javascript,"));
  if (imports.length === 0) return false;
  let markers: Dirent[];
  try {
    markers = readdirSync(path, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  const names = new Set(markers.filter((marker) => marker.isFile()).map((marker) => marker.name));
  const prefix = `${process.ppid}-`;
  for (const owner of names) {
    if (!owner.startsWith(prefix)) continue;
    const nonce = owner.slice(prefix.length);
    if (!/^\.update-lock-[a-zA-Z0-9]+$/.test(nonce) || !names.has(`${process.pid}-${nonce}`)) continue;
    if (imports.includes(shippedLeasePreload(path, nonce, owner))) return processRunning(process.ppid);
  }
  return false;
}

export function joinWriterLock(state: string): Pick<WriterLock, "path" | "release"> | undefined {
  const path = join(state, "update.lock");
  const lease = (globalThis as GlobalWithLease)[inheritedLeaseKey];
  const valid = lease ? lease.state === state && lease.path === path && existsSync(lease.owner) && existsSync(lease.child)
    : hasShippedLease(path);
  return valid ? { path, release: () => undefined } : undefined;
}

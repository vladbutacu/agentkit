import {
  chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync,
  symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../hooks/runtime/value.mts";

const marker = ".agentkit-source";

export type JsonObject = Record<string, unknown>;

export class InvalidJsonContentError extends Error {
  constructor(path: string, cause: unknown) {
    super(`Invalid JSON object: ${path}`, { cause });
    this.name = "InvalidJsonContentError";
  }
}

export function readJson(path: string): JsonObject {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return {};
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new InvalidJsonContentError(path, error);
  }
  if (!isRecord(value)) throw new InvalidJsonContentError(path, new TypeError("Expected a JSON object"));
  return value;
}

export function readText(path: string): string {
  return readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
}

export function isLink(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

export function present(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function resolved(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function resolvedWithMissing(path: string): string {
  let current = resolve(path);
  const missing: string[] = [];
  while (!lstatSync(current, { throwIfNoEntry: false })) {
    const parent = dirname(current);
    if (parent === current) throw new Error(`Cannot resolve path: ${path}`);
    missing.unshift(basename(current));
    current = parent;
  }
  return resolve(realpathSync(current), ...missing);
}

export function within(path: string, root: string): boolean {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}

export function filterHookGroups(groups: readonly unknown[], remove: (hook: unknown) => boolean): unknown[] {
  return groups.flatMap((group) => {
    if (!isRecord(group) || !Array.isArray(group.hooks)) return [group];
    const hooks = group.hooks.filter((hook: unknown) => !remove(hook));
    if (hooks.length === group.hooks.length) return [group];
    return hooks.length ? [{ ...group, hooks }] : [];
  });
}

export function readTargetSource(target: string): string | undefined {
  if (isLink(target)) return resolved(resolve(dirname(target), readlinkSync(target)));
  const origin = join(target, marker);
  if (statSync(origin, { throwIfNoEntry: false })?.isFile()) return resolved(readText(origin).trim());
  return undefined;
}

function removeManagedTarget(target: string): void {
  if (isLink(target)) unlinkSync(target);
  else rmSync(target, { recursive: true });
}

export function skills(root: string): Record<string, string> {
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) return {};
  return Object.fromEntries(readdirSync(root).sort().flatMap((name) => {
    const directory = join(root, name);
    return statSync(join(directory, "SKILL.md"), { throwIfNoEntry: false })?.isFile() ? [[name, directory]] : [];
  }));
}

const linkFallbackCodes = new Set(["EACCES", "EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"]);

function unavailableLink(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string" && linkFallbackCodes.has(error.code);
}

/** A failure whose message is safe and useful to show in Control. Other exceptions stay hidden there. */
export class ReportableError extends Error {}

export class ManagedTargetConflict extends ReportableError {
  constructor(target: string) { super(`Refusing to replace existing content: ${target}`); }
}

export class InstallerFiles {
  readonly backup: string;

  readonly home: string;
  readonly repo: string;
  readonly state: string;
  readonly data: string;
  readonly dryRun: boolean;

  constructor(home: string, repo: string, state: string, data: string, dryRun = false) {
    this.home = home;
    this.repo = repo;
    this.state = state;
    this.data = data;
    this.dryRun = dryRun;
    this.backup = join(state, "backups", `${new Date().toISOString().replaceAll(/[:.]/g, "-")}-${process.pid}`);
  }

  writeJson(path: string, value: JsonObject, hostRoot?: string): void {
    this.validateNativePath(path, hostRoot);
    if (!isLink(path) && existsSync(path) && isDeepStrictEqual(readJson(path), value)) return;
    this.writeText(path, JSON.stringify(value, null, 2) + "\n", hostRoot);
  }

  writeStateJson(name: string, value: JsonObject): void {
    if (this.dryRun) return;
    if (!/^[a-z][a-z0-9-]*\.json(?![\s\S])/u.test(name)) throw new Error(`Invalid installer state file: ${name}`);
    this.writeFile(join(this.state, name), JSON.stringify(value, null, 2) + "\n", false);
  }

  writeText(path: string, text: string, hostRoot?: string): void {
    this.writeFile(path, text, true, hostRoot);
  }

  validateNativePath(path: string, hostRoot?: string): void {
    this.validateNativeParent(path, hostRoot);
    if (hostRoot && isLink(path)) throw new Error(`Refusing to rewrite symlinked native configuration: ${path}`);
  }

  validateNativeParent(path: string, hostRoot?: string): void {
    if (!hostRoot) return;
    const target = resolve(path);
    const lexicalRoot = resolve(hostRoot);
    if (!within(target, lexicalRoot)) throw new Error(`Native configuration is outside its configured root: ${path}`);
    const canonicalRoot = resolvedWithMissing(lexicalRoot);
    const canonicalParent = resolvedWithMissing(dirname(target));
    if (!within(canonicalParent, canonicalRoot)) {
      throw new Error(`Native configuration parent escapes its configured root: ${path}`);
    }
  }

  private writeFile(path: string, text: string, backup: boolean, hostRoot?: string): void {
    if (backup) this.validateNativePath(path, hostRoot);
    const old = lstatSync(path, { throwIfNoEntry: false });
    const kind = backup ? "native configuration" : "installer state";
    if (old?.isSymbolicLink()) throw new Error(`Refusing to rewrite symlinked ${kind}: ${path}`);
    if (old && !old.isFile()) throw new Error(`Expected a regular ${kind} file: ${path}`);
    if (old && readText(path) === text) return;
    if (backup) console.log(`Update ${path}`);
    if (this.dryRun) return;

    if (backup && old) {
      const suffix = within(resolve(path), resolve(this.home))
        ? relative(resolve(this.home), resolve(path))
        : this.externalBackupSuffix(path, hostRoot);
      const destination = join(this.backup, suffix);
      mkdirSync(dirname(destination), { mode: 0o700, recursive: true });
      if (!existsSync(destination)) {
        copyFileSync(path, destination);
        chmodSync(destination, 0o600);
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    const temporary = mkdtempSync(join(dirname(path), ".agentkit-"));
    let operationFailure: unknown;
    let operationFailed = false;
    try {
      const pending = join(temporary, basename(path));
      writeFileSync(pending, text, { encoding: "utf8", mode: old ? old.mode & 0o777 : 0o600 });
      renameSync(pending, path);
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    try {
      rmSync(temporary, { recursive: true, force: true });
    } catch (cleanupError) {
      if (operationFailed) {
        throw new AggregateError([operationFailure, cleanupError], `Could not publish ${path} or clean its staging directory ${temporary}`);
      }
      throw new Error(`Could not clean staging directory ${temporary} after publishing ${path}`, { cause: cleanupError });
    }
    if (operationFailed) throw operationFailure;
  }

  private externalBackupSuffix(path: string, hostRoot?: string): string {
    if (!hostRoot) throw new Error(`Cannot back up native configuration outside the home: ${path}`);
    const root = resolve(hostRoot);
    const target = resolve(path);
    const suffix = relative(root, target);
    if (!within(target, root) || !suffix || isAbsolute(suffix)) {
      throw new Error(`Native configuration is outside its configured root: ${path}`);
    }
    const canonicalRoot = resolvedWithMissing(root);
    const key = createHash("sha256").update(canonicalRoot).digest("hex");
    return join("external", key, suffix);
  }

  removeFile(path: string, hostRoot?: string): void {
    this.validateNativeParent(path, hostRoot);
    console.log(`Remove ${path}`);
    if (!this.dryRun) unlinkSync(path);
  }

  owned(target: string): boolean {
    const origin = readTargetSource(target);
    return origin !== undefined && [this.repo, join(this.data, "plugins")].some((root) => within(origin, resolved(root)));
  }

  removeOwned(target: string): void {
    if (!this.owned(target)) return;
    console.log(`Remove ${target}`);
    if (!this.dryRun) removeManagedTarget(target);
  }

  syncManagedTargets(root: string, sources: Readonly<Record<string, string>>): void {
    for (const name of Object.keys(sources)) {
      const target = join(root, name);
      if (present(target) && !this.owned(target)) throw new ManagedTargetConflict(target);
    }
    const keep = new Set(Object.keys(sources));
    if (existsSync(root)) {
      for (const name of readdirSync(root).sort()) {
        const target = join(root, name);
        if (!keep.has(name)) this.removeOwned(target);
      }
    }
    for (const [name, source] of Object.entries(sources)) {
      this.syncManagedTarget(join(root, name), source);
    }
  }

  syncManagedTarget(target: string, source: string, delivery: "link" | "copy" = "link"): void {
    if (present(target) && !this.owned(target)) throw new ManagedTargetConflict(target);
    if (delivery === "link" && isLink(target) && readTargetSource(target) === resolved(source)) return;
    console.log(`${delivery === "link" ? "Link" : "Copy"} ${target}`);
    if (this.dryRun) return;
    const root = dirname(target);
    mkdirSync(root, { recursive: true });
    const temporary = mkdtempSync(join(root, ".agentkit-"));
    let removeTemporary = true;
    let operationFailure: unknown;
    let operationFailed = false;
    try {
      const pending = join(temporary, "link");
      let copy = delivery === "copy";
      if (!copy) {
        try {
          symlinkSync(resolve(source), pending, process.platform === "win32" ? "junction" : "dir");
        } catch (linkError) {
          if (!unavailableLink(linkError)) throw linkError;
          copy = true;
          console.log(`PENDING: links are unavailable here, so ${target} is a copy; rerun the installer after each update`);
          try {
            cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
            writeFileSync(join(pending, marker), `${resolved(source)}\n`, "utf8");
          } catch (copyError) {
            throw new AggregateError([linkError, copyError], `Could not link or copy managed content at ${target}`);
          }
        }
      }
      if (copy) {
        if (delivery === "copy") {
          cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
          writeFileSync(join(pending, marker), `${resolved(source)}\n`, "utf8");
        }
      }
      const previous = join(temporary, "previous");
      if (present(target)) {
        if (!this.owned(target)) throw new ManagedTargetConflict(target);
        renameSync(target, previous);
      }
      try {
        renameSync(pending, target);
      } catch (publishError) {
        try {
          if (present(previous)) renameSync(previous, target);
        } catch (restoreError) {
          removeTemporary = false;
          throw new AggregateError([publishError, restoreError],
            `Could not publish ${target} or restore its previous content. The backup remains at ${previous}`);
        }
        throw publishError;
      }
    } catch (error) {
      operationFailed = true;
      operationFailure = error;
    }
    if (removeTemporary) {
      try {
        rmSync(temporary, { recursive: true, force: true });
      } catch (cleanupError) {
        if (operationFailed) {
          throw new AggregateError([operationFailure, cleanupError], `Could not publish ${target} or clean staging directory ${temporary}`);
        }
        throw new Error(`Could not clean staging directory ${temporary} after publishing ${target}`, { cause: cleanupError });
      }
    }
    if (operationFailed) throw operationFailure;
  }
}

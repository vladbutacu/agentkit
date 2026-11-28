import {
  chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync,
  symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

const marker = ".agentkit-source";

export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readJson(path: string): JsonObject {
  if (!existsSync(path)) return {};
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(value)) throw new Error(`Expected a JSON object: ${path}`);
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

export function within(path: string, root: string): boolean {
  const suffix = relative(root, path);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`);
}

export function linkOrigin(target: string): string | undefined {
  if (isLink(target)) return resolved(resolve(dirname(target), readlinkSync(target)));
  const origin = join(target, marker);
  if (statSync(origin, { throwIfNoEntry: false })?.isFile()) return resolved(readText(origin).trim());
  return undefined;
}

function removeLink(target: string): void {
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

  writeJson(path: string, value: JsonObject): void {
    if (!isLink(path) && existsSync(path) && isDeepStrictEqual(readJson(path), value)) return;
    this.writeText(path, JSON.stringify(value, null, 2) + "\n");
  }

  writeStateJson(name: string, value: JsonObject): void {
    if (this.dryRun) return;
    if (!/^[a-z][a-z0-9-]*\.json(?![\s\S])/u.test(name)) throw new Error(`Invalid installer state file: ${name}`);
    this.writeFile(join(this.state, name), JSON.stringify(value, null, 2) + "\n", false);
  }

  writeText(path: string, text: string): void {
    this.writeFile(path, text, true);
  }

  private writeFile(path: string, text: string, backup: boolean): void {
    const old = lstatSync(path, { throwIfNoEntry: false });
    const kind = backup ? "native configuration" : "installer state";
    if (old?.isSymbolicLink()) throw new Error(`Refusing to rewrite symlinked ${kind}: ${path}`);
    if (old && !old.isFile()) throw new Error(`Expected a regular ${kind} file: ${path}`);
    if (old && readText(path) === text) return;
    if (backup) console.log(`Update ${path}`);
    if (this.dryRun) return;

    if (backup && old) {
      const suffix = relative(this.home, path);
      if (!within(path, this.home)) throw new Error(`Cannot back up native configuration outside the home: ${path}`);
      const destination = join(this.backup, suffix);
      mkdirSync(dirname(destination), { mode: 0o700, recursive: true });
      if (!existsSync(destination)) {
        copyFileSync(path, destination);
        chmodSync(destination, 0o600);
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    const temporary = mkdtempSync(join(dirname(path), ".agentkit-"));
    try {
      const pending = join(temporary, basename(path));
      writeFileSync(pending, text, { encoding: "utf8", mode: old ? old.mode & 0o777 : 0o600 });
      renameSync(pending, path);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }

  removeFile(path: string): void {
    console.log(`Remove ${path}`);
    if (!this.dryRun) unlinkSync(path);
  }

  owned(target: string): boolean {
    const origin = linkOrigin(target);
    return origin !== undefined && [this.repo, join(this.data, "plugins")].some((root) => within(origin, resolved(root)));
  }

  removeOwned(target: string): void {
    if (!this.owned(target)) return;
    console.log(`Remove ${target}`);
    if (!this.dryRun) removeLink(target);
  }

  syncLinks(root: string, sources: Readonly<Record<string, string>>): void {
    for (const name of Object.keys(sources)) {
      const target = join(root, name);
      if (present(target) && !this.owned(target)) throw new Error(`Refusing to replace existing content: ${target}`);
    }
    const keep = new Set(Object.values(sources).map(resolved));
    if (existsSync(root)) {
      for (const name of readdirSync(root).sort()) {
        const target = join(root, name);
        if (!keep.has(linkOrigin(target) ?? "")) this.removeOwned(target);
      }
    }
    for (const [name, source] of Object.entries(sources)) {
      this.syncLink(join(root, name), source);
    }
  }

  syncLink(target: string, source: string, delivery: "link" | "copy" = "link"): void {
    if (present(target) && !this.owned(target)) throw new Error(`Refusing to replace existing content: ${target}`);
    if (delivery === "link" && isLink(target) && linkOrigin(target) === resolved(source)) return;
    console.log(`${delivery === "link" ? "Link" : "Copy"} ${target}`);
    if (this.dryRun) return;
    const root = dirname(target);
    mkdirSync(root, { recursive: true });
    const temporary = mkdtempSync(join(root, ".agentkit-"));
    try {
      const pending = join(temporary, "link");
      let copy = delivery === "copy";
      if (!copy) {
        try {
          symlinkSync(resolve(source), pending, process.platform === "win32" ? "junction" : "dir");
        } catch {
          copy = true;
          console.log(`PENDING: links are unavailable here, so ${target} is a copy; rerun the installer after each update`);
        }
      }
      if (copy) {
        cpSync(source, pending, { dereference: true, recursive: true, errorOnExist: true });
        writeFileSync(join(pending, marker), `${resolved(source)}\n`, "utf8");
      }
      const previous = join(temporary, "previous");
      if (present(target)) {
        if (!this.owned(target)) throw new Error(`Refusing to replace existing content: ${target}`);
        renameSync(target, previous);
      }
      try {
        renameSync(pending, target);
      } catch (error) {
        if (present(previous)) renameSync(previous, target);
        throw error;
      }
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }
}

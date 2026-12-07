import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../../hooks/runtime/value.mts";
import { InstallerFiles } from "../files.mts";
import { installPaths, tools } from "../paths.mts";
import { compareVersions, version } from "./releases.mts";
import { syncUpdateSchedule, updateScheduleEnabled } from "./schedule.mts";
import { acquireWriterLock } from "./writer-lock.mts";

export type ControlReleaseContext = { repo: string; state: string };
export type ReleasePolicy = "manual" | "check" | "automatic";
type ReleaseNote = { version: string; markdown: string };
type ReleaseCache = {
  checkedAt: number | null;
  attemptedAt: number;
  error: string | null;
  releases: ReleaseNote[];
};
export type ControlReleases = {
  installed: string | null;
  latest: string | null;
  policy: ReleasePolicy;
  checkedAt: number | null;
  error: string | null;
  releases: ReleaseNote[];
};

const cacheFile = "control-release-cache.json";
const policyFile = "control-release-policy.json";
const checkPeriod = 60 * 60 * 1_000;
const maxNotesLength = 100_000;
const maxResponse = 2 * 1024 * 1024;
const releaseApi = "https://api.github.com/repos/VladButacu/agentkit/releases";
const knownScopes = new Set(["core", "feature:vault", "feature:obsidian", "feature:desloppify", ...tools.map(tool => `tool:${tool}`)]);
const inflight = new Map<string, Promise<ControlReleases>>();

export function readControlRecord(file: string): Record<string, unknown> {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > maxResponse) return {};
  try {
    const data: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(data) ? data : {};
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

export function writeControlRecord(file: string, value: Record<string, unknown>): void {
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error("Cannot replace non-file Control state.");
  const directory = dirname(file);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(join(directory, ".control-"));
  try {
    const temporary = join(stage, "state.json");
    writeFileSync(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600 });
    renameSync(temporary, file);
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

function readCache(state: string): ReleaseCache {
  const value = readControlRecord(join(state, cacheFile));
  return {
    checkedAt: typeof value.checkedAt === "number" && Number.isFinite(value.checkedAt) ? value.checkedAt : null,
    attemptedAt: typeof value.attemptedAt === "number" && Number.isFinite(value.attemptedAt) ? value.attemptedAt : 0,
    error: typeof value.error === "string" ? value.error : null,
    releases: Array.isArray(value.releases) ? value.releases.flatMap((item: unknown) =>
      isRecord(item) && typeof item.version === "string" && version(item.version) && typeof item.markdown === "string"
        ? [{ version: item.version, markdown: item.markdown.slice(0, maxNotesLength) }] : []) : [],
  };
}

export function controlInstalledVersion(repo: string): string | null {
  const manifest = readControlRecord(join(repo, ".codex-plugin", "plugin.json"));
  return manifest.name === "agentkit" && typeof manifest.version === "string" && version(manifest.version) ? manifest.version : null;
}

function controlPaths(context: ControlReleaseContext): ReturnType<typeof installPaths> {
  return { ...installPaths(context.repo), state: context.state };
}

export function isReleasePolicy(value: unknown): value is ReleasePolicy {
  return value === "manual" || value === "check" || value === "automatic";
}

export function getControlReleasePolicy(context: ControlReleaseContext): ReleasePolicy {
  if (updateScheduleEnabled(controlPaths(context))) return "automatic";
  const { policy } = readControlRecord(join(context.state, policyFile));
  return policy === "manual" ? "manual" : "check";
}

export function configureControlReleasePolicy(context: ControlReleaseContext, policy: ReleasePolicy): ControlReleases {
  const current = getControlReleasePolicy(context);
  if (current === policy) return readControlReleases(context);
  const lock = acquireWriterLock(context.state);
  if (!lock) throw new Error("An Agentkit change is already running. Try again after it completes.");
  try {
    const paths = controlPaths(context);
    if (policy === "automatic" || current === "automatic") {
      const files = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
      syncUpdateSchedule(files, paths, policy === "automatic");
    }
    writeControlRecord(join(context.state, policyFile), { policy });
  } finally { lock.release(); }
  return readControlReleases(context);
}

const scopeMarker = /^<!-- agentkit-scope: (.*?) -->[ \t]*$/gm;

function noteScopes(text: string): string[] {
  return text.split(",").map(value => value.trim());
}

export function validReleaseNotesScope(markdown: string): boolean {
  const starts = [...markdown.matchAll(/^<!-- agentkit-scope(?:\s|:)/gm)];
  const markers = [...markdown.matchAll(scopeMarker)];
  return starts.length === markers.length && markers.every(marker => noteScopes(marker[1]!).every(scope => knownScopes.has(scope)));
}

export function selectReleaseNotes(markdown: string, scopes: ReadonlySet<string>): string {
  const matches = [...markdown.matchAll(scopeMarker)];
  if (!matches.length || !validReleaseNotesScope(markdown)) return markdown;
  return [
    markdown.slice(0, matches[0]!.index),
    ...matches.map((match, index) => {
      const applies = noteScopes(match[1]!).some(value => value === "core" || scopes.has(value));
      return applies ? markdown.slice(match.index! + match[0].length, matches[index + 1]?.index ?? markdown.length) : "";
    }),
  ].map(block => block.trim()).filter(Boolean).join("\n\n");
}

function newer(candidate: string, current: string): boolean {
  return compareVersions(version(candidate)!, version(current)!) > 0;
}

export function readControlReleases(context: ControlReleaseContext, scopes?: ReadonlySet<string>): ControlReleases {
  const cache = readCache(context.state);
  const installed = controlInstalledVersion(context.repo);
  const releases = installed ? cache.releases.filter(release => newer(release.version, installed)) : [];
  const latest = releases[0]?.version ?? null;
  return {
    installed, latest, policy: getControlReleasePolicy(context), checkedAt: cache.checkedAt, error: cache.error,
    releases: scopes ? releases.map(release => ({ ...release, markdown: selectReleaseNotes(release.markdown, scopes) })) : releases,
  };
}

async function releasePage(response: Response): Promise<unknown[]> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("GitHub release information is unavailable.");
  }
  const stream = response.body?.getReader();
  if (!stream) throw new Error("Release information is empty.");
  const output: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const entry = await stream.read();
      if (entry.done) break;
      size += entry.value.length;
      if (size > maxResponse) {
        await stream.cancel();
        throw new Error("Release information exceeded its size limit.");
      }
      output.push(entry.value);
    }
  } finally { stream.releaseLock(); }
  const value: unknown = JSON.parse(Buffer.concat(output).toString());
  if (!Array.isArray(value)) throw new Error("Release information is invalid.");
  return value;
}

async function loadNotes(installed: string, fetcher: typeof fetch): Promise<ReleaseNote[]> {
  const notes = new Map<string, ReleaseNote>();
  const signal = AbortSignal.timeout(15_000);
  for (let page = 1; page <= 10; page++) {
    const entries = await releasePage(await fetcher(`${releaseApi}?per_page=20&page=${page}`, {
      redirect: "error", signal, headers: { Accept: "application/vnd.github+json", "User-Agent": "Agentkit" },
    }));
    let reachedInstalled = false;
    for (const raw of entries) {
      if (!isRecord(raw) || raw.immutable !== true || raw.draft !== false || raw.prerelease !== false ||
          typeof raw.tag_name !== "string" || !raw.tag_name.startsWith("v")) continue;
      const number = raw.tag_name.slice(1);
      if (!version(number)) continue;
      if (!newer(number, installed)) { reachedInstalled = true; continue; }
      const markdown = typeof raw.body === "string" ? raw.body.slice(0, maxNotesLength) : "";
      notes.set(number, { version: number, markdown });
    }
    if (entries.length < 20 || reachedInstalled) {
      const releases = [...notes.values()].sort((left, right) => compareVersions(version(right.version)!, version(left.version)!));
      if (Buffer.byteLength(JSON.stringify(releases)) + 1_024 > maxResponse) {
        throw new Error("Release history exceeded its cache limit.");
      }
      return releases;
    }
  }
  throw new Error("Release information exceeded the supported history window.");
}

export function checkControlReleases(context: ControlReleaseContext,
  { fetcher = fetch, now = Date.now(), force = false }: { fetcher?: typeof fetch; now?: number; force?: boolean } = {},
): Promise<ControlReleases> {
  const current = inflight.get(context.state);
  if (current) return current;
  const cache = readCache(context.state);
  const installed = controlInstalledVersion(context.repo);
  if (!installed || !force && cache.attemptedAt > 0 && now - cache.attemptedAt < checkPeriod) {
    return Promise.resolve(readControlReleases(context));
  }
  const request = (async () => {
    try {
      const releases = await loadNotes(installed, fetcher);
      const next = readCache(context.state);
      writeControlRecord(join(context.state, cacheFile), { ...next, releases, checkedAt: now, attemptedAt: now, error: null });
    } catch {
      const next = readCache(context.state);
      writeControlRecord(join(context.state, cacheFile), { ...next, attemptedAt: now,
        error: "Release information is unavailable. Showing the last successful check." });
    }
    return readControlReleases(context);
  })().finally(() => inflight.delete(context.state));
  inflight.set(context.state, request);
  return request;
}

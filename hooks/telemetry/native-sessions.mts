import { constants, type Dirent } from "node:fs";
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "../runtime/value.mts";
import { hash, readRetention, iterateEvents, recordedSessions } from "./store.mts";
import type { Host, TelemetryEvent } from "./contracts.mts";

export type SessionRoots = Partial<Record<"crew" | "pi", string>>;

async function* entries(directory: string, budget: { left: number }): AsyncGenerator<Dirent> {
  try {
    if (!(await lstat(directory)).isDirectory()) return;
    for await (const entry of await opendir(directory)) {
      if (--budget.left < 0) break;
      yield entry;
    }
  } catch { /* Missing and unavailable profiles contribute no sessions. */ }
}

async function metadata(path: string) {
  try {
    await using file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    if (!(await file.stat()).isFile()) return;
    const buffer = Buffer.alloc(8192);
    const { bytesRead } = await file.read(buffer);
    const end = buffer.subarray(0, bytesRead).indexOf(10);
    if (end < 0) return;
    const value: unknown = JSON.parse(buffer.toString("utf8", 0, end));
    if (isRecord(value)) return value;
  } catch { /* A partial header during an active write can be retried on refresh. */ }
}

function timestamp(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT/.test(value)) return;
  const at = Date.parse(value);
  if (at >= 0 && at <= Date.now()) return at;
}

async function scan(roots: SessionRoots, limit: number) {
  const crew = { left: limit };
  const pi = { left: limit };
  const events: TelemetryEvent[] = [];
  if (roots.crew) {
    const folder = join(roots.crew, "sessions");
    for await (const entry of entries(folder, crew)) {
      if (!entry.isFile() || !/^dashboard_chat-\d+-\d+\.jsonl$/.test(entry.name)) continue;
      const row = await metadata(join(folder, entry.name));
      if (row?._type !== "metadata") continue;
      const at = timestamp(row.created_at);
      if (at === undefined) continue;
      const session = hash("crew", entry.name);
      events.push({ host: "crew", session, at, kind: "session", phase: "start" });
      const last = timestamp(row.last_user_at);
      if (last !== undefined && last > at) events.push({ host: "crew", session, at: last, kind: "session", name: "last-user-activity" });
    }
  }
  if (roots.pi) {
    const folder = join(roots.pi, "sessions");
    const seen = new Set<string>();
    for await (const project of entries(folder, pi)) {
      if (!project.isDirectory()) continue;
      const directory = join(folder, project.name);
      for await (const entry of entries(directory, pi)) {
        if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
        const row = await metadata(join(directory, entry.name));
        if (row?.type !== "session" || typeof row.id !== "string" || !row.id || row.id.length > 512) continue;
        const at = timestamp(row.timestamp);
        const session = hash("pi", row.id);
        if (at === undefined || seen.has(session)) continue;
        seen.add(session);
        events.push({ host: "pi", session, at, kind: "session", phase: "start" });
      }
    }
  }
  return { events: events.sort((a, b) => a.at - b.at), partial: crew.left < 0 || pi.left < 0 };
}

export function nativeSessionReader(limit = 4096) {
  let cached: { key: string; at: number; scan: ReturnType<typeof scan> } | undefined;
  return async (roots: SessionRoots, stateDirectory?: string) => {
    const key = JSON.stringify(roots);
    if (!cached || cached.key !== key || Date.now() - cached.at > 10_000) {
      cached = { key, at: Date.now(), scan: scan(roots, limit) };
    }
    const result = await cached.scan;
    if (!result.events.length) return result;
    const days = readRetention(stateDirectory);
    const cutoff = days === null ? 0 : Date.now() - days * 86_400_000;
    const retained = result.events.filter(event => event.at >= cutoff);
    const ids = retained.filter(event => event.host === "pi").map(event => event.session);
    const tracked = recordedSessions("pi", ids, cutoff, stateDirectory);
    return { partial: result.partial, events: retained.filter(event => !tracked.has(event.session)) };
  };
}

// Preserve the store's chronological order without materializing its entire history.
export function* sessionEvents(native: TelemetryEvent[], filters: {
  host?: Host; session?: string; since?: number; until?: number; descending?: boolean; turnDurationsOnly?: boolean;
}, stateDirectory?: string) {
  const extra = native.filter(e => (!filters.host || e.host === filters.host) &&
    (filters.session === undefined || e.session === filters.session) &&
    e.at >= (filters.since ?? 0) && e.at < (filters.until ?? Infinity));
  if (filters.descending) extra.reverse();
  let i = 0;
  for (const event of iterateEvents(filters, stateDirectory)) {
    while (i < extra.length && (filters.descending ? extra[i]!.at > event.at : extra[i]!.at < event.at)) yield extra[i++]!;
    yield event;
  }
  yield* extra.slice(i);
}

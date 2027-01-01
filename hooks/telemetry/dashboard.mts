import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rmdir, rm, unlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { controlRoute } from "./control-routes.mts";
import { controlReleaseRoute } from "./control-release-routes.mts";
import { createDashboardSessions } from "./dashboard-session.mts";
import { controlSettingsRoute } from "./control-settings-routes.mts";
import { dashboardInstallationStateDirectory, dashboardServiceDirectory, requestServiceOpen, startServiceTransport } from "./service-transport.mts";
import { nativeSessionReader, sessionEvents, type SessionRoots } from "./native-sessions.mts";
import { sessionRoots, readInstallationInventory } from "./inventory.mts";
import { readCodexHookTrust, type CodexHookTrust } from "./codex-hooks.mts";
import { readDelegations, weeklyDelegations, recordedCodexWeeks, firstPiDelegation, delegationModels, withHistoricalNative } from "./delegation.mts";
import { readClients, readReviews, saveReview, readRetention, setRetention, iterateEvents } from "./store.mts";
import { CoverageActivity, isRecordedRead } from "./coverage.mts";
import { turnReviewRoute } from "./turn-review-routes.mts";
import { hosts, skillNames, isSessionReview, isRetentionSettings, isTelemetryHost, isTelemetryTimestamp, type ActivityBucket, type Action, type Host, type OverviewResponse, type RetentionSettings, type SessionResponse, type SessionSummary, type SkillOrigins, type TelemetryEvent } from "./contracts.mts";

const emptyHostCounts = () => Object.fromEntries(hosts.map(host => [host, 0])) as Record<Host, number>;

const day = 86_400_000;
const hour = 3_600_000;
const idleTimeout = 5 * 60_000;
const pageSize = 12;
const timelineSize = 100;
const controlLogos = ["claude-code", "codex", "codex-dark", "cursor", "freehand", "kilo-code", "kiro", "kiro-crew", "mistral", "opencode", "pi", "pi-dark"] as const;
const controlFonts = ["ibm-plex-sans-latin-400-normal", "ibm-plex-sans-latin-500-normal", "ibm-plex-sans-latin-600-normal", "ibm-plex-serif-latin-500-normal",
  "ibm-plex-serif-latin-600-normal", "ibm-plex-mono-latin-400-normal", "ibm-plex-mono-latin-500-normal"] as const;
const assets = new Map<string, readonly [string, string]>([
  ["/", ["dashboard.html", "text/html; charset=utf-8"]],
  ["/dashboard.css", ["dashboard.css", "text/css; charset=utf-8"]],
  ["/control.css", ["control.css", "text/css; charset=utf-8"]],
  ["/control-ui.js", ["control-ui.js", "text/javascript; charset=utf-8"]],
  ["/control-setup.js", ["control-setup.js", "text/javascript; charset=utf-8"]],
  ["/control-updates.js", ["control-updates.js", "text/javascript; charset=utf-8"]],
  ["/release-markdown.js", ["release-markdown.js", "text/javascript; charset=utf-8"]],
  ["/heatmap.js", ["heatmap.js", "text/javascript; charset=utf-8"]],
  ["/skill-insights.js", ["skill-insights.js", "text/javascript; charset=utf-8"]],
  ["/turn-review-ui.js", ["turn-review-ui.js", "text/javascript; charset=utf-8"]],
  ["/turn-review.mjs", ["turn-review.mjs", "text/javascript; charset=utf-8"]],
  ["/dashboard-client.js", ["dashboard-client.js", "text/javascript; charset=utf-8"]],
  ["/dashboard-start.js", ["dashboard-start.js", "text/javascript; charset=utf-8"]],
  ["/session-token.js", ["session-token.js", "text/javascript; charset=utf-8"]],
  ["/dashboard-vault.js", ["dashboard-vault.js", "text/javascript; charset=utf-8"]],
  ["/inventory-view.js", ["inventory-view.js", "text/javascript; charset=utf-8"]],
  ["/control-sheet.js", ["control-sheet.js", "text/javascript; charset=utf-8"]],
  ["/control-icons.js", ["control-icons.js", "text/javascript; charset=utf-8"]],
  ["/contracts.mjs", ["contracts.mjs", "text/javascript; charset=utf-8"]],
  ...controlLogos.map(name => [`/control-logos/${name}.svg`, [`../../assets/logos/${name}.svg`, "image/svg+xml"]] as const),
  ...controlFonts.map(name => [`/fonts/${name}.woff2`, [`fonts/${name}.woff2`, "font/woff2"]] as const),
] as const);

type Filter = { work?: string; skill?: string; host?: Host; since?: number; until?: number; page: number; bucket?: number; band?: number; sevenDayRange: boolean };
function parseFilters(params: URLSearchParams): Filter | undefined {
  const work = params.get("work") ?? undefined;
  const skill = params.get("skill") ?? undefined;
  if (skill && !skillNames.some(name => name === skill)) return;
  if (work && !["no-call", "reads-only", "no-evidence"].includes(work)) return;
  const host = params.get("host");
  if (host !== null && !isTelemetryHost(host)) return;
  const range = params.get("range") ?? "7";
  if (!["1", "7", "30", "90", "all"].includes(range)) return;
  const page = Number(params.get("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0) return;
  const bucketValue = params.get("bucket");
  const bandValue = params.get("band");
  if ((bucketValue === null) !== (bandValue === null)) return;
  if ((bucketValue !== null && !/^\d+$/.test(bucketValue)) || (bandValue !== null && !/^\d+$/.test(bandValue))) return;
  const bucket = bucketValue === null ? undefined : Number(bucketValue);
  const band = bandValue === null ? undefined : Number(bandValue);
  if ((bucket !== undefined && !isTelemetryTimestamp(bucket)) || (band !== undefined && (!Number.isSafeInteger(band) || band < 0 || band > 5))) return;
  let since = range === "all" ? undefined : (Math.floor(Date.now() / day) + 1 - Number(range)) * day;
  let until: number | undefined;
  const from = params.get("from");
  const to = params.get("to");
  if (from !== null || to !== null) {
    since = utcDate(from);
    const last = utcDate(to);
    if (since === undefined || last === undefined || since > last || last - since > 3_659 * day ||
        last > Math.floor(Date.now() / day) * day) return;
    until = last + day;
  }
  return { work, skill, host: host ?? undefined, since, until, page, bucket, band,
    sevenDayRange: until !== undefined && since !== undefined ? until - since <= 7 * day : range === "7" };
}

function utcDate(value: string | null): number | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const timestamp = Date.parse(value);
  if (isTelemetryTimestamp(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value) return timestamp;
}

function referenceCatalog(): string[] {
  return skillNames.flatMap(skill => {
    const base = skill === "vault" ? "../../features/obsidian/vault/" : `../../skills/${skill}/`;
    const directory = fileURLToPath(new URL(base + "references/", import.meta.url));
    try {
      return readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
        .map(entry => `${skill}/${relative(directory, join(entry.parentPath, entry.name))
          .replaceAll("\\", "/").slice(0, -3)}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }).sort();
}

function actionFor(event: TelemetryEvent): string | undefined {
  if (!event.name || event.name === "other") return;
  if (event.kind === "skill" || event.kind === "skill-access" || event.kind === "command") return event.name;
  if (event.kind === "subagent" && event.phase === "start") return event.name;
}

function summarize(events: Iterable<TelemetryEvent>, filter: Filter, reviews: ReturnType<typeof readReviews>, catalog: string[], boundary: (scopes: ReturnType<CoverageActivity["boundaryScopes"]>) => Iterable<TelemetryEvent>): Omit<OverviewResponse, "availableClients"> | undefined {
  const coverageActivity = new CoverageActivity(filter.since, filter.until, filter.skill);
  const counts = { sessions: 0, skills: 0, commands: 0, subagents: 0 };
  const skillOrigins: SkillOrigins = { manual: 0, agent: 0, unknown: 0 };
  const performance = { turns: 0, medianTurnMs: null as number | null, timedTurns: 0, tools: 0,
    failures: 0, knownToolOutcomes: 0, tokens: 0 as number | null, tokenSamples: 0 };
  const sessions = new Map<string, SessionSummary & { lastBucket?: ActivityBucket; lastCallBucket?: ActivityBucket }>();
  const matchingSkillSessions = new Set<string>();
  const referenceCounts = new Map(catalog.filter(id => !filter.skill || id.startsWith(filter.skill + "/")).map(id => [id, 0]));
  const subagentCounts = new Map<string, number>();
  const sessionVersions = new Map<string, string>();
  const canCount = (id: string) => !filter.skill || id === filter.skill;
  const entries = (map: Map<string, number>) => [...map].map(([id, count]) => ({ id, count }));
  const sessionDurations = new Map<string, number[]>();
  const actions = new Map<string, Action>();
  const durations: number[] = [];
  const today = filter.until === undefined ? Math.floor(Date.now() / day) * day : filter.until - day;
  type Chart = {
    start: number; intervalDays: number; seriesIntervalMs: number; heatmapIntervalMs: number;
    series: ActivityBucket[]; heatmap: OverviewResponse["heatmap"];
  };
  function chartRange(first: number): Chart {
    const initial = Math.min(today, filter.since ?? Math.floor(first / day) * day);
    const days = (today - initial) / day + 1;
    const intervalDays = Math.ceil(days / 30);
    // A single day reads better hour by hour, up to the current hour.
    const hourly = days === 1;
    const seriesIntervalMs = hourly ? hour : intervalDays * day;
    const seriesEnd = hourly ? Math.min(today + day - hour, Math.floor(Date.now() / hour) * hour) : today;
    const heatmapIntervalMs = hourly ? hour : filter.sevenDayRange ? 6 * 60 * 60_000 : intervalDays * day;
    const series: Chart["series"] = [];
    const heatmap: Chart["heatmap"] = [];
    for (let at = initial; at <= seriesEnd; at += seriesIntervalMs) series.push({ at, count: 0, sessions: 0, invokingSessions: 0, calls: 0, reads: 0, hostSessions: emptyHostCounts(), routeStarts: 0, routed: 0 });
    for (let at = initial; at < today + day; at += heatmapIntervalMs) {
      heatmap.push({ at, bands: [0, 0, 0, 0, 0, 0] });
    }
    return { start: initial, intervalDays, seriesIntervalMs, heatmapIntervalMs, series, heatmap };
  }
  let chart = filter.since === undefined ? undefined : chartRange(filter.since);
  const matchingSessions = filter.bucket === undefined ? undefined : new Set<string>();

  function chartIndex(at: number): number {
    return Math.floor((at - chart!.start) / chart!.seriesIntervalMs);
  }

  function heatmapIndex(at: number): number {
    return Math.floor((at - chart!.start) / chart!.heatmapIntervalMs);
  }

  function durationBand(durationMs: number): 0 | 1 | 2 | 3 | 4 | 5 {
    if (durationMs < 15_000) return 0;
    if (durationMs < 30_000) return 1;
    if (durationMs < 60_000) return 2;
    if (durationMs < 120_000) return 3;
    if (durationMs < 300_000) return 4;
    return 5;
  }

  for (const event of events) {
    coverageActivity.add(event);
    chart ??= chartRange(event.at);
    const sessionKey = `${event.host}:${event.session}`;
    let session = sessions.get(sessionKey);
    if (!session) {
      session = { calls: 0, reads: 0, tools: 0, host: event.host, session: event.session, first: event.at, last: event.at, turns: 0, actions: 0, medianTurnMs: null };
      sessions.set(sessionKey, session);
    }
    session.last = event.at;

    const bucket = chart.series[chartIndex(event.at)];
    const skillActivity = (event.kind === "reference-read" || event.kind === "subagent-reference")
      ? event.name?.split("/", 1)[0] : event.kind === "skill" || event.kind === "skill-access" ? event.name : undefined;
    if (filter.skill && skillActivity === filter.skill) matchingSkillSessions.add(sessionKey);
    if (bucket && (!filter.skill || skillActivity === filter.skill) && session.lastBucket !== bucket) {
      bucket.sessions++;
      bucket.hostSessions[event.host]++;
      session.lastBucket = bucket;
    }
    if (event.kind === "plugin-version" && event.name) sessionVersions.set(sessionKey, event.name);
    if (event.kind === "reference-read" && isRecordedRead(event) && event.name && skillActivity && canCount(skillActivity)) {
      referenceCounts.set(event.name, (referenceCounts.get(event.name) ?? 0) + 1);
    }
    if (event.kind === "subagent-reference" && event.name && skillActivity && canCount(skillActivity)) {
      const agent = event.name.slice(skillActivity.length + 1);
      subagentCounts.set(agent, (subagentCounts.get(agent) ?? 0) + 1);
    }
    if (event.kind === "skill-access" && event.name && canCount(event.name)) {
      session.reads++;
      if (bucket) bucket.reads++;
    }
    if (event.kind === "tool" && event.phase === "end") session.tools++;
    if (event.kind === "skill" && event.name && canCount(event.name)) {
      session.calls++;
      if (bucket) {
        bucket.calls++;
        if (session.lastCallBucket !== bucket) {
          bucket.invokingSessions++;
          session.lastCallBucket = bucket;
        }
      }
      counts.skills++;
      skillOrigins[event.origin ?? "unknown"]++;
    }
    if (event.kind === "command") counts.commands++;
    if (event.kind === "subagent" && event.phase === "start") counts.subagents++;

    const actionName = actionFor(event);
    if (actionName && (!skillActivity || canCount(skillActivity))) {
      const key = `${event.kind}:${actionName}`;
      const action: Action = actions.get(key) ?? { kind: event.kind, name: actionName, count: 0 };
      action.count++;
      if (event.kind === "skill") {
        action.origins ??= { manual: 0, agent: 0, unknown: 0 };
        action.origins[event.origin ?? "unknown"]++;
      }
      actions.set(key, action);
      session.actions++;
      if (bucket) bucket.count++;
    }

    if (event.kind === "turn" && event.phase === "end") {
      session.turns++;
      performance.turns++;
      if (event.durationMs !== undefined) {
        durations.push(event.durationMs);
        const timedTurns = sessionDurations.get(sessionKey) ?? [];
        timedTurns.push(event.durationMs);
        sessionDurations.set(sessionKey, timedTurns);
        const index = heatmapIndex(event.at);
        const chartBucket = chart.heatmap[index];
        if (chartBucket) {
          const band = durationBand(event.durationMs);
          chartBucket.bands[band]++;
          if (filter.bucket === chartBucket.at && filter.band === band) matchingSessions?.add(sessionKey);
        }
      }
      if (event.tokens !== undefined) {
        if (performance.tokens !== null) {
          const total = performance.tokens + event.tokens;
          performance.tokens = Number.isSafeInteger(total) ? total : null;
        }
        performance.tokenSamples++;
      }
    }
    if (event.kind === "tool" && event.phase === "end") {
      performance.tools++;
      if (event.outcome !== undefined) performance.knownToolOutcomes++;
      if (event.outcome === "failure") performance.failures++;
    }
  }
  counts.sessions = filter.skill ? matchingSkillSessions.size : sessions.size;
  durations.sort((a, b) => a - b);
  performance.timedTurns = durations.length;
  const lower = durations[Math.floor((durations.length - 1) / 2)];
  const upper = durations[Math.floor(durations.length / 2)];
  if (lower !== undefined && upper !== undefined) performance.medianTurnMs = (lower + upper) / 2;
  const recent = [...sessions.entries()].filter(([key]) => !filter.skill || matchingSkillSessions.has(key)).map(([,session]) => session).sort((a, b) => b.last - a.last);
  if (filter.bucket !== undefined && !chart?.heatmap.some(({ at }) => at === filter.bucket)) return;
  const workEvidence = { readsOnly: 0, noEvidence: 0 };
  const assessments = { reviewed: 0, expected: {} as Record<string, number>, unnecessary: 0, unobservable: 0, uncertain: 0 };
  const visibleSessions = recent.filter(session => {
    const eligible = !session.calls && (session.turns > 0 || session.tools > 0 || session.actions > session.reads);
    if (eligible) {
      workEvidence[session.reads ? "readsOnly" : "noEvidence"]++;
      const review = reviews.get(`${session.host}:${session.session}`);
      if (review) {
        session.review = review;
        assessments.reviewed++;
        if (review.reason === "skill-expected" && review.skill) assessments.expected[review.skill] = (assessments.expected[review.skill] ?? 0) + 1;
        else if (review.reason !== "skill-expected") assessments[review.reason]++;
      }
    }
    if (filter.work && (!eligible || (filter.work === "reads-only" && !session.reads) || (filter.work === "no-evidence" && session.reads))) return false;
    return !matchingSessions || matchingSessions.has(`${session.host}:${session.session}`);
  });
  const pageCount = Math.ceil(visibleSessions.length / pageSize);
  const page = Math.min(filter.page, Math.max(0, pageCount - 1));
  const selectedSessions = visibleSessions.slice(page * pageSize, (page + 1) * pageSize)
    .map(({ lastBucket, lastCallBucket, ...session }) => session);
  for (const session of selectedSessions) {
    const timedTurns = sessionDurations.get(`${session.host}:${session.session}`);
    if (!timedTurns?.length) continue;
    timedTurns.sort((a, b) => a - b);
    const lower = timedTurns[Math.floor((timedTurns.length - 1) / 2)];
    const upper = timedTurns[Math.floor(timedTurns.length / 2)];
    if (lower !== undefined && upper !== undefined) session.medianTurnMs = (lower + upper) / 2;
  }
  const reportsAgentSelections = filter.host !== "cursor" && filter.host !== "crew";
  const versions = new Map<string, number>();
  for (const [key, version] of sessionVersions) {
    if (!filter.skill || matchingSkillSessions.has(key)) versions.set(version, (versions.get(version) ?? 0) + 1);
  }
  const sessionHosts = emptyHostCounts();
  for (const session of recent) sessionHosts[session.host]++;
  const scopes = coverageActivity.boundaryScopes();
  if (scopes.length) for (const e of boundary(scopes)) coverageActivity.add(e);
  const coverage = coverageActivity.finish(at => {
    return chart!.series[chartIndex(at)];
  });
  const routing = coverage.skills.filter(item => item.historical.total > 0).map(({ id, historical }) =>
    ({ skill: id, invocations: historical.total, followed: historical.matched }));
  return { sessionHosts, coverage, routing, references: entries(referenceCounts),
    subagentReads: entries(subagentCounts), versions: entries(versions), invokingSessions: recent.filter(session => session.calls > 0).length,
    assessments, workEvidence, counts, skillOrigins, reportsAgentSelections, performance, series: chart?.series ?? [], heatmap: chart?.heatmap ?? [],
    heatmapIntervalMs: chart?.heatmapIntervalMs ?? day, intervalDays: chart?.intervalDays ?? 1, seriesIntervalMs: chart?.seriesIntervalMs ?? day,
    page, pageSize, hasOlder: page < pageCount - 1, hasNewer: page > 0, sessions: selectedSessions,
    actions: [...actions.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

function timelinePage(events: Iterable<TelemetryEvent>, requestedPage: number) {
  const offset = requestedPage * timelineSize;
  const visible: TelemetryEvent[] = [];
  const oldest: TelemetryEvent[] = [];
  let seen = 0;
  for (const event of events) {
    if (event.kind === "subagent-reference") continue;
    if (event.phase === "start" && event.kind !== "session" && event.kind !== "subagent") continue;
    if (seen >= offset && visible.length < timelineSize) visible.push(event);
    if (oldest.length < timelineSize) oldest.push(event);
    else oldest[seen % timelineSize] = event;
    seen++;
  }
  if (!seen) return undefined;
  const pageCount = Math.ceil(seen / timelineSize);
  const page = Math.min(requestedPage, pageCount - 1);
  const start = seen % timelineSize;
  const oldestPage = start ? [...oldest.slice(start), ...oldest.slice(0, start)] : oldest;
  const selected = page === requestedPage ? visible : oldestPage.slice(-Math.min(timelineSize, seen - page * timelineSize));
  return {
    events: selected.reverse(), page, pageSize: timelineSize,
    hasOlder: page < pageCount - 1, hasNewer: page > 0,
  };
}

async function readRequestBody(request: IncomingMessage, limit = 128): Promise<unknown> {
  const contentType = request.headers["content-type"];
  if (!contentType || !/^application\/json(?:\s*;|\s*$)/i.test(contentType)) return;
  let body = "";
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    body += chunk;
    bytes += Buffer.byteLength(chunk);
    if (bytes > limit) {
      request.resume();
      return;
    }
  }
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return;
  }
  return data;
}

function json<T>(response: ServerResponse, status: number, value: T) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

export async function startDashboard({ sessionRoots: roots, stateDirectory, installationStateDirectory, rememberedBrowserDirectory = installationStateDirectory, background = false, persistent = false, preferredPort = 43761, idleTimeoutMs = idleTimeout, now = Date.now, codexHookTrust = readCodexHookTrust, serviceOperations }: {
  sessionRoots?: SessionRoots; stateDirectory?: string; installationStateDirectory?: string; rememberedBrowserDirectory?: string; background?: boolean; persistent?: boolean; preferredPort?: number; idleTimeoutMs?: number; now?: () => number;
  codexHookTrust?: () => Promise<CodexHookTrust>; serviceOperations?: Parameters<typeof controlSettingsRoute>[6];
} = {}) {
  const readNative = nativeSessionReader();
  const sourceState = installationStateDirectory ?? stateDirectory;
  const catalog = referenceCatalog();
  const sessions = createDashboardSessions(persistent, rememberedBrowserDirectory, now);
  let origin = "";
  let idle: NodeJS.Timeout | undefined;
  let host = "";
  // One Codex app-server probe at a time, reused briefly so page loads and tab switches do not each start Codex.
  let hookTrust: { at: number; value: Promise<CodexHookTrust> } | undefined;
  function readHookTrust(fresh: boolean): Promise<CodexHookTrust> {
    if (!hookTrust || (fresh && now() - hookTrust.at > 2_000) || now() - hookTrust.at > 30_000) {
      hookTrust = { at: now(), value: codexHookTrust().catch((): CodexHookTrust => ({ status: "unknown" })) };
    }
    return hookTrust.value;
  }

  function resetIdle() {
    if (!background || persistent) return;
    if (idle) idle.refresh();
    else idle = setTimeout(() => server.close(), idleTimeoutMs).unref();
  }

  async function route(request: IncomingMessage, response: ServerResponse) {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy",
      "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
    if (request.headers.host !== host || (request.headers.origin && request.headers.origin !== origin)) {
      return json(response, 403, { error: "This request must come from the local dashboard." });
    }

    const location = new URL(request.url!, origin);
    const path = location.pathname;
    const get = request.method === "GET";
    const asset = get ? assets.get(path) : undefined;
    if (asset) {
      const [file, mime] = asset;
      const body = await readFile(new URL(file, import.meta.url));
      response.writeHead(200, { "Content-Type": mime });
      return response.end(body);
    }

    const session = await sessions.authorize(request, path, origin, readRequestBody);
    if (session) return json(response, session.status, session.body);
    resetIdle();

    const reviewRoute = await turnReviewRoute(request, location, origin, readRequestBody, catalog, stateDirectory);
    if (reviewRoute) return json(response, reviewRoute.status, reviewRoute.body);
    const control = await controlRoute(request, path, origin, readRequestBody, installationStateDirectory);
    if (control) return json(response, control.status, control.body);
    const settings = await controlSettingsRoute(request, path, origin, readRequestBody, installationStateDirectory,
      run => { response.once("finish", run); }, serviceOperations);
    if (settings) return json(response, settings.status, settings.body);
    const release = await controlReleaseRoute(request, path, origin, readRequestBody, installationStateDirectory);
    if (release) {
      if (release.afterResponse) response.once("finish", release.afterResponse);
      return json(response, release.status, release.body);
    }
    if (get && path === "/api/settings") {
      return json<RetentionSettings>(response, 200, { retentionDays: readRetention(stateDirectory) });
    }
    if (get && path === "/api/inventory") {
      return json(response, 200, readInstallationInventory({ state: installationStateDirectory, telemetry: stateDirectory }));
    }
    if (get && path === "/api/codex-hooks") {
      return json<CodexHookTrust>(response, 200, await readHookTrust(location.searchParams.has("fresh")));
    }
    if (request.method === "PUT" && path === "/api/settings") {
      const settings = await readRequestBody(request);
      if (!isRetentionSettings(settings)) return json(response, 400, { error: "Choose an indefinite or whole-day retention limit." });
      setRetention(settings.retentionDays, stateDirectory);
      return json(response, 200, settings);
    }
    if (request.method === "PUT" && path === "/api/review") {
      const session = location.searchParams.get("session");
      const source = location.searchParams.get("host");
      const review = await readRequestBody(request);
      if (!isTelemetryHost(source) || !session || !isSessionReview(review)) return json(response, 400, { error: "Choose a session and a valid assessment." });
      if (!saveReview(source, session, review, stateDirectory)) return json(response, 404, { error: "This session is no longer retained." });
      return json(response, 200, review);
    }
    if (get && (path === "/api/overview" || path === "/api/session")) {
      const filter = parseFilters(location.searchParams);
      if (!filter) return json(response, 400, { error: "Choose a valid time range and host." });
      const { host: selectedHost, since, until } = filter;
      const { events: native, partial } = await readNative(sessionRoots(sourceState, roots), stateDirectory);
      if (path === "/api/overview") {
        const overview = summarize(sessionEvents(native, { host: selectedHost, since, until, turnDurationsOnly: true }, stateDirectory), filter, readReviews(stateDirectory), catalog,
          scopes => iterateEvents({ turns: scopes, until: since }, stateDirectory));
        if (!overview) return json(response, 400, { error: "Choose a valid chart bucket and duration band." });
        const hosts = selectedHost === "codex" ? ["codex", "pi"] as const : selectedHost ? [selectedHost] : undefined;
        const runs = readDelegations({ since, until, hosts }, stateDirectory);
        const showPi = !selectedHost || selectedHost === "pi" || selectedHost === "codex";
        const firstPi = showPi ? firstPiDelegation(stateDirectory) : undefined;
        const retention = firstPi === undefined ? null : readRetention(stateDirectory);
        const start = retention === null ? since : Math.max(since ?? 0, Date.now() - retention * day);
        const delegationWeeks = !showPi ? undefined : firstPi === undefined ? [] :
          weeklyDelegations(runs, recordedCodexWeeks({ since, until }, stateDirectory), firstPi, { since: start, until });
        const models = delegationModels(withHistoricalNative(runs, { since, until, host: selectedHost }, stateDirectory));
        return json<OverviewResponse>(response, 200, { ...overview, delegationWeeks, delegationModels: models, partialHistory: partial, availableClients: [...new Set([...readClients(stateDirectory), ...native.map(event => event.host)])].sort() });
      }

      const session = location.searchParams.get("session");
      if (!selectedHost || session === null) {
        return json(response, 400, { error: "Choose a session to view." });
      }
      const page = timelinePage(sessionEvents(native, { host: selectedHost, session, since, until, descending: true }, stateDirectory), filter.page);
      if (!page) return json(response, 404, { error: "This session has no activity in the selected range." });
      const events = page.events.map(({ at, kind, name, phase, origin, outcome, durationMs, tokens,
        turnKey, actorKey, role, attribution, readEvidence, pluginVersion }) =>
        ({ at, kind, name, phase, origin, outcome, durationMs, tokens, turnKey, actorKey, role, attribution, readEvidence, pluginVersion }));
      return json<SessionResponse>(response, 200, { ...page, events });
    }
    return json(response, 404, { error: "This page could not be found." });
  }

  const server = createServer({ requestTimeout: 5_000 }, (request, response) => {
    void route(request, response).catch(() => {
      if (response.headersSent) response.end();
      else json(response, 500, { error: "Could not read or update the local telemetry store." });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(persistent ? preferredPort : 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  }).catch(async error => {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
  });
  const address = server.address();
  // A TCP listener always reports an address object; the check narrows the type.
  /* node:coverage ignore next */
  if (!address || typeof address === "string") throw new Error("Dashboard could not bind to loopback.");
  host = `127.0.0.1:${address.port}`;
  origin = `http://${host}`;
  resetIdle();
  server.once("close", () => clearTimeout(idle));
  return {
    url: `${origin}/#${sessions.launchFragment()}`,
    createLaunchCredential: sessions.createLaunchCredential,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => {
      if (error) reject(error);
      else resolve();
    })),
  };
}

export function browserCommand(platform: NodeJS.Platform, url: string): [string, ...string[]] {
  return platform === "win32"
    ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
    : [platform === "darwin" ? "open" : "xdg-open", url];
}

const handoffTtlMs = 5 * 60_000;
const handoffPrefix = "agentkit-dashboard-launch-";
const handoffMarker = "<!-- Agentkit dashboard launch handoff -->";

function browserTempDirectory(): string {
  return process.platform === "win32"
    ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Temp")
    : tmpdir();
}

function isDashboardLaunchUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && url.hostname === "127.0.0.1" && Number(url.port) > 0 && url.pathname === "/" && ["", "?view=analytics", "?view=overview"].includes(url.search) &&
      !url.username && !url.password && /^#(?:launch-)?[a-f0-9]{64}$/.test(url.hash);
  } catch { return false; }
}

export async function cleanupExpiredDashboardHandoffs(directory = browserTempDirectory()): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  });
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(handoffPrefix)) continue;
    const path = join(directory, entry.name);
    const info = await lstat(path).catch(() => undefined);
    if (!info?.isDirectory() || info.isSymbolicLink() ||
        (process.platform !== "win32" && (info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700)) ||
        now - info.mtimeMs < handoffTtlMs) continue;
    const page = join(path, "index.html");
    const pageInfo = await lstat(page).catch(() => undefined);
    if (!pageInfo?.isFile() || pageInfo.isSymbolicLink() ||
        (process.platform !== "win32" && (pageInfo.uid !== process.getuid?.() || (pageInfo.mode & 0o777) !== 0o600))) continue;
    const contents = await readFile(page, "utf8").catch(() => "");
    if (!contents.startsWith(handoffMarker)) continue;
    await unlink(page);
    await rmdir(path).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY" && (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    });
  }
}

export async function createDashboardBrowserHandoff(value: string, directory = browserTempDirectory()): Promise<{ url: string; cleanup: () => Promise<void> }> {
  if (!isDashboardLaunchUrl(value)) throw new Error("Dashboard launch address is invalid.");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await cleanupExpiredDashboardHandoffs(directory);
  const handoffDirectory = await mkdtemp(join(directory, handoffPrefix));
  const page = join(handoffDirectory, "index.html");
  try {
    if (process.platform !== "win32") await chmod(handoffDirectory, 0o700);
    const destination = JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");
    await writeFile(page, `${handoffMarker}\n<!doctype html><meta charset="utf-8"><script>location.replace(${destination})</script>`, { mode: 0o600 });
    if (process.platform !== "win32") await chmod(page, 0o600);
    const cleanup = async () => {
      await unlink(page).catch(error => { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; });
      await rmdir(handoffDirectory).catch(error => { if ((error as NodeJS.ErrnoException).code !== "ENOENT" && (error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error; });
    };
    const timer = setTimeout(() => { void cleanup().catch(() => undefined); }, handoffTtlMs).unref();
    return { url: pathToFileURL(page).href, cleanup: async () => { clearTimeout(timer); await cleanup(); } };
  } catch (error) {
    await rm(page, { force: true });
    await rmdir(handoffDirectory).catch(() => undefined);
    throw error;
  }
}

async function openBrowser(url: string) {
  const handoff = await createDashboardBrowserHandoff(url);
  try {
    const [command, ...args] = browserCommand(process.platform, handoff.url);
    const browser = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
    await new Promise<void>((resolve, reject) => {
      // A browser helper can stay open while the browser itself runs.
      const pending = setTimeout(resolve, 750);
      browser.once("error", (error) => { clearTimeout(pending); reject(error); });
      browser.once("exit", (code) => {
        clearTimeout(pending);
        if (code === 0) resolve();
        else reject(new Error("Could not open the dashboard in the browser."));
      });
    });
    browser.unref();
  } catch (error) {
    await handoff.cleanup();
    throw error;
  }
}

function localUrl(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    function fail(message: string) {
      clearTimeout(timeout);
      reject(new Error(message));
    }
    const timeout = setTimeout(() => fail("The dashboard did not start in time."), 5_000);
    child.once("message", (message) => {
      if (typeof message !== "string" || !/^http:\/\/127\.0\.0\.1:\d+\/#\w{64}$/.test(message)) {
        fail("The dashboard returned an invalid address.");
        return;
      }
      clearTimeout(timeout);
      resolve(message);
    });
    child.once("error", (error) => { clearTimeout(timeout); reject(error); });
    child.once("exit", () => fail("The dashboard could not start."));
    child.once("disconnect", () => fail("The dashboard closed its connection before returning an address."));
  });
}

export function dashboardMode(args: readonly string[], hasIpc: boolean): "status" | "open" | "open-control" | "service" | "background" | "foreground" {
  if (args.length === 0) return "foreground";
  if (args.length === 1 && args[0] === "--status") return "status";
  if (args.length === 1 && args[0] === "--open") return "open";
  if (args.length === 1 && args[0] === "--open-control") return "open-control";
  if (args.length === 1 && args[0] === "--service") return "service";
  if (args.length === 1 && args[0] === "--background" && hasIpc) return "background";
  throw new Error("usage: dashboard.mjs [--status | --open | --open-control | --service]");
}

export async function startDashboardService(stateDirectory = dashboardServiceDirectory(), preferredPort = 43761,
  installationStateDirectory = dashboardInstallationStateDirectory()) {
  const dashboard = await startDashboard({
    persistent: true,
    preferredPort,
    stateDirectory: join(installationStateDirectory, "telemetry"),
    installationStateDirectory,
    rememberedBrowserDirectory: stateDirectory,
  });
  const address = new URL(dashboard.url).origin;
  const port = Number(new URL(address).port);
  const transport = await startServiceTransport({
    stateDirectory,
    openDashboard: async () => `${address}/#launch-${dashboard.createLaunchCredential()}`,
  }).catch(async error => { await dashboard.close(); throw error; });
  await transport.publish(port).catch(async error => {
    await transport.close().catch(() => undefined);
    await dashboard.close();
    throw error;
  });
  return {
    port,
    close: async () => {
      try { await transport.close(); } finally { await dashboard.close(); }
    },
  };
}

export async function main(args: readonly string[] = process.argv.slice(2), hasIpc = process.send !== undefined): Promise<{ close: () => Promise<void> } | undefined> {
  const mode = dashboardMode(args, hasIpc);
  if (mode === "status") {
    console.log(JSON.stringify({ collection: "automatic", retentionDays: readRetention() }));
  } else if (mode === "open" || mode === "open-control") {
    let url: string;
    try { url = await requestServiceOpen(); }
    catch {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--background"], {
        detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
      });
      try { url = await localUrl(child); }
      catch (error) { child.kill(); throw error; }
      child.unref();
    }
    const target = new URL(url);
    target.searchParams.set("view", mode === "open" ? "analytics" : "overview");
    await openBrowser(target.href);
  } else if (mode === "service") {
    const service = await startDashboardService();
    const stop = () => { void service.close().finally(() => process.exit()); };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    // Service mode runs until a signal stops it; this promise never settles by design.
    /* node:coverage ignore next 2 */
    await new Promise<void>(() => {});
  } else {
    const background = mode === "background";
    const dashboard = await startDashboard({ background });
    if (background) {
      process.send?.(dashboard.url, () => process.disconnect?.());
    } else {
      console.log(`Agentkit activity\n${dashboard.url}`);
    }
    return dashboard;
  }
}

export async function run(): Promise<void> {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not open the Agentkit dashboard.");
    process.exitCode = 1;
  }
}

// Runs only when this file is started as a script; `run` holds the behaviour and is tested directly.
/* node:coverage ignore next */
if (import.meta.main) await run();

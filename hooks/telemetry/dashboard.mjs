import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rmdir, rm, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { controlRoute } from "./control-routes.mjs";
import { controlReleaseRoute } from "./control-release-routes.mjs";
import { controlSettingsRoute } from "./control-settings-routes.mjs";
import { dashboardInstallationStateDirectory, dashboardServiceDirectory, requestServiceOpen, startServiceTransport } from "./service-transport.mjs";
import { readInstallationInventory } from "./inventory.mjs";
import { readClients, readReviews, saveReview, iterateEvents, readRetention, setRetention } from "./store.mjs";
import { skillNames, isSessionReview, isRetentionSettings, isTelemetryHost, isTelemetryTimestamp } from "./contracts.mjs";
const day = 86_400_000;
const idleTimeout = 5 * 60_000;
const pageSize = 12;
const timelineSize = 100;
const assets = new Map([
    ["/", ["dashboard.html", "text/html; charset=utf-8"]],
    ["/dashboard.css", ["dashboard.css", "text/css; charset=utf-8"]],
    ["/control.css", ["control.css", "text/css; charset=utf-8"]],
    ["/control-logos/codex.svg", ["../../assets/logos/codex.svg", "image/svg+xml"]],
    ["/control-logos/claude-code.svg", ["../../assets/logos/claude-code.svg", "image/svg+xml"]],
    ["/control-logos/cursor.svg", ["../../assets/logos/cursor.svg", "image/svg+xml"]],
    ["/control-ui.js", ["control-ui.js", "text/javascript; charset=utf-8"]],
    ["/control-setup.js", ["control-setup.js", "text/javascript; charset=utf-8"]],
    ["/control-updates.js", ["control-updates.js", "text/javascript; charset=utf-8"]],
    ["/release-markdown.js", ["release-markdown.js", "text/javascript; charset=utf-8"]],
    ["/heatmap.js", ["heatmap.js", "text/javascript; charset=utf-8"]],
    ["/skill-insights.js", ["skill-insights.js", "text/javascript; charset=utf-8"]],
    ["/dashboard-client.js", ["dashboard-client.js", "text/javascript; charset=utf-8"]],
    ["/dashboard-start.js", ["dashboard-start.js", "text/javascript; charset=utf-8"]],
    ["/session-token.js", ["session-token.js", "text/javascript; charset=utf-8"]],
    ["/dashboard-vault.js", ["dashboard-vault.js", "text/javascript; charset=utf-8"]],
    ["/inventory-view.js", ["inventory-view.js", "text/javascript; charset=utf-8"]],
    ["/contracts.mjs", ["contracts.mjs", "text/javascript; charset=utf-8"]],
]);
function parseFilters(params) {
    const work = params.get("work") ?? undefined;
    const skill = params.get("skill") ?? undefined;
    if (skill && !skillNames.some(name => name === skill))
        return;
    if (work && !["no-call", "reads-only", "no-evidence"].includes(work))
        return;
    const host = params.get("host");
    if (host !== null && !isTelemetryHost(host))
        return;
    const range = params.get("range") ?? "7";
    if (!["7", "30", "90", "all"].includes(range))
        return;
    const page = Number(params.get("page") ?? 0);
    if (!Number.isSafeInteger(page) || page < 0)
        return;
    const bucketValue = params.get("bucket");
    const bandValue = params.get("band");
    if ((bucketValue === null) !== (bandValue === null))
        return;
    if ((bucketValue !== null && !/^\d+$/.test(bucketValue)) || (bandValue !== null && !/^\d+$/.test(bandValue)))
        return;
    const bucket = bucketValue === null ? undefined : Number(bucketValue);
    const band = bandValue === null ? undefined : Number(bandValue);
    if ((bucket !== undefined && !isTelemetryTimestamp(bucket)) || (band !== undefined && (!Number.isSafeInteger(band) || band < 0 || band > 5)))
        return;
    let since = range === "all" ? undefined : (Math.floor(Date.now() / day) + 1 - Number(range)) * day;
    let until;
    const from = params.get("from");
    const to = params.get("to");
    if (from !== null || to !== null) {
        since = utcDate(from);
        const last = utcDate(to);
        if (since === undefined || last === undefined || since > last || last - since > 3_659 * day ||
            last > Math.floor(Date.now() / day) * day)
            return;
        until = last + day;
    }
    return { work, skill, host: host ?? undefined, since, until, page, bucket, band,
        sevenDayRange: until !== undefined && since !== undefined ? until - since <= 7 * day : range === "7" };
}
function utcDate(value) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return;
    const timestamp = Date.parse(value);
    if (isTelemetryTimestamp(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value)
        return timestamp;
}
function referenceCatalog() {
    return skillNames.flatMap(skill => {
        const base = skill === "vault" ? "../../features/obsidian/vault/" : `../../skills/${skill}/`;
        const directory = fileURLToPath(new URL(base + "references/", import.meta.url));
        try {
            return readdirSync(directory, { recursive: true, withFileTypes: true })
                .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
                .map(entry => `${skill}/${relative(directory, join(entry.parentPath, entry.name))
                .replaceAll("\\", "/").slice(0, -3)}`);
        }
        catch (error) {
            if (error.code === "ENOENT")
                return [];
            throw error;
        }
    }).sort();
}
function actionFor(event) {
    if (!event.name || event.name === "other")
        return;
    if (event.kind === "skill" || event.kind === "skill-access" || event.kind === "command")
        return event.name;
    if (event.kind === "subagent" && event.phase === "start")
        return event.name;
}
function summarize(events, filter, reviews, catalog) {
    const counts = { sessions: 0, skills: 0, commands: 0, subagents: 0 };
    const skillOrigins = { manual: 0, agent: 0, unknown: 0 };
    const performance = { turns: 0, medianTurnMs: null, timedTurns: 0, tools: 0,
        failures: 0, knownToolOutcomes: 0, tokens: 0, tokenSamples: 0 };
    const sessions = new Map();
    const activeSessions = new Set();
    const matchingSkillSessions = new Set();
    const referenceCounts = new Map(catalog.filter(id => !filter.skill || id.startsWith(filter.skill + "/")).map(id => [id, 0]));
    const subagentCounts = new Map();
    const sessionVersions = new Map();
    const routing = new Map();
    const referenceSessions = new Set();
    const pendingRoutes = new Map();
    const canCount = (id) => !filter.skill || id === filter.skill;
    const entries = (map) => [...map].map(([id, count]) => ({ id, count }));
    const sessionDurations = new Map();
    const actions = new Map();
    const durations = [];
    const today = filter.until === undefined ? Math.floor(Date.now() / day) * day : filter.until - day;
    function chartRange(first) {
        const initial = Math.min(today, filter.since ?? Math.floor(first / day) * day);
        const days = (today - initial) / day + 1;
        const intervalDays = Math.ceil(days / 30);
        const heatmapIntervalMs = filter.sevenDayRange ? 6 * 60 * 60_000 : intervalDays * day;
        const series = [];
        const heatmap = [];
        for (let at = initial; at <= today; at += intervalDays * day)
            series.push({ at, count: 0, sessions: 0, invokingSessions: 0, calls: 0, reads: 0, hostSessions: { codex: 0, claude: 0, cursor: 0 }, routeStarts: 0, routed: 0 });
        for (let at = initial; at < today + day; at += heatmapIntervalMs) {
            heatmap.push({ at, bands: [0, 0, 0, 0, 0, 0] });
        }
        return { start: initial, intervalDays, heatmapIntervalMs, series, heatmap };
    }
    let chart = filter.since === undefined ? undefined : chartRange(filter.since);
    const matchingSessions = filter.bucket === undefined ? undefined : new Set();
    function chartIndex(at) {
        return Math.floor((at - chart.start) / (chart.intervalDays * day));
    }
    function heatmapIndex(at) {
        return Math.floor((at - chart.start) / chart.heatmapIntervalMs);
    }
    function durationBand(durationMs) {
        if (durationMs < 15_000)
            return 0;
        if (durationMs < 30_000)
            return 1;
        if (durationMs < 60_000)
            return 2;
        if (durationMs < 120_000)
            return 3;
        if (durationMs < 300_000)
            return 4;
        return 5;
    }
    for (const event of events) {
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
        if (filter.skill && skillActivity === filter.skill)
            matchingSkillSessions.add(sessionKey);
        if (bucket && (!filter.skill || skillActivity === filter.skill) && session.lastBucket !== bucket) {
            bucket.sessions++;
            session.lastBucket = bucket;
        }
        if (skillActivity && canCount(skillActivity) && event.kind !== "subagent-reference") {
            activeSessions.add(sessionKey);
            if (bucket && session.lastActiveBucket !== bucket) {
                bucket.hostSessions[event.host]++;
                session.lastActiveBucket = bucket;
            }
        }
        if (event.kind === "plugin-version" && event.name)
            sessionVersions.set(sessionKey, event.name);
        if (event.kind === "reference-read" && event.name && skillActivity && canCount(skillActivity)) {
            referenceCounts.set(event.name, (referenceCounts.get(event.name) ?? 0) + 1);
            const routeKey = sessionKey + ":" + skillActivity;
            referenceSessions.add(routeKey);
            const pending = pendingRoutes.get(routeKey);
            const route = routing.get(skillActivity);
            if (pending && route) {
                for (const [invocationBucket, count] of pending) {
                    route.followed += count;
                    if (invocationBucket)
                        invocationBucket.routed += count;
                }
                pendingRoutes.delete(routeKey);
            }
        }
        if (event.kind === "subagent-reference" && event.name && skillActivity && canCount(skillActivity)) {
            const agent = event.name.slice(skillActivity.length + 1);
            subagentCounts.set(agent, (subagentCounts.get(agent) ?? 0) + 1);
        }
        if (event.kind === "skill-access" && event.name && canCount(event.name)) {
            session.reads++;
            if (bucket)
                bucket.reads++;
        }
        if (event.kind === "tool" && event.phase === "end")
            session.tools++;
        if (event.kind === "skill" && event.name && canCount(event.name)) {
            const routeKey = sessionKey + ":" + event.name;
            if (event.phase === "start") {
                const row = routing.get(event.name) ?? { skill: event.name, invocations: 0, followed: 0 };
                row.invocations++;
                if (bucket)
                    bucket.routeStarts++;
                routing.set(event.name, row);
                if (referenceSessions.has(routeKey)) {
                    row.followed++;
                    if (bucket)
                        bucket.routed++;
                }
                else {
                    const pending = pendingRoutes.get(routeKey) ?? new Map();
                    pending.set(bucket, (pending.get(bucket) ?? 0) + 1);
                    pendingRoutes.set(routeKey, pending);
                }
            }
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
        if (event.kind === "command")
            counts.commands++;
        if (event.kind === "subagent" && event.phase === "start")
            counts.subagents++;
        const actionName = actionFor(event);
        if (actionName && (!skillActivity || canCount(skillActivity))) {
            const key = `${event.kind}:${actionName}`;
            const action = actions.get(key) ?? { kind: event.kind, name: actionName, count: 0 };
            action.count++;
            if (event.kind === "skill") {
                action.origins ??= { manual: 0, agent: 0, unknown: 0 };
                action.origins[event.origin ?? "unknown"]++;
            }
            actions.set(key, action);
            session.actions++;
            if (bucket)
                bucket.count++;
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
                    if (filter.bucket === chartBucket.at && filter.band === band)
                        matchingSessions?.add(sessionKey);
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
            if (event.outcome !== undefined)
                performance.knownToolOutcomes++;
            if (event.outcome === "failure")
                performance.failures++;
        }
    }
    counts.sessions = filter.skill ? matchingSkillSessions.size : sessions.size;
    durations.sort((a, b) => a - b);
    performance.timedTurns = durations.length;
    const lower = durations[Math.floor((durations.length - 1) / 2)];
    const upper = durations[Math.floor(durations.length / 2)];
    if (lower !== undefined && upper !== undefined)
        performance.medianTurnMs = (lower + upper) / 2;
    const recent = [...sessions.entries()].filter(([key]) => !filter.skill || matchingSkillSessions.has(key)).map(([, session]) => session).sort((a, b) => b.last - a.last);
    if (filter.bucket !== undefined && !chart?.heatmap.some(({ at }) => at === filter.bucket))
        return;
    const workEvidence = { readsOnly: 0, noEvidence: 0 };
    const assessments = { reviewed: 0, expected: {}, unnecessary: 0, unobservable: 0, uncertain: 0 };
    const visibleSessions = recent.filter(session => {
        const eligible = !session.calls && (session.turns > 0 || session.tools > 0 || session.actions > session.reads);
        if (eligible) {
            workEvidence[session.reads ? "readsOnly" : "noEvidence"]++;
            const review = reviews.get(`${session.host}:${session.session}`);
            if (review) {
                session.review = review;
                assessments.reviewed++;
                if (review.reason === "skill-expected" && review.skill)
                    assessments.expected[review.skill] = (assessments.expected[review.skill] ?? 0) + 1;
                else if (review.reason !== "skill-expected")
                    assessments[review.reason]++;
            }
        }
        if (filter.work && (!eligible || (filter.work === "reads-only" && !session.reads) || (filter.work === "no-evidence" && session.reads)))
            return false;
        return !matchingSessions || matchingSessions.has(`${session.host}:${session.session}`);
    });
    const pageCount = Math.ceil(visibleSessions.length / pageSize);
    const page = Math.min(filter.page, Math.max(0, pageCount - 1));
    const selectedSessions = visibleSessions.slice(page * pageSize, (page + 1) * pageSize)
        .map(({ lastBucket, lastCallBucket, lastActiveBucket, ...session }) => session);
    for (const session of selectedSessions) {
        const timedTurns = sessionDurations.get(`${session.host}:${session.session}`);
        if (!timedTurns?.length)
            continue;
        timedTurns.sort((a, b) => a - b);
        const lower = timedTurns[Math.floor((timedTurns.length - 1) / 2)];
        const upper = timedTurns[Math.floor(timedTurns.length / 2)];
        if (lower !== undefined && upper !== undefined)
            session.medianTurnMs = (lower + upper) / 2;
    }
    const reportsAgentSelections = filter.host !== "cursor";
    const versions = new Map();
    for (const [key, version] of sessionVersions) {
        if (!filter.skill || matchingSkillSessions.has(key))
            versions.set(version, (versions.get(version) ?? 0) + 1);
    }
    const sessionHosts = { codex: 0, claude: 0, cursor: 0 };
    for (const [key, session] of sessions)
        if (activeSessions.has(key))
            sessionHosts[session.host]++;
    return { sessionHosts, routing: [...routing.values()], references: entries(referenceCounts),
        subagentReads: entries(subagentCounts), versions: entries(versions), invokingSessions: recent.filter(session => session.calls > 0).length,
        assessments, workEvidence, counts, skillOrigins, reportsAgentSelections, performance, series: chart?.series ?? [], heatmap: chart?.heatmap ?? [],
        heatmapIntervalMs: chart?.heatmapIntervalMs ?? day, intervalDays: chart?.intervalDays ?? 1,
        page, pageSize, hasOlder: page < pageCount - 1, hasNewer: page > 0, sessions: selectedSessions,
        actions: [...actions.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
}
function timelinePage(events, requestedPage) {
    const offset = requestedPage * timelineSize;
    const visible = [];
    const oldest = [];
    let seen = 0;
    for (const event of events) {
        if (event.phase === "start" && event.kind !== "session" && event.kind !== "subagent")
            continue;
        if (seen >= offset && visible.length < timelineSize)
            visible.push(event);
        if (oldest.length < timelineSize)
            oldest.push(event);
        else
            oldest[seen % timelineSize] = event;
        seen++;
    }
    if (!seen)
        return undefined;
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
async function readRequestBody(request) {
    const contentType = request.headers["content-type"];
    if (!contentType || !/^application\/json(?:\s*;|\s*$)/i.test(contentType))
        return;
    let body = "";
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        body += chunk;
        if (body.length > 128) {
            request.resume();
            return;
        }
    }
    let data;
    try {
        data = JSON.parse(body);
    }
    catch {
        return;
    }
    return data;
}
function json(response, status, value) {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(value));
}
export async function startDashboard({ stateDirectory, installationStateDirectory, background = false, persistent = false, preferredPort = 43761, idleTimeoutMs = idleTimeout, now = Date.now } = {}) {
    const catalog = referenceCatalog();
    const token = randomBytes(32).toString("hex");
    let origin = "";
    let idle;
    let host = "";
    const launchCredentials = new Map();
    const bearerCredentials = new Map();
    function createLaunchCredential() {
        const currentTime = now();
        for (const [credential, expiry] of launchCredentials)
            if (expiry <= currentTime)
                launchCredentials.delete(credential);
        const credential = randomBytes(32).toString("hex");
        if (launchCredentials.size >= 256)
            launchCredentials.delete(launchCredentials.keys().next().value);
        launchCredentials.set(credential, currentTime + 60_000);
        return credential;
    }
    function resetIdle() {
        if (!background || persistent)
            return;
        if (idle)
            idle.refresh();
        else
            idle = setTimeout(() => server.close(), idleTimeoutMs).unref();
    }
    async function route(request, response) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
        if (request.headers.host !== host || (request.headers.origin && request.headers.origin !== origin)) {
            return json(response, 403, { error: "This request must come from the local dashboard." });
        }
        const location = new URL(request.url ?? "/", origin);
        const path = location.pathname;
        const get = request.method === "GET";
        const asset = get ? assets.get(path) : undefined;
        if (asset) {
            const [file, mime] = asset;
            const body = await readFile(new URL(file, import.meta.url));
            response.writeHead(200, { "Content-Type": mime });
            return response.end(body);
        }
        if (persistent && request.method === "POST" && path === "/api/session/exchange") {
            if (request.headers.origin !== origin)
                return json(response, 403, { error: "This request must come from the local dashboard." });
            const body = await readRequestBody(request);
            const credential = body && typeof body === "object" && "credential" in body ? body.credential : undefined;
            if (typeof credential !== "string" || !/^[a-f0-9]{64}$/.test(credential))
                return json(response, 401, { error: "This launch link has expired. Open the dashboard again." });
            const expiry = launchCredentials.get(credential);
            launchCredentials.delete(credential);
            if (expiry === undefined || expiry <= now())
                return json(response, 401, { error: "This launch link has expired. Open the dashboard again." });
            const token = randomBytes(32).toString("hex");
            if (bearerCredentials.size >= 256)
                bearerCredentials.delete(bearerCredentials.keys().next().value);
            bearerCredentials.set(token, now() + 12 * 60 * 60_000);
            return json(response, 200, { token });
        }
        const requestTime = now();
        for (const [credential, expiry] of bearerCredentials)
            if (expiry <= requestTime)
                bearerCredentials.delete(credential);
        const authorization = request.headers.authorization;
        const suppliedToken = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : undefined;
        if (persistent) {
            const expiry = suppliedToken ? bearerCredentials.get(suppliedToken) : undefined;
            if (expiry === undefined || expiry <= now()) {
                if (suppliedToken)
                    bearerCredentials.delete(suppliedToken);
                return json(response, 403, { error: "Open the dashboard using its launch link." });
            }
        }
        else if (request.headers.authorization !== `Bearer ${token}`) {
            return json(response, 403, { error: "Open the dashboard using its launch link." });
        }
        resetIdle();
        const control = await controlRoute(request, path, origin, readRequestBody, installationStateDirectory);
        if (control)
            return json(response, control.status, control.body);
        const settings = await controlSettingsRoute(request, path, origin, readRequestBody, installationStateDirectory, run => { response.once("finish", run); });
        if (settings)
            return json(response, settings.status, settings.body);
        const release = await controlReleaseRoute(request, path, origin, readRequestBody, installationStateDirectory);
        if (release) {
            if (release.afterResponse)
                response.once("finish", release.afterResponse);
            return json(response, release.status, release.body);
        }
        if (get && path === "/api/settings") {
            return json(response, 200, { retentionDays: readRetention(stateDirectory) });
        }
        if (get && path === "/api/inventory") {
            return json(response, 200, readInstallationInventory({ state: installationStateDirectory, telemetry: stateDirectory }));
        }
        if (request.method === "PUT" && path === "/api/settings") {
            const settings = await readRequestBody(request);
            if (!isRetentionSettings(settings))
                return json(response, 400, { error: "Choose an indefinite or whole-day retention limit." });
            setRetention(settings.retentionDays, stateDirectory);
            return json(response, 200, settings);
        }
        if (request.method === "PUT" && path === "/api/review") {
            const session = location.searchParams.get("session");
            const source = location.searchParams.get("host");
            const review = await readRequestBody(request);
            if (!isTelemetryHost(source) || !session || !isSessionReview(review))
                return json(response, 400, { error: "Choose a session and a valid assessment." });
            if (!saveReview(source, session, review, stateDirectory))
                return json(response, 404, { error: "This session is no longer retained." });
            return json(response, 200, review);
        }
        if (get && (path === "/api/overview" || path === "/api/session")) {
            const filter = parseFilters(location.searchParams);
            if (!filter)
                return json(response, 400, { error: "Choose a valid time range and host." });
            const { host: selectedHost, since, until } = filter;
            if (path === "/api/overview") {
                const overview = summarize(iterateEvents({ host: selectedHost, since, until }, stateDirectory), filter, readReviews(stateDirectory), catalog);
                if (!overview)
                    return json(response, 400, { error: "Choose a valid chart bucket and duration band." });
                return json(response, 200, { ...overview, availableClients: readClients(stateDirectory) });
            }
            const session = location.searchParams.get("session");
            if (!selectedHost || session === null) {
                return json(response, 400, { error: "Choose a session to view." });
            }
            const page = timelinePage(iterateEvents({ host: selectedHost, session, since, until, descending: true }, stateDirectory), filter.page);
            if (!page)
                return json(response, 404, { error: "This session has no activity in the selected range." });
            const events = page.events.map(({ at, kind, name, phase, origin, outcome, durationMs, tokens }) => ({ at, kind, name, phase, origin, outcome, durationMs, tokens }));
            return json(response, 200, { ...page, events });
        }
        return json(response, 404, { error: "This page could not be found." });
    }
    const server = createServer({ requestTimeout: 5_000 }, (request, response) => {
        void route(request, response).catch(() => {
            if (response.headersSent)
                response.end();
            else
                json(response, 500, { error: "Could not read or update the local telemetry store." });
        });
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(persistent ? preferredPort : 0, "127.0.0.1", () => {
            server.off("error", reject);
            resolve();
        });
    }).catch(async (error) => {
        if (!persistent || error.code !== "EADDRINUSE")
            throw error;
        await new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
        });
    });
    const address = server.address();
    if (!address || typeof address === "string")
        throw new Error("Dashboard could not bind to loopback.");
    host = `127.0.0.1:${address.port}`;
    origin = `http://${host}`;
    resetIdle();
    server.once("close", () => clearTimeout(idle));
    return {
        url: `${origin}/#${persistent ? `launch-${createLaunchCredential()}` : token}`,
        createLaunchCredential: () => {
            if (!persistent)
                throw new Error("Dashboard launch credentials are available only in service mode.");
            return createLaunchCredential();
        },
        close: () => new Promise((resolve, reject) => server.close((error) => {
            if (error)
                reject(error);
            else
                resolve();
        })),
    };
}
export function browserCommand(platform, url) {
    return platform === "win32"
        ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
        : [platform === "darwin" ? "open" : "xdg-open", url];
}
const handoffTtlMs = 5 * 60_000;
const handoffPrefix = "agentkit-dashboard-launch-";
const handoffMarker = "<!-- Agentkit dashboard launch handoff -->";
function browserTempDirectory() {
    return process.platform === "win32"
        ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Temp")
        : tmpdir();
}
function isDashboardLaunchUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === "http:" && url.hostname === "127.0.0.1" && Number(url.port) > 0 && url.pathname === "/" && ["", "?view=analytics", "?view=overview"].includes(url.search) &&
            !url.username && !url.password && /^#(?:launch-)?[a-f0-9]{64}$/.test(url.hash);
    }
    catch {
        return false;
    }
}
export async function cleanupExpiredDashboardHandoffs(directory = browserTempDirectory()) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
        if (error.code === "ENOENT")
            return [];
        throw error;
    });
    const now = Date.now();
    for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.startsWith(handoffPrefix))
            continue;
        const path = join(directory, entry.name);
        const info = await lstat(path).catch(() => undefined);
        if (!info?.isDirectory() || info.isSymbolicLink() ||
            (process.platform !== "win32" && (info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700)) ||
            now - info.mtimeMs < handoffTtlMs)
            continue;
        const page = join(path, "index.html");
        const pageInfo = await lstat(page).catch(() => undefined);
        if (!pageInfo?.isFile() || pageInfo.isSymbolicLink() ||
            (process.platform !== "win32" && (pageInfo.uid !== process.getuid?.() || (pageInfo.mode & 0o777) !== 0o600)))
            continue;
        const contents = await readFile(page, "utf8").catch(() => "");
        if (!contents.startsWith(handoffMarker))
            continue;
        await unlink(page);
        await rmdir(path).catch(error => {
            if (error.code !== "ENOTEMPTY" && error.code !== "EEXIST")
                throw error;
        });
    }
}
export async function createDashboardBrowserHandoff(value, directory = browserTempDirectory()) {
    if (!isDashboardLaunchUrl(value))
        throw new Error("Dashboard launch address is invalid.");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await cleanupExpiredDashboardHandoffs(directory);
    const handoffDirectory = await mkdtemp(join(directory, handoffPrefix));
    const page = join(handoffDirectory, "index.html");
    try {
        if (process.platform !== "win32")
            await chmod(handoffDirectory, 0o700);
        const destination = JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");
        await writeFile(page, `${handoffMarker}\n<!doctype html><meta charset="utf-8"><script>location.replace(${destination})</script>`, { mode: 0o600 });
        if (process.platform !== "win32")
            await chmod(page, 0o600);
        const cleanup = async () => {
            await unlink(page).catch(error => { if (error.code !== "ENOENT")
                throw error; });
            await rmdir(handoffDirectory).catch(error => { if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY")
                throw error; });
        };
        const timer = setTimeout(() => { void cleanup().catch(() => undefined); }, handoffTtlMs).unref();
        return { url: pathToFileURL(page).href, cleanup: async () => { clearTimeout(timer); await cleanup(); } };
    }
    catch (error) {
        await rm(page, { force: true });
        await rmdir(handoffDirectory).catch(() => undefined);
        throw error;
    }
}
async function openBrowser(url) {
    const handoff = await createDashboardBrowserHandoff(url);
    try {
        const [command, ...args] = browserCommand(process.platform, handoff.url);
        const browser = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
        await new Promise((resolve, reject) => {
            // A browser helper can stay open while the browser itself runs.
            const pending = setTimeout(resolve, 750);
            browser.once("error", (error) => { clearTimeout(pending); reject(error); });
            browser.once("exit", (code) => {
                clearTimeout(pending);
                if (code === 0)
                    resolve();
                else
                    reject(new Error("Could not open the dashboard in the browser."));
            });
        });
        browser.unref();
    }
    catch (error) {
        await handoff.cleanup();
        throw error;
    }
}
function localUrl(child) {
    return new Promise((resolve, reject) => {
        function fail(message) {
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
export function dashboardMode(args, hasIpc) {
    if (args.length === 0)
        return "foreground";
    if (args.length === 1 && args[0] === "--status")
        return "status";
    if (args.length === 1 && args[0] === "--open")
        return "open";
    if (args.length === 1 && args[0] === "--open-control")
        return "open-control";
    if (args.length === 1 && args[0] === "--service")
        return "service";
    if (args.length === 1 && args[0] === "--background" && hasIpc)
        return "background";
    throw new Error("usage: dashboard.mjs [--status | --open | --open-control | --service]");
}
export async function startDashboardService(stateDirectory = dashboardServiceDirectory(), preferredPort = 43761, installationStateDirectory = dashboardInstallationStateDirectory()) {
    const dashboard = await startDashboard({
        persistent: true,
        preferredPort,
        stateDirectory: join(installationStateDirectory, "telemetry"),
        installationStateDirectory,
    });
    const address = new URL(dashboard.url).origin;
    const port = Number(new URL(address).port);
    const transport = await startServiceTransport({
        stateDirectory,
        openDashboard: async () => `${address}/#launch-${dashboard.createLaunchCredential()}`,
    }).catch(async (error) => { await dashboard.close(); throw error; });
    await transport.publish(port).catch(async (error) => {
        await transport.close().catch(() => undefined);
        await dashboard.close();
        throw error;
    });
    return {
        port,
        close: async () => {
            try {
                await transport.close();
            }
            finally {
                await dashboard.close();
            }
        },
    };
}
async function main() {
    const mode = dashboardMode(process.argv.slice(2), process.send !== undefined);
    if (mode === "status") {
        console.log(JSON.stringify({ collection: "automatic", retentionDays: readRetention() }));
    }
    else if (mode === "open" || mode === "open-control") {
        let url;
        try {
            url = await requestServiceOpen();
        }
        catch {
            const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--background"], {
                detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
            });
            try {
                url = await localUrl(child);
            }
            catch (error) {
                child.kill();
                throw error;
            }
            child.unref();
        }
        const target = new URL(url);
        target.searchParams.set("view", mode === "open" ? "analytics" : "overview");
        await openBrowser(target.href);
    }
    else if (mode === "service") {
        const service = await startDashboardService();
        const stop = () => { void service.close().finally(() => process.exit()); };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        await new Promise(() => { });
    }
    else {
        const background = mode === "background";
        const { url } = await startDashboard({ background });
        if (background) {
            process.send?.(url, () => process.disconnect?.());
        }
        else {
            console.log(`Agentkit activity\n${url}`);
        }
    }
}
if (import.meta.main) {
    try {
        await main();
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : "Could not open the Agentkit dashboard.");
        process.exitCode = 1;
    }
}

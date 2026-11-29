import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { iterateEvents, readRetention, setRetention } from "./store.mjs";
const day = 86_400_000;
const idleTimeout = 5 * 60_000;
const pageSize = 12;
const timelineSize = 100;
const maximumRetentionDays = 99_999_999;
const hosts = new Set(["claude", "codex", "cursor"]);
const assets = new Map([
    ["/", ["dashboard.html", "text/html; charset=utf-8"]],
    ["/dashboard.css", ["dashboard.css", "text/css; charset=utf-8"]],
    ["/dashboard-client.js", ["dashboard-client.js", "text/javascript; charset=utf-8"]],
]);
function parseFilters(params) {
    const host = params.get("host");
    if (host !== null && !hosts.has(host))
        return;
    const range = params.get("range") ?? "7";
    if (!["7", "30", "90", "all"].includes(range))
        return;
    const page = Number(params.get("page") ?? 0);
    if (!Number.isSafeInteger(page) || page < 0)
        return;
    const since = range === "all" ? undefined : (Math.floor(Date.now() / day) + 1 - Number(range)) * day;
    return { host: (host ?? undefined), since, page };
}
function actionFor(event) {
    if (!event.name || event.name === "other")
        return;
    if (event.kind === "skill" || event.kind === "skill-access" || event.kind === "command")
        return event.name;
    if (event.kind === "subagent" && event.phase === "start")
        return event.name;
}
function summarize(events, filter) {
    const counts = { sessions: 0, skills: 0, commands: 0, subagents: 0 };
    const skillOrigins = { manual: 0, agent: 0, unknown: 0 };
    const performance = { turns: 0, medianTurnMs: null, timedTurns: 0, tools: 0,
        failures: 0, knownToolOutcomes: 0, tokens: 0, tokenSamples: 0 };
    const sessions = new Map();
    const actions = new Map();
    const durations = [];
    const today = Math.floor(Date.now() / day) * day;
    let start = filter.since;
    let intervalDays = 1;
    const series = [];
    function setChartRange(first) {
        const initial = Math.min(today, filter.since ?? Math.floor(first / day) * day);
        const days = (today - initial) / day + 1;
        intervalDays = Math.ceil(days / 30);
        for (let at = initial; at <= today; at += intervalDays * day)
            series.push({ at, count: 0 });
        return initial;
    }
    if (start !== undefined)
        start = setChartRange(start);
    for (const event of events) {
        start ??= setChartRange(event.at);
        const sessionKey = `${event.host}:${event.session}`;
        let session = sessions.get(sessionKey);
        if (!session) {
            session = { host: event.host, session: event.session, first: event.at, last: event.at, turns: 0, actions: 0 };
            sessions.set(sessionKey, session);
        }
        session.last = event.at;
        if (event.kind === "skill") {
            counts.skills++;
            skillOrigins[event.origin ?? "unknown"]++;
        }
        if (event.kind === "command")
            counts.commands++;
        if (event.kind === "subagent" && event.phase === "start")
            counts.subagents++;
        const actionName = actionFor(event);
        if (actionName) {
            const key = `${event.kind}:${actionName}`;
            const action = actions.get(key) ?? { kind: event.kind, name: actionName, count: 0 };
            action.count++;
            if (event.kind === "skill") {
                action.origins ??= { manual: 0, agent: 0, unknown: 0 };
                action.origins[event.origin ?? "unknown"]++;
            }
            actions.set(key, action);
            session.actions++;
            const bucket = series[Math.floor((event.at - start) / (intervalDays * day))];
            if (bucket)
                bucket.count++;
        }
        if (event.kind === "turn" && event.phase === "end") {
            session.turns++;
            performance.turns++;
            if (event.durationMs !== undefined)
                durations.push(event.durationMs);
            if (event.tokens !== undefined) {
                performance.tokens += event.tokens;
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
    counts.sessions = sessions.size;
    durations.sort((a, b) => a - b);
    performance.timedTurns = durations.length;
    const lower = durations[Math.floor((durations.length - 1) / 2)];
    const upper = durations[Math.floor(durations.length / 2)];
    if (lower !== undefined && upper !== undefined)
        performance.medianTurnMs = (lower + upper) / 2;
    const page = Math.min(filter.page, Math.max(0, Math.ceil(sessions.size / pageSize) - 1));
    const recent = [...sessions.values()].sort((a, b) => b.last - a.last);
    const agentSkillHost = !filter.host || filter.host === "claude" ? "claude" : null;
    return { counts, skillOrigins, agentSkillHost, performance, series, intervalDays, page, pageSize,
        sessions: recent.slice(page * pageSize, (page + 1) * pageSize),
        actions: [...actions.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
}
async function readSettings(request) {
    if (request.headers["content-type"] !== "application/json")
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
    if (typeof data !== "object" || data === null || !("retentionDays" in data))
        return;
    const { retentionDays } = data;
    if (retentionDays === null ||
        (typeof retentionDays === "number" && Number.isInteger(retentionDays) &&
            retentionDays > 0 && retentionDays <= maximumRetentionDays)) {
        return { retentionDays };
    }
}
function json(response, status, value) {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(value));
}
export async function startDashboard({ stateDirectory, background = false } = {}) {
    const token = randomBytes(32).toString("hex");
    let origin = "";
    let idle;
    let host = "";
    function resetIdle() {
        if (!background)
            return;
        if (idle)
            idle.refresh();
        else
            idle = setTimeout(() => server.close(), idleTimeout).unref();
    }
    async function route(request, response) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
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
        if (request.headers.authorization !== `Bearer ${token}`) {
            return json(response, 403, { error: "Open the dashboard using its launch link." });
        }
        resetIdle();
        if (get && path === "/api/settings") {
            return json(response, 200, { retentionDays: readRetention(stateDirectory) });
        }
        if (request.method === "PUT" && path === "/api/settings") {
            const settings = await readSettings(request);
            if (!settings)
                return json(response, 400, { error: "Choose an indefinite or whole-day retention limit." });
            setRetention(settings.retentionDays, stateDirectory);
            return json(response, 200, settings);
        }
        if (get && (path === "/api/overview" || path === "/api/session")) {
            const filter = parseFilters(location.searchParams);
            if (!filter)
                return json(response, 400, { error: "Choose a valid time range and host." });
            const { host: selectedHost, since } = filter;
            if (path === "/api/overview") {
                return json(response, 200, summarize(iterateEvents({ host: selectedHost, since }, stateDirectory), filter));
            }
            const session = location.searchParams.get("session") ?? "";
            if (!selectedHost || !/^[\w-]{1,128}$/.test(session)) {
                return json(response, 400, { error: "Choose a session to view." });
            }
            const visible = [];
            let seen = 0;
            for (const event of iterateEvents({ host: selectedHost, session, since, descending: true }, stateDirectory)) {
                if (event.phase === "start" && event.kind !== "session" && event.kind !== "subagent")
                    continue;
                if (seen++ < filter.page * timelineSize)
                    continue;
                if (visible.length === timelineSize)
                    break;
                const { at, kind, name, phase, origin, outcome, durationMs, tokens } = event;
                visible.push({ at, kind, name, phase, origin, outcome, durationMs, tokens });
            }
            if (!seen)
                return json(response, 404, { error: "This session has no activity in the selected range." });
            return json(response, 200, { events: visible.reverse(), earlier: seen > (filter.page + 1) * timelineSize });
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
        server.listen(0, "127.0.0.1", () => {
            server.off("error", reject);
            resolve();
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
        url: `${origin}/#${token}`,
        close: () => new Promise((resolve, reject) => server.close((error) => {
            if (error)
                reject(error);
            else
                resolve();
        })),
    };
}
async function openBrowser(url) {
    const args = process.platform === "win32"
        ? ["rundll32.exe", "url.dll,FileProtocolHandler"]
        : [process.platform === "darwin" ? "open" : "xdg-open"];
    const [command, ...flags] = args;
    if (!command)
        throw new Error("Could not find a browser launcher.");
    const browser = spawn(command, [...flags, url], { detached: true, stdio: "ignore", windowsHide: true });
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
async function main() {
    if (process.argv[2] === "--status") {
        console.log(JSON.stringify({ collection: "automatic", retentionDays: readRetention() }));
    }
    else if (process.argv[2] === "--open") {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--background"], {
            detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "ipc"],
        });
        try {
            const url = await localUrl(child);
            await openBrowser(url);
            child.unref();
        }
        catch (error) {
            child.kill();
            throw error;
        }
    }
    else {
        const background = process.argv[2] === "--background" && process.send !== undefined;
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

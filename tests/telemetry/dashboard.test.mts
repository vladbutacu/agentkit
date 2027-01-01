import assert from "node:assert/strict";
import { mkdtemp, readFile, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, get } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { browserCommand, cleanupExpiredDashboardHandoffs, createDashboardBrowserHandoff, dashboardMode, startDashboard, startDashboardService } from "../../hooks/telemetry/dashboard.mts";
import { removeDashboardServiceState, requestServiceOpen } from "../../hooks/telemetry/service-transport.mts";
import { exchangeDashboardCredential } from "../../hooks/telemetry/session-token.js";
import { setRetention, writeEvents } from "../../hooks/telemetry/store.mts";
import type { TelemetryEvent } from "../../hooks/telemetry/contracts.mts";
import { fileURLToPath } from "node:url";

const day = 86_400_000;
const now = Date.now();
const started = now - 1_000;
const session = "4c24be2dc0a31d32";
const codex = { host: "codex", session } as const;
const claude = { host: "claude", session } as const;

test("dashboard browser dispatch covers macOS, Linux and Windows arguments", () => {
  const url = "http://127.0.0.1:4321/#token";
  assert.deepEqual(browserCommand("darwin", url), ["open", url]);
  assert.deepEqual(browserCommand("linux", url), ["xdg-open", url]);
  assert.deepEqual(browserCommand("win32", url), ["rundll32.exe", "url.dll,FileProtocolHandler", url]);
});

test("dashboard accepts only complete supported command lines", () => {
  assert.equal(dashboardMode([], false), "foreground");
  assert.equal(dashboardMode(["--status"], false), "status");
  assert.equal(dashboardMode(["--open"], false), "open");
  assert.equal(dashboardMode(["--open-control"], false), "open-control");
  assert.equal(dashboardMode(["--service"], false), "service");
  assert.equal(dashboardMode(["--background"], true), "background");
  assert.throws(() => dashboardMode(["--stats"], false), /usage:/);
  assert.throws(() => dashboardMode(["--status", "extra"], false), /usage:/);
  assert.throws(() => dashboardMode(["--background"], false), /usage:/);
});

test("the service dashboard stays available after an idle period", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit persistent dashboard "));
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, persistent: true, background: true, idleTimeoutMs: 20 });
  t.after(async () => { await instance.close(); await rm(stateDirectory, { recursive: true, force: true }); });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal((await fetch(new URL("/", instance.url))).status, 200);
});

test("dashboard startup performs one-use credential exchange without retaining a token in the URL", async (t) => {
  const { url } = await dashboard(t);
  const page = await fetch(new URL("/", url));
  const script = await fetch(new URL("/dashboard-start.js", url));
  const sessionModule = await fetch(new URL("/session-token.js", url));
  assert.equal(page.status, 200);
  assert.equal(script.status, 200);
  assert.equal(sessionModule.status, 200);
  assert.match(await script.text(), /exchangeDashboardCredential/);
  assert.match(await sessionModule.text(), /exchangeDashboardCredential/);
});

test("dashboard rejects a launch credential after its first exchange", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit credential exchange "));
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, persistent: true });
  t.after(async () => { await instance.close(); await rm(stateDirectory, { recursive: true, force: true }); });
  const credential = await instance.createLaunchCredential();
  const exchange = () => fetch(new URL("/api/session/exchange", instance.url), {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(instance.url).origin },
    body: JSON.stringify({ credential }),
  });
  const first = await exchange();
  assert.equal(first.status, 200);
  assert.match((await first.json()).token, /^[a-f0-9]{64}$/);
  assert.equal((await exchange()).status, 401);
});

test("service launch credentials and bearer sessions expire", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit credential expiry "));
  let now = 1_000;
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, persistent: true, now: () => now });
  t.after(async () => { await instance.close(); await rm(stateDirectory, { recursive: true, force: true }); });
  const expiredCredential = instance.createLaunchCredential();
  now += 60_000;
  const exchange = (credential: string) => fetch(new URL("/api/session/exchange", instance.url), {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(instance.url).origin }, body: JSON.stringify({ credential }),
  });
  assert.equal((await exchange(expiredCredential)).status, 401);
  const credential = instance.createLaunchCredential();
  const response = await exchange(credential);
  const { token } = await response.json() as { token: string };
  assert.equal((await fetch(new URL("/api/settings", instance.url), { headers: { authorization: `Bearer ${token}` } })).status, 200);
  assert.equal((await fetch(new URL("/api/settings", instance.url), { headers: { authorization: token } })).status, 403);
  now += 12 * 60 * 60_000;
  assert.equal((await fetch(new URL("/api/settings", instance.url), { headers: { authorization: `Bearer ${token}` } })).status, 403);
});

test("remembered browser access survives a service restart and can be revoked", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit remembered browser "));
  const start = (preferredPort = 0) => startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, persistent: true, preferredPort });
  let instance = await start();
  const bookmark = new URL(instance.url).origin;
  t.after(async () => { await instance.close(); await rm(stateDirectory, { recursive: true, force: true }); });
  const sessionRequest = (path: string, method: string, values: { token?: string; credential?: string; origin?: string | false } = {}) => {
    const headers = new Headers({ connection: "close" });
    if (values.origin !== false) headers.set("origin", values.origin ?? new URL(instance.url).origin);
    if (values.token) headers.set("authorization", `Bearer ${values.token}`);
    if (values.credential) headers.set("content-type", "application/json");
    return fetch(new URL(`/api/session/${path}`, instance.url), {
      method, headers, ...(values.credential ? { body: JSON.stringify({ credential: values.credential }) } : {}),
    });
  };
  const launch = async () => {
    const response = await sessionRequest("exchange", "POST", { credential: instance.createLaunchCredential() });
    assert.equal(response.status, 200);
    return (await response.json() as { token: string }).token;
  };
  const originalToken = await launch();
  assert.equal((await sessionRequest("remember", "POST", { token: originalToken, origin: false })).status, 403);
  assert.equal((await sessionRequest("remember", "POST")).status, 403);
  const remembered = await sessionRequest("remember", "POST", { token: originalToken });
  assert.equal(remembered.status, 200);
  const { credential } = await remembered.json() as { credential: string };
  assert.match(credential, /^[a-f0-9]{64}$/);
  if (process.platform !== "win32") assert.equal((await stat(join(stateDirectory, "browser-trust.json"))).mode & 0o077, 0);
  assert.ok(!(await readFile(join(stateDirectory, "browser-trust.json"), "utf8")).includes(credential));

  await instance.close();
  instance = await start(Number(new URL(bookmark).port));
  assert.equal(new URL(instance.url).origin, bookmark);
  assert.equal((await sessionRequest("resume", "POST", { credential, origin: "https://example.com" })).status, 403);
  assert.equal((await sessionRequest("resume", "POST", { credential: "a".repeat(64) })).status, 401);
  const resumed = await sessionRequest("resume", "POST", { credential });
  assert.equal(resumed.status, 200);
  const { token } = await resumed.json() as { token: string };
  assert.match(token, /^[a-f0-9]{64}$/);
  const readSettings = (token: string) => fetch(new URL("/api/settings", instance.url), { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await readSettings(originalToken)).status, 403);
  assert.equal((await readSettings(token)).status, 200);
  assert.deepEqual(await (await sessionRequest("remember", "GET", { token })).json(), { remembered: true });

  const otherShortcut = await launch();
  const replaced = await sessionRequest("remember", "POST", { token: otherShortcut });
  assert.equal(replaced.status, 200);
  const { credential: replacementCredential } = await replaced.json() as { credential: string };
  assert.equal((await readSettings(token)).status, 403);
  assert.equal((await sessionRequest("resume", "POST", { credential })).status, 401);
  const replacementSession = await sessionRequest("resume", "POST", { credential: replacementCredential });
  assert.equal(replacementSession.status, 200);
  const { token: resumedReplacementToken } = await replacementSession.json() as { token: string };

  const independentShortcut = await launch();
  const revoked = await sessionRequest("remember", "DELETE", { token: resumedReplacementToken });
  assert.equal(revoked.status, 200);
  const { token: replacementToken } = await revoked.json() as { token: string };
  assert.equal((await readSettings(token)).status, 403);
  assert.equal((await readSettings(otherShortcut)).status, 403);
  assert.equal((await readSettings(resumedReplacementToken)).status, 403);
  assert.equal((await readSettings(independentShortcut)).status, 200);
  assert.equal((await readSettings(replacementToken)).status, 200);
  assert.deepEqual(await (await sessionRequest("remember", "GET", { token: replacementToken })).json(), { remembered: false });
  assert.equal((await sessionRequest("resume", "POST", { credential: replacementCredential })).status, 401);
});

test("browser exchange removes its one-use credential from the URL before sending it", async () => {
  const location = { hash: `#launch-${"c".repeat(64)}`, pathname: "/", search: "?theme=dark", href: "http://127.0.0.1:4321/#launch-credential" } as Location;
  let replacement = "";
  let sent = "";
  const token = "d".repeat(64);
  const result = await exchangeDashboardCredential(location, { state: null, replaceState: (_state, _title, url) => { replacement = String(url); } } as History,
    async (_url, init) => {
      assert.equal(replacement, "/?theme=dark");
      sent = String(init?.body);
      return new Response(JSON.stringify({ token }), { status: 200, headers: { "content-type": "application/json" } });
    });
  assert.equal(result, token);
  assert.equal(sent, JSON.stringify({ credential: "c".repeat(64) }));
  assert.equal(replacement.includes(token), false);
});

test("the browser reuses a Control session after refreshing the dashboard tab", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit browser refresh "));
  let now = 1_000;
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory, persistent: true, now: () => now });
  t.after(async () => { await instance.close(); await rm(stateDirectory, { recursive: true, force: true }); });
  const origin = new URL(instance.url).origin;
  const credential = instance.createLaunchCredential();
  const location = new URL(`/?view=settings#launch-${credential}`, origin);
  const browserHistory = {
    state: null,
    replaceState(_state: unknown, _title: string, url?: string | URL | null) {
      location.href = new URL(String(url), origin).href;
    },
  } as History;
  const contents = new Map<string, string>();
  const storage = {
    getItem: (key: string) => contents.get(key) ?? null,
    setItem: (key: string, value: string) => { contents.set(key, value); },
  };
  let exchanges = 0;
  const browserFetch: typeof fetch = (url, init) => {
    exchanges++;
    const headers = new Headers(init?.headers);
    headers.set("origin", origin);
    return fetch(url, { ...init, headers });
  };
  const first = await exchangeDashboardCredential(location as unknown as Location, browserHistory, browserFetch, storage);
  assert.match(first ?? "", /^[a-f0-9]{64}$/);
  assert.equal(location.href, `${origin}/?view=settings`);
  const reloaded = await exchangeDashboardCredential(location as unknown as Location, browserHistory, browserFetch, storage);
  assert.ok(reloaded === first, "Refreshing must reuse the tab's authenticated session");
  assert.equal(exchanges, 1);
  const settings = () => fetch(new URL("/api/settings", origin), { headers: { authorization: `Bearer ${reloaded}` } });
  assert.equal((await settings()).status, 200);
  location.hash = `#launch-${credential}`;
  const restored = await exchangeDashboardCredential(location as unknown as Location, browserHistory, browserFetch, storage);
  assert.ok(restored === first, "An already exchanged link must preserve a valid session in its own tab");
  assert.equal(location.hash, "");
  now += 12 * 60 * 60_000;
  assert.equal((await settings()).status, 403);
});

test("browser launch hands off only a private file path and cleans only expired Agentkit launch directories", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "agentkit browser handoff test "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const secretUrl = `http://127.0.0.1:4321/#launch-${"e".repeat(64)}`;
  const handoff = await createDashboardBrowserHandoff(secretUrl, root);
  const handoffDirectory = join(root, new URL(handoff.url).pathname.split("/").at(-2)!);
  const pagePath = fileURLToPath(handoff.url);
  if (process.platform !== "win32") {
    assert.equal((await stat(handoffDirectory)).mode & 0o777, 0o700);
    assert.equal((await stat(pagePath)).mode & 0o777, 0o600);
  }
  assert.doesNotMatch(handoff.url, /e{64}/);
  assert.match(await readFile(pagePath, "utf8"), /location\.replace/);
  assert.match(await readFile(pagePath, "utf8"), /launch-e{64}/);
  await handoff.cleanup();
  await assert.rejects(stat(handoffDirectory), { code: "ENOENT" });

  const expired = await mkdtemp(join(root, "agentkit-dashboard-launch-expired-"));
  const expiredWithExtra = await mkdtemp(join(root, "agentkit-dashboard-launch-extra-"));
  const unrelated = join(root, "unrelated");
  const marker = "<!-- Agentkit dashboard launch handoff -->\n";
  await writeFile(join(expired, "index.html"), `${marker}expired`, { mode: 0o600 });
  await writeFile(join(expiredWithExtra, "index.html"), `${marker}expired`, { mode: 0o600 });
  await writeFile(join(expiredWithExtra, "extra.txt"), "keep this too");
  await writeFile(unrelated, "keep");
  const old = new Date(Date.now() - 10 * 60_000);
  await utimes(expired, old, old);
  await utimes(expiredWithExtra, old, old);
  await cleanupExpiredDashboardHandoffs(root);
  await assert.rejects(stat(expired), { code: "ENOENT" });
  assert.equal(await readFile(join(expiredWithExtra, "extra.txt"), "utf8"), "keep this too");
  await assert.rejects(stat(join(expiredWithExtra, "index.html")), { code: "ENOENT" });
  assert.equal((await stat(expiredWithExtra)).isDirectory(), true);
  assert.equal(await readFile(unrelated, "utf8"), "keep");
});

test("the service uses a stable loopback port with collision fallback and authenticated IPC launch", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit dashboard service "));
  const serviceDirectory = join(stateDirectory, "dashboard-service");
  const occupied = createHttpServer();
  await new Promise<void>(resolve => occupied.listen(0, "127.0.0.1", resolve));
  const port = (occupied.address() as { port: number }).port;
  const service = await startDashboardService(serviceDirectory, port, stateDirectory);
  t.after(async () => {
    await service.close();
    await new Promise<void>(resolve => occupied.close(() => resolve()));
    await rm(stateDirectory, { recursive: true, force: true });
  });
  assert.notEqual(service.port, port);
  if (process.platform !== "win32") {
    assert.equal((await stat(serviceDirectory)).mode & 0o777, 0o700);
    for (const file of ["dashboard-service.key", "dashboard-service.json"]) {
      assert.equal((await stat(join(serviceDirectory, file))).mode & 0o777, 0o600);
    }
    const record = JSON.parse(await readFile(join(serviceDirectory, "dashboard-service.json"), "utf8"));
    assert.equal((await stat(record.endpoint)).mode & 0o777, 0o600);
  }
  await assert.rejects(startDashboardService(serviceDirectory, port, stateDirectory), /already running/);
  const keyPath = join(serviceDirectory, "dashboard-service.key");
  if (process.platform !== "win32") {
    const backupPath = join(serviceDirectory, "key.backup");
    const substitutePath = join(serviceDirectory, "substitute.key");
    await writeFile(substitutePath, await readFile(keyPath));
    await rename(keyPath, backupPath);
    await symlink(substitutePath, keyPath);
    await assert.rejects(requestServiceOpen(serviceDirectory), /invalid/);
    await rm(keyPath);
    await rename(backupPath, keyPath);
  }
  const launch = await requestServiceOpen(serviceDirectory);
  assert.match(launch, new RegExp(`^http://127\\.0\\.0\\.1:${service.port}/#launch-[a-f0-9]{64}$`));
  assert.equal((await fetch(new URL("/api/session/exchange", launch), {
    method: "POST", headers: { "content-type": "application/json", origin: "https://example.invalid" },
    body: JSON.stringify({ credential: new URL(launch).hash.slice("#launch-".length) }),
  })).status, 403);
  assert.equal((await fetch(new URL("/api/session/exchange", launch), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ credential: new URL(launch).hash.slice("#launch-".length) }),
  })).status, 403);
  const response = await fetch(new URL("/api/session/exchange", launch), {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(launch).origin },
    body: JSON.stringify({ credential: new URL(launch).hash.slice("#launch-".length) }),
  });
  assert.equal(response.status, 200);
  assert.equal((await fetch(new URL("/api/session/exchange", launch), {
    method: "POST", headers: { "content-type": "application/json", origin: new URL(launch).origin },
    body: JSON.stringify({ credential: new URL(launch).hash.slice("#launch-".length) }),
  })).status, 401);
});

test("service state cleanup refuses live instances and preserves unrelated files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "agentkit dashboard cleanup "));
  const serviceDirectory = join(root, "dashboard-service");
  const service = await startDashboardService(serviceDirectory, 43761, root);
  let closed = false;
  t.after(async () => {
    if (!closed) await service.close();
    await rm(root, { recursive: true, force: true });
  });
  const launch = new URL(await requestServiceOpen(serviceDirectory));
  const signedIn = await fetch(new URL("/api/session/exchange", launch), {
    method: "POST", headers: { "content-type": "application/json", origin: launch.origin },
    body: JSON.stringify({ credential: launch.hash.slice("#launch-".length) }),
  });
  assert.equal(signedIn.status, 200);
  const { token } = await signedIn.json() as { token: string };
  const remembered = await fetch(new URL("/api/session/remember", launch), {
    method: "POST", headers: { origin: launch.origin, authorization: `Bearer ${token}` },
  });
  assert.equal(remembered.status, 200);
  const trustRecord = join(serviceDirectory, "browser-trust.json");
  assert.ok((await stat(trustRecord)).isFile());
  await assert.rejects(removeDashboardServiceState(serviceDirectory), /running/);
  await service.close();
  assert.ok((await stat(trustRecord)).isFile());
  closed = true;
  const unrelated = join(serviceDirectory, "keep.txt");
  await writeFile(unrelated, "keep");
  await removeDashboardServiceState(serviceDirectory);
  assert.equal(await readFile(unrelated, "utf8"), "keep");
  await assert.rejects(stat(join(serviceDirectory, "dashboard-service.key")), { code: "ENOENT" });
  await assert.rejects(stat(trustRecord), { code: "ENOENT" });
});

async function dashboard(t: TestContext, events: readonly TelemetryEvent[] = [], start = startDashboard) {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit telemetry "));
  if (events.length) writeEvents(events, stateDirectory);
  const instance = await start({ stateDirectory, installationStateDirectory: stateDirectory });
  t.after(async () => {
    await instance.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(instance.url);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  const request = (path: string, options: RequestInit = {}) => fetch(new URL(path, url), {
    ...options,
    headers: { authorization, ...options.headers },
  });
  return { request, url, stateDirectory };
}

test("the dashboard serves bundled assets and requires a local capability for data and settings", async (t) => {
  const built = await import(new URL("../../dist/hooks/telemetry/dashboard.mjs", import.meta.url).href) as typeof import("../../hooks/telemetry/dashboard.mts");
  const { request, url } = await dashboard(t, [], built.startDashboard);
  assert.equal(url.hostname, "127.0.0.1");
  assert.match(url.hash, /^#[a-f0-9]{64}$/);
  const page = await request("/");
  assert.equal(page.status, 200);
  const policy = page.headers.get("content-security-policy") ?? "";
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /(?:^|; )script-src 'self'(?:;|$)/);
  const html = await page.text();
  assert.match(html, /Agentkit activity/);
  assert.match(html, /<script type="module" src="\/dashboard-start\.js"><\/script>/);
  const startup = await request("/dashboard-start.js");
  assert.equal(startup.status, 200);
  assert.match(startup.headers.get("content-type") ?? "", /^text\/javascript/);
  for (const file of ["dashboard.css", "dashboard-client.js", "contracts.mjs", "control-sheet.js", "control-icons.js"]) {
    assert.equal((await request(`/${file}`)).status, 200);
  }
  assert.match(policy, /(?:^|; )font-src 'self'(?:;|$)/);
  for (const [path, type] of [["/control-logos/pi-dark.svg", "image/svg+xml"], ["/control-logos/mistral.svg", "image/svg+xml"],
    ["/fonts/ibm-plex-sans-latin-400-normal.woff2", "font/woff2"]] as const) {
    const asset = await request(path);
    assert.equal(asset.status, 200, path);
    assert.equal(asset.headers.get("content-type"), type);
  }

  assert.equal((await fetch(new URL("/api/overview", url))).status, 403);
  assert.equal((await request("/api/overview", { headers: { origin: "https://example.invalid" } })).status, 403);
  const reboundStatus = await new Promise((resolve, reject) => {
    get(new URL("/api/overview", url), { headers: { host: "example.invalid" } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
  assert.equal(reboundStatus, 403);
  assert.equal((await request("/api/overview?host=unknown")).status, 400);
  assert.equal((await request("/api/settings")).status, 200);
});

test("the dashboard exposes read-only installation inventory through its local capability", async (t) => {
  const { request, url } = await dashboard(t, [{ ...codex, kind: "plugin-version", at: started, name: "0.25.0" }]);
  assert.equal((await fetch(new URL("/api/inventory", url))).status, 403);
  const response = await request("/api/inventory");
  assert.equal(response.status, 200);
  const inventory = await response.json() as { tools: Array<{ id: string; runningVersion: unknown }>; globalSelection: { features: string[] } };
  assert.ok(Array.isArray(inventory.tools));
  assert.deepEqual(inventory.globalSelection.features, []);
  assert.deepEqual(inventory.tools.find(({ id }) => id === "codex")?.runningVersion, { value: "0.25.0", observedAt: started });
});

test("the dashboard reports Codex hook trust through its local capability and reuses one probe", async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit telemetry "));
  let probes = 0;
  const instance = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory,
    codexHookTrust: async () => { probes++; return { status: "needs-review", total: 12, pending: 12 }; } });
  t.after(async () => {
    await instance.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(instance.url);
  const authorization = `Bearer ${url.hash.slice(1)}`;
  assert.equal((await fetch(new URL("/api/codex-hooks", url))).status, 403);
  const first = await fetch(new URL("/api/codex-hooks", url), { headers: { authorization } });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { status: "needs-review", total: 12, pending: 12 });
  await fetch(new URL("/api/codex-hooks", url), { headers: { authorization } });
  await fetch(new URL("/api/codex-hooks?fresh=1", url), { headers: { authorization } });
  assert.equal(probes, 1);
});

test("overview accepts a today range", async (t) => {
  const { request } = await dashboard(t, [{ ...codex, kind: "session", phase: "start", at: Date.now() }]);
  const response = await request("/api/overview?range=1");
  assert.equal(response.status, 200);
  const overview = await response.json() as { counts: { sessions: number }; series: { at: number }[]; seriesIntervalMs: number; heatmap: unknown[] };
  assert.equal(overview.counts.sessions, 1);
  // Today is charted by hour and stops at the current hour.
  assert.equal(overview.seriesIntervalMs, 60 * 60_000);
  assert.equal(overview.series.length, Math.floor((Date.now() % day) / (60 * 60_000)) + 1);
  assert.equal(overview.heatmap.length, 24);
  assert.equal((await request("/api/overview?range=2")).status, 400);
});

test("overview and session drill-down filter events and preserve metric evidence", async (t) => {
  const { request } = await dashboard(t, [
    { ...codex, kind: "turn", phase: "start", at: started - 2_000 },
    { ...codex, kind: "turn", phase: "end", at: started, durationMs: 2_000, tokens: 589 },
    { ...codex, kind: "tool", phase: "start", name: "shell", at: started - 40 },
    { ...codex, kind: "tool", phase: "end", name: "shell", at: started, outcome: "failure", durationMs: 40 },
    { ...codex, kind: "tool", phase: "end", name: "read", at: started - 10, durationMs: 20 },
    { ...codex, kind: "skill-access", name: "writing", at: started - 20 },
    { ...codex, kind: "skill-access", name: "engineering", at: started - 9 * day },
    { ...claude, kind: "skill", name: "design", origin: "manual", at: started - 30 },
    { ...claude, kind: "skill", name: "design", origin: "agent", at: started - 29 },
    { ...claude, kind: "skill", name: "writing", origin: "manual", at: started - 28 },
    { ...claude, kind: "command", name: "audit", at: started - 22 },
  ]);

  const overview = await (await request("/api/overview?host=codex&range=7")).json();
  assert.deepEqual(overview.counts, { sessions: 1, skills: 0, commands: 0, subagents: 0 });
  assert.deepEqual(overview.actions, [{ kind: "skill-access", name: "writing", count: 1 }]);
  assert.deepEqual(overview.performance, {
    turns: 1, medianTurnMs: 2_000, timedTurns: 1,
    tools: 2, failures: 1, knownToolOutcomes: 1,
    tokens: 589, tokenSamples: 1,
  });
  assert.equal(overview.series.reduce((total: number, point: { count: number }) => total + point.count, 0), 1);

  assert.deepEqual(overview.skillOrigins, { manual: 0, agent: 0, unknown: 0 });
  assert.equal(overview.reportsAgentSelections, true);
  const combined = await (await request("/api/overview")).json();
  assert.deepEqual(combined.skillOrigins, { manual: 2, agent: 1, unknown: 0 });
  assert.equal(combined.reportsAgentSelections, true);
  assert.deepEqual(combined.actions[0], {
    kind: "skill", name: "design", count: 2, origins: { manual: 1, agent: 1, unknown: 0 },
  });

  const detail = await (await request(`/api/session?host=codex&session=${session}&range=7`)).json();
  assert.equal(detail.events.length, 4);
  assert.deepEqual(detail.events.map(({ kind }: { kind: string }) => kind), ["skill-access", "tool", "turn", "tool"]);
  assert.equal((await request(`/api/session?host=claude&session=unobserved`)).status, 404);
});

test("overview heatmap buckets timed completed turns and filters only session pagination", async (t) => {
  const at = Math.floor(started / day) * day + 12 * 60 * 60_000;
  const durations = [14_999, 15_000, 30_000, 60_000, 120_000, 300_000];
  const events = durations.map((durationMs, index): TelemetryEvent => ({
    host: "codex", session: `timed-${index}`, kind: "turn", phase: "end", at, durationMs,
  }));
  events.push(...Array.from({ length: 12 }, (_, index): TelemetryEvent => ({
    host: "codex", session: `quick-${index}`, kind: "turn", phase: "end", at, durationMs: 10_000,
  })));
  events.push({ host: "codex", session: "untimed", kind: "turn", phase: "end", at: at + 1 });
  const { request } = await dashboard(t, events);
  const heatmapBucket = Math.floor(at / (6 * 60 * 60_000)) * (6 * 60 * 60_000);

  const overview = await (await request("/api/overview?host=codex&range=7")).json() as {
    counts: { sessions: number }; performance: { turns: number };
    series: { at: number }[]; heatmap: { at: number; bands: number[] }[];
    heatmapIntervalMs: number; page: number; hasOlder: boolean; hasNewer: boolean;
    sessions: { session: string; medianTurnMs: number | null }[];
  };
  assert.equal(overview.series.length, 7);
  assert.equal(overview.heatmap.length, 28);
  assert.equal(overview.heatmapIntervalMs, 6 * 60 * 60_000);
  assert.deepEqual(overview.heatmap.find(({ at: bucket }) => bucket === heatmapBucket)?.bands, [13, 1, 1, 1, 1, 1]);
  assert.equal(overview.heatmap.filter(({ bands }) => bands.some(Boolean)).length, 1);
  assert.equal(overview.heatmap.every(({ at: bucket }, index) => index === 0 || bucket - overview.heatmap[index - 1]!.at === 6 * 60 * 60_000), true);
  assert.equal(overview.counts.sessions, 19);
  assert.equal(overview.performance.turns, 19);
  assert.equal(overview.sessions.find(({ session }) => session === "untimed")?.medianTurnMs, null);

  const filtered = await (await request(`/api/overview?host=codex&range=7&bucket=${heatmapBucket}&band=0`)).json() as typeof overview;
  assert.equal(filtered.sessions.length, 12);
  assert.equal(filtered.sessions.some(({ session }) => session === "timed-0"), true);
  assert.equal(filtered.sessions.every(({ medianTurnMs }) => medianTurnMs === 10_000 || medianTurnMs === 14_999), true);
  assert.equal(filtered.counts.sessions, 19);
  assert.equal(filtered.performance.turns, 19);
  assert.equal(filtered.page, 0);
  assert.equal(filtered.hasOlder, true);
  const lastFilteredPage = await (await request(`/api/overview?host=codex&range=7&bucket=${heatmapBucket}&band=0&page=1`)).json() as typeof overview;
  assert.equal(lastFilteredPage.sessions.length, 1);
  assert.equal(lastFilteredPage.hasOlder, false);
  assert.equal(lastFilteredPage.hasNewer, true);

  const monthly = await (await request("/api/overview?host=codex&range=30")).json() as typeof overview;
  assert.equal(monthly.heatmapIntervalMs, day);
  assert.equal(monthly.heatmap.length, 30);
  assert.deepEqual(monthly.heatmap.map(({ at }) => at), monthly.series.map(({ at }) => at));

  for (const query of ["bucket=1", "band=0", "bucket=1&band=6", "bucket=1&band=-1", "bucket=1&band=0"]) {
    const response = await request(`/api/overview?range=7&${query}`);
    assert.equal(response.status, 400, query);
  }
});

test("session detail accepts every session ID returned by the overview", async (t) => {
  const ids = ["editor/session", ""];
  const { request } = await dashboard(t, ids.map((id, at) => ({ host: "codex", session: id, kind: "tool", at, phase: "end" } as const)));
  const overview = await (await request("/api/overview?host=codex&range=all")).json() as { sessions: { session: string }[] };
  assert.deepEqual(overview.sessions.map(({ session: id }) => id).sort(), ids.slice().sort());
  for (const id of overview.sessions.map(({ session: value }) => value)) {
    const response = await request(`/api/session?host=codex&session=${encodeURIComponent(id)}&range=all`);
    assert.equal(response.status, 200, id);
  }
  assert.equal((await request("/api/session?host=codex&range=all")).status, 400);
});

test("overview token totals become unavailable when valid samples exceed safe precision", async (t) => {
  const { request } = await dashboard(t, [
    { host: "codex", session: "large", kind: "turn", phase: "end", at: started, tokens: Number.MAX_SAFE_INTEGER },
    { host: "codex", session: "large", kind: "turn", phase: "end", at: started + 1, tokens: 1 },
  ]);
  const overview = await (await request("/api/overview?host=codex&range=all")).json() as {
    performance: { tokens: number | null; tokenSamples: number };
  };
  assert.deepEqual(overview.performance, {
    turns: 2, timedTurns: 0, tools: 0, failures: 0, knownToolOutcomes: 0, tokens: null, tokenSamples: 2, medianTurnMs: null,
  });
});

test("legacy invalid telemetry fields do not poison session or overview responses", async (t) => {
  const { request, stateDirectory } = await dashboard(t, [
    { ...codex, kind: "turn", phase: "end", at: started, durationMs: 20, tokens: 10 },
    { ...codex, kind: "turn", phase: "end", at: started + 1, durationMs: 30, tokens: 5 },
  ]);
  const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  db.prepare("UPDATE events SET at = -1, duration_ms = -4, tokens = -3 WHERE at = ?").run(started);
  db.close();

  const response = await request(`/api/session?host=codex&session=${session}&range=all`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    events: [{ at: started + 1, kind: "turn", phase: "end", durationMs: 30, tokens: 5 }],
    page: 0, pageSize: 100, hasOlder: false, hasNewer: false,
  });
  const overview = await (await request("/api/overview?range=all")).json();
  assert.deepEqual(overview.performance, {
    turns: 1, timedTurns: 1, medianTurnMs: 30, tools: 0, failures: 0, knownToolOutcomes: 0,
    tokens: 5, tokenSamples: 1,
  });
});

test("session paging clamps to the oldest page and reports older-page availability", async (t) => {
  const session = "many-events";
  const events = Array.from({ length: 235 }, (_, at): TelemetryEvent => ({
    host: "codex", session, kind: "tool", phase: "end", name: "shell", at,
  }));
  const { request } = await dashboard(t, events);
  const response = await request(`/api/session?host=codex&session=${session}&range=all&page=99`);
  const page = await response.json() as {
    page: number; pageSize: number; hasOlder: boolean; hasNewer: boolean; events: TelemetryEvent[];
  };
  assert.equal(page.page, 2);
  assert.equal(page.pageSize, 100);
  assert.equal(page.hasOlder, false);
  assert.equal(page.hasNewer, true);
  assert.equal(page.events.length, 35);
  assert.equal(page.events[0]?.at, 0);
  assert.equal(page.events.at(-1)?.at, 34);
  const last = await (await request(`/api/session?host=codex&session=${session}&range=all&page=2`)).json() as typeof page;
  assert.deepEqual(page, last);
  const first = await (await request(`/api/session?host=codex&session=${session}&range=all&page=0`)).json() as typeof page;
  assert.equal(first.hasOlder, true);
  assert.equal(first.hasNewer, false);
});

test("overview pagination reports the same navigation metadata as session timelines", async (t) => {
  const events = Array.from({ length: 25 }, (_, index): TelemetryEvent => ({
    host: "codex", session: `session-${index}`, kind: "tool", phase: "end", name: "shell", at: index,
  }));
  const { request } = await dashboard(t, events);
  const first = await (await request("/api/overview?range=all&page=0")).json() as {
    page: number; pageSize: number; hasOlder: boolean; hasNewer: boolean; counts: { sessions: number };
  };
  assert.equal(first.counts.sessions, 25);
  assert.deepEqual(
    { page: first.page, pageSize: first.pageSize, hasOlder: first.hasOlder, hasNewer: first.hasNewer },
    { page: 0, pageSize: 12, hasOlder: true, hasNewer: false },
  );
  const middle = await (await request("/api/overview?range=all&page=1")).json() as typeof first;
  assert.deepEqual(
    { page: middle.page, pageSize: middle.pageSize, hasOlder: middle.hasOlder, hasNewer: middle.hasNewer },
    { page: 1, pageSize: 12, hasOlder: true, hasNewer: true },
  );
});

test("retention stays indefinite until saved and immediately prunes expired events", async (t) => {
  const { request, stateDirectory } = await dashboard(t, [
    { ...codex, kind: "skill-access", name: "engineering", at: started - 100 * day },
    { ...codex, kind: "skill-access", name: "writing", at: started },
  ]);
  assert.deepEqual(await (await request("/api/settings")).json(), { retentionDays: null });
  const count = async () => (await (await request("/api/overview?range=all")).json()).actions.length;
  const save = (retentionDays: unknown, origin?: string, contentType = "application/json") => request("/api/settings", {
    method: "PUT",
    headers: { "content-type": contentType, ...(origin ? { origin } : {}) },
    body: JSON.stringify({ retentionDays }),
  });

  assert.equal(await count(), 2);
  assert.equal((await save(30, "https://example.invalid")).status, 403);
  assert.equal((await save(-1)).status, 400);
  assert.equal((await save(0)).status, 400);
  assert.equal((await save(1.5)).status, 400);
  assert.equal((await save("30")).status, 400);
  assert.equal((await save(Number.MAX_SAFE_INTEGER + 1)).status, 400);
  assert.equal(await count(), 2);
  assert.deepEqual(await (await save(30)).json(), { retentionDays: 30 });
  assert.equal(await count(), 1);

  const restarted = await startDashboard({ stateDirectory, installationStateDirectory: stateDirectory });
  t.after(() => restarted.close());
  const url = new URL(restarted.url);
  const persisted = await fetch(new URL("/api/settings", url), {
    headers: { authorization: `Bearer ${url.hash.slice(1)}` },
  });
  assert.deepEqual(await persisted.json(), { retentionDays: 30 });
  assert.deepEqual(await (await save(null)).json(), { retentionDays: null });
  assert.equal(await count(), 1);
  assert.deepEqual(await (await save(30, undefined, "application/json; charset=utf-8")).json(), { retentionDays: 30 });
});

test("stored retention values round-trip through settings up to the safe integer limit", async (t) => {
  const { request, stateDirectory } = await dashboard(t);
  for (const retentionDays of [100_000_000, Number.MAX_SAFE_INTEGER]) {
    setRetention(retentionDays, stateDirectory);
    const settings = await (await request("/api/settings")).json();
    assert.deepEqual(settings, { retentionDays });
    const saved = await request("/api/settings", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(settings),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), settings);
    assert.deepEqual(await (await request("/api/settings")).json(), settings);
  }
});

test("no-call review separates reads from unobserved skill use and persists the reviewer's reason", async t => {
  const events: TelemetryEvent[] = ["called", "read", "neither"].map(session => ({ at: now, host: "codex", session, kind: "turn", phase: "end" }));
  events.push({ ...codex, at: now, session: "called", kind: "skill", name: "audit" },
    { ...codex, at: now, session: "read", kind: "skill-access", name: "design" },
    { ...codex, at: now, session: "idle", kind: "session", phase: "start" });
  const { request, stateDirectory } = await dashboard(t, events);
  const queue = "/api/overview?work=no-call";
  const data = await (await request(queue)).json();
  assert.deepEqual(data.sessions.map((s: {session:string}) => s.session).sort(), ["neither", "read"]);
  assert.deepEqual(data.workEvidence, { readsOnly: 1, noEvidence: 1 });
  const save = await request("/api/review?host=codex&session=read", { method:"PUT", headers:{"content-type":"application/json"}, body:JSON.stringify({reason:"skill-expected", skill:"design"}) });
  assert.equal(save.status, 200);
  const refreshed = await (await request(queue)).json();
  assert.deepEqual(refreshed.sessions.find((s: {session:string}) => s.session === "read").review, {reason:"skill-expected",skill:"design"});
  assert.deepEqual(refreshed.assessments.expected, { design: 1 });
  assert.deepEqual((await (await request("/api/overview?work=no-evidence")).json()).sessions.map((s: {session:string}) => s.session), ["neither"]);
  const db = new DatabaseSync(join(stateDirectory, "telemetry.sqlite"));
  try {
    db.prepare("DELETE FROM events WHERE session = ?").run("read");
    assert.equal(db.prepare("SELECT count(*) AS n FROM skill_reviews").get()?.n, 0);
  } finally { db.close(); }
});

test("adoption counts distinct sessions and tracks skill calls and reads per bucket", async t => {
  const utcDay = Math.floor(now / day) * day;
  const { request } = await dashboard(t, [
    { ...codex, at: utcDay - day + 100, kind: "skill", name: "frontend", origin: "agent" },
    { ...codex, at: utcDay - day + 200, kind: "skill", name: "frontend", origin: "agent" },
    { ...codex, at: utcDay + 10, kind: "skill-access", name: "frontend" },
    { ...codex, at: utcDay + 20, kind: "turn", phase: "end", session: "second" },
    { ...claude, at: utcDay + 10, kind: "skill", name: "writing", origin: "manual" },
  ]);
  const result = await (await request("/api/overview?host=codex&range=7")).json();
  assert.equal(result.invokingSessions, 1);
  assert.deepEqual(result.series.slice(-2).map(({ sessions, invokingSessions, calls, reads }: Record<string, number>) =>
    [sessions, invokingSessions, calls, reads]), [[1, 1, 2, 0], [2, 0, 0, 1]]);
});

test("routing counts tracked invocations with a matching read in the same session and exposes unused references", async t => {
  const { request } = await dashboard(t, [
    { ...codex, at: now - 60, kind: "skill", name: "frontend" },
    { ...codex, at: now - 50, kind: "reference-read", name: "frontend/workflow" },
    { ...codex, at: now - 40, kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 30, kind: "reference-read", name: "frontend/workflow" },
    { ...codex, at: now - 20, kind: "reference-read", name: "frontend/qa-gates" },
    { ...codex, at: now - 10, kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 7, session: "pending", kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 6, session: "pending", kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 4, session: "pending", kind: "reference-read", name: "frontend/qa-gates" },
    { ...codex, at: now - 3, session: "pending", kind: "reference-read", name: "frontend/qa-gates" },
    { ...codex, at: now - 2, session: "unmatched", kind: "skill", phase: "start", name: "frontend" },
    { ...codex, at: now - 1, session: "unmatched", kind: "reference-read", name: "design/feature-work" },
  ]);
  const result = await (await request("/api/overview?skill=frontend")).json();
  assert.deepEqual(result.routing, [{ skill: "frontend", invocations: 5, followed: 4 }]);
  assert.equal(result.references.find((r: { id: string }) => r.id === "frontend/workflow").count, 2);
  assert.equal(result.references.find((r: { id: string }) => r.id === "frontend/specialist-map").count, 0);
  assert.equal(result.references.some((r: { id: string }) => r.id.startsWith("design/")), false);
});

test("the dashboard accepts UTC date ranges and selects active sessions by client", async t => {
  const end = Math.floor(now / day) * day;
  const previous = end - day;
  const date = new Date(previous).toISOString().slice(0, 10);
  const { request } = await dashboard(t, [
    { ...claude, at: previous + 100, kind: "reference-read", name: "writing/prose" },
    { ...claude, at: previous + 102, kind: "reference-read", name: "writing/prose" },
    { ...codex, at: previous + 150, kind: "turn", phase: "end" },
    { ...codex, at: end, kind: "skill", name: "frontend" },
  ]);
  const response = await request(`/api/overview?from=${date}&to=${date}`);
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(result.sessionHosts, { codex: 1, claude: 1, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0 });
  // One day is charted hour by hour.
  assert.equal(result.series.length, 24);
  assert.equal(result.seriesIntervalMs, 60 * 60_000);
  assert.deepEqual(result.series[0].hostSessions, { codex: 1, claude: 1, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0 });
  assert.equal((await request("/api/overview?from=2026-02-31&to=2026-03-01")).status, 400);
});

test("the client picker lists retained clients across filters and omits clients without recorded activity", async t => {
  const { request } = await dashboard(t, [
    { ...claude, at: now - 60 * day, kind: "skill", name: "writing" },
    { ...codex, at: now, kind: "skill", name: "frontend" },
  ]);
  const result = await (await request("/api/overview?host=codex&range=7")).json();
  assert.deepEqual(result.availableClients, ["claude", "codex"]);
  const retention = await request("/api/settings", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ retentionDays: 30 }),
  });
  assert.equal(retention.status, 200);
  const updated = await (await request("/api/overview")).json();
  assert.deepEqual(updated.availableClients, ["codex"]);
});

test("Control rejects unauthenticated and cross-origin Vault requests", async (t) => {
  const { request, url, stateDirectory } = await dashboard(t);
  const plan = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "codex", enabled: true }) };
  assert.equal((await fetch(new URL("/api/plan", url), plan)).status, 403);
  assert.equal((await request("/api/plan", plan)).status, 403);
  await writeFile(join(stateDirectory, "delivery.json"), JSON.stringify({ complete: true, resolved: { codex: "links" } }));
  const withoutReceipt = await request("/api/plan", { ...plan, headers: { ...plan.headers, origin: url.origin } });
  assert.equal(withoutReceipt.status, 409);
  assert.match(await withoutReceipt.text(), /permanent installation/);
  assert.equal((await request("/api/plan", { ...plan, headers: { ...plan.headers, origin: url.origin }, body: JSON.stringify({ tool: "codex", enabled: true, path: "/tmp/vault" }) })).status, 400);
});

test("session timeline preserves evidence context and hides companion reads", async (t) => {
  const { request } = await dashboard(t, [
    { ...codex, at: started, kind: "reference-read", name: "engineering/debugging", turnKey: "turn",
      actorKey: "child", role: "subagent", attribution: "native", readEvidence: "access", pluginVersion: "1.2.3" },
    { ...codex, at: started, kind: "subagent-reference", name: "engineering/scout" },
  ]);
  const detail = await (await request(`/api/session?host=codex&session=${session}`)).json();
  assert.equal(detail.events.length, 1);
  assert.deepEqual(detail.events[0], { at: started, kind: "reference-read", name: "engineering/debugging",
    turnKey: "turn", actorKey: "child", role: "subagent", attribution: "native", readEvidence: "access", pluginVersion: "1.2.3" });
});

test("unverified mentions and unresolved paths cannot satisfy a route", async t => {
  const { request } = await dashboard(t, [
    { ...codex, at: started, kind: "skill", name: "engineering", phase: "start" },
    { ...codex, at: started + 1, kind: "reference-read", name: "engineering/debugging", readEvidence: "unverified" },
    { ...codex, at: started + 2, kind: "reference-read", name: "engineering/debugging", readEvidence: "unresolved" },
  ]);
  const data = await (await request("/api/overview")).json();
  assert.equal(data.routing[0].followed, 0);
  assert.equal(data.references.find((row: { id: string }) => row.id === "engineering/debugging").count, 0);
});

test("coverage separates sessions, completed turns and historical invocation credit", async t => {
  const events: TelemetryEvent[] = [];
  const ctx = { host: "codex", session: "one", role: "parent", actorKey: "parent", attribution: "native", pluginVersion: "1.0.0" } as const;
  for (let i = 0; i < 10; i++) {
    const turnKey = String(i);
    const at = now - 1000 + i * 10;
    events.push({ ...ctx, at, kind: "turn", phase: "start", turnKey },
      { ...ctx, at: at + 2, kind: "skill", phase: "start", name: "engineering", turnKey },
      { ...ctx, at: at + 5, kind: "turn", phase: "end", turnKey });
    if (i === 0) events.push({ ...ctx, at: at + 1, kind: "reference-read", name: "engineering/debugging", readEvidence: "access", turnKey });
  }
  events.push({ ...ctx, session: "two", turnKey: "x", at: now - 11, kind: "turn", phase: "start" },
    { ...ctx, session: "two", turnKey: "x", at: now - 10, kind: "skill", phase: "start", name: "engineering" },
    { ...ctx, session: "two", turnKey: "x", at: now - 5, kind: "turn", phase: "end" });
  const { request } = await dashboard(t, events);
  const data = await (await request("/api/overview?skill=engineering")).json();
  assert.deepEqual(data.coverage.session, { matched: 1, total: 2 });
  assert.deepEqual(data.coverage.turn, { matched: 1, total: 11 });
  assert.deepEqual(data.coverage.historical, { matched: 10, total: 11 });
  assert.deepEqual(data.routing, [{ skill: "engineering", invocations: 11, followed: 10 }]);
});

test("coverage uses completed native actor scopes across the range boundary", async t => {
  const start = Math.floor(now / day) * day;
  const ctx = { host: "codex", session: "boundary", turnKey: "t", actorKey: "parent", role: "parent", attribution: "native", pluginVersion: "1.0.0" } as const;
  const events: TelemetryEvent[] = [
    { ...ctx, at: start - 10, kind: "turn", phase: "start" },
    { ...ctx, at: start - 8, kind: "reference-read", name: "engineering/debugging", readEvidence: "access" },
    { ...ctx, at: start - 6, kind: "skill", name: "engineering", phase: "start" },
    { ...ctx, at: start + 1, kind: "turn", phase: "end" },
    { ...ctx, at: start + 2, turnKey: "next", kind: "turn", phase: "start" },
    { ...ctx, at: start + 3, turnKey: "next", kind: "skill", name: "engineering", phase: "start" },
    { ...ctx, at: start + 4, turnKey: "next", kind: "turn", phase: "end" },
    { ...ctx, at: start + 5, turnKey: "open", kind: "skill", name: "engineering", phase: "start" },
    { ...ctx, at: start + 3, turnKey: "next", actorKey: "child", role: "subagent", kind: "reference-read", name: "engineering/debugging", readEvidence: "mention" },
    { ...ctx, at: start + 7, kind: "reference-read", name: "engineering/debugging", readEvidence: "unverified" },
    { ...ctx, at: start + 8, kind: "reference-read", readEvidence: "unresolved" },
    { ...ctx, at: start + 9, turnKey: "inferred", attribution: "inferred", kind: "skill", name: "engineering", phase: "start" },
  ];
  const { request } = await dashboard(t, events);
  const date = new Date(start).toISOString().slice(0, 10);
  const all = await (await request(`/api/overview?from=${date}&to=${date}`)).json();
  assert.deepEqual(all.coverage.turn, { matched: 1, total: 2 });
  assert.deepEqual(all.coverage.session, { matched: 1, total: 1 });
  assert.deepEqual(all.coverage.excluded, { incomplete: 1, inferred: 1, unknown: 0 });
  assert.equal(all.coverage.reads.unverified, 1);
  assert.equal(all.coverage.reads.unresolved, 1);
  assert.equal(all.coverage.reads.direct, 1);
  assert.equal(all.coverage.roles.find((r: { id: string }) => r.id === "subagent").reads.unmatched, 1);
  const filtered = await (await request(`/api/overview?skill=engineering&from=${date}&to=${date}`)).json();
  assert.deepEqual(filtered.coverage.turn, all.coverage.turn);
  assert.equal(filtered.coverage.reads.unresolved, 0);
});

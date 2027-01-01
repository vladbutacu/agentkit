import { coverageFixture } from "./coverage-fixture.mts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { startDashboard } from "../../hooks/telemetry/dashboard.mts";
const { startDashboardClient } = await import(new URL("../../dist/hooks/telemetry/dashboard-client.js", import.meta.url).href) as typeof import("../../hooks/telemetry/dashboard-client.js");
import { isOverviewResponse, isSessionResponse } from "../../hooks/telemetry/contracts.mts";

test("Pi adoption preserves small rates and distinguishes empty periods", async () => {
  const { formatPiRate } = await import("../../hooks/telemetry/contracts.mts");
  assert.equal(formatPiRate(3, 1040), "0.29%");
  assert.equal(formatPiRate(0, 20), "0%");
  assert.equal(formatPiRate(0, 0), "Unavailable");
  assert.equal(formatPiRate(1, 100000), "<0.01%");
});
import { writeEvents } from "../../hooks/telemetry/store.mts";

test("overview response rejects invalid counters", () => {
  const valid = {
    coverage: coverageFixture(),
    assessments: { reviewed: 0, expected: {}, unnecessary: 0, unobservable: 0, uncertain: 0 },
    availableClients: ["claude"],
    sessionHosts: { codex: 1, claude: 0, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0 }, routing: [], references: [], versions: [], subagentReads: [],
    workEvidence: { readsOnly: 0, noEvidence: 0 },
    counts: { sessions: 1, skills: 2, commands: 3, subagents: 4 },
    skillOrigins: { manual: 1, agent: 1, unknown: 0 },
    reportsAgentSelections: false,
    performance: { turns: 1, timedTurns: 1, tools: 1, failures: 0, knownToolOutcomes: 1, tokens: 5, tokenSamples: 1, medianTurnMs: 2.5 },
    invokingSessions: 1, series: [{ at: 0, count: 1, sessions: 1, invokingSessions: 1, calls: 1, reads: 0, hostSessions: {codex: 1, claude: 0, cursor: 0, kiro: 0, crew: 0, pi: 0, opencode: 0, kilo: 0, vibe: 0, freehand: 0}, routeStarts: 0, routed: 0 }], heatmap: [{ at: 0, bands: [0, 0, 0, 0, 0, 1] }], heatmapIntervalMs: 21_600_000,
    intervalDays: 1, seriesIntervalMs: 86_400_000, page: 0, pageSize: 12, hasOlder: false, hasNewer: false,
    sessions: [{ calls: 0, reads: 0, tools: 0, host: "claude", session: "session", first: 0, last: 1, turns: 1, actions: 1, medianTurnMs: 2 }],
    actions: [{ kind: "skill", name: "example", count: 1, origins: { manual: 1, agent: 0, unknown: 0 } }],
  };
  assert.equal(isOverviewResponse(valid), true);
  assert.equal(isOverviewResponse({ ...valid, counts: { ...valid.counts, sessions: -1 } }), false);
  assert.equal(isOverviewResponse({ ...valid, performance: { ...valid.performance, tokens: 1.5 } }), false);
  assert.equal(isOverviewResponse({ ...valid, performance: { ...valid.performance, tokens: null } }), true);
  assert.equal(isOverviewResponse({ ...valid, series: [{ at: 8_640_000_000_000_001, count: 1 }] }), false);
  assert.equal(isOverviewResponse({ ...valid, heatmap: [{ at: 0, bands: [0, 0, 0, 0, 0] }] }), false);
  assert.equal(isOverviewResponse({ ...valid, heatmap: [{ at: 0, bands: [0, 0, 0, 0, 0, -1] }] }), false);
  assert.equal(isOverviewResponse({ ...valid, heatmap: [{ at: 1, bands: [0, 0, 0, 0, 0, 1] }] }), false);
  assert.equal(isOverviewResponse({ ...valid, heatmap: [valid.heatmap[0], { at: 21_600_001, bands: [0, 0, 0, 0, 0, 1] }] }), false);
  assert.equal(isOverviewResponse({ ...valid, sessions: [{ ...valid.sessions[0], last: 8_640_000_000_000_001 }] }), false);
  assert.equal(isOverviewResponse({ ...valid, actions: [{ ...valid.actions[0], count: -1 }] }), false);
  const session = { events: [{ at: 0, kind: "turn" }], page: 0, pageSize: 1, hasOlder: false, hasNewer: false };
  assert.equal(isSessionResponse(session), true);
  assert.equal(isSessionResponse({ ...session, events: [{ at: 8_640_000_000_000_001, kind: "turn" }] }), false);
});

class Element {
  readonly listeners = new Map<string, ((event: any) => unknown)[]>();
  readonly classList = { toggle() {} };
  readonly style = { setProperty() {} };
  readonly dataset: Record<string, string> = {};
  private currentValue = "";
  valueAsNumber = Number.NaN;
  disabled = false;
  hidden = false;
  open = false;
  checked = false;
  attributes: Record<string, string> = {};
  required = false;
  textContent = "";
  type = "";
  children: unknown[] = [];

  get value(): string { return this.currentValue; }
  set value(value: string | number) { this.currentValue = String(value); }

  addEventListener(name: string, listener: (event: any) => unknown): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  querySelectorAll(selector: string): Element[] {
    if (selector === "[aria-selected]") return this.children.filter((child): child is Element => child instanceof Element && child.getAttribute("aria-selected") !== null);
    if (selector !== "button[data-range]" && selector !== "button") throw new Error(`Unexpected selector: ${selector}`);
    return this.children.filter((child): child is Element => child instanceof Element && (selector === "button" || !!child.dataset.range));
  }
  getAttribute(name: string): string | null { return this.attributes[name] ?? null; }
  querySelector(selector: string): Element {
    if (selector !== "[data-close]" && selector !== '[value="agent"]') throw new Error(`Unexpected selector: ${selector}`);
    return new Element();
  }
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
  focus(): void {}
  append(...children: unknown[]): void { this.children.push(...children); }
  replaceChildren(...children: unknown[]): void { this.children = children; }
  contains(): boolean { return false; }
  checkValidity(): boolean { return true; }
  showModal(): void { this.open = true; }
  close(): void {
    this.open = false;
    for (const listener of this.listeners.get("close") ?? []) listener({});
  }
  async emit(name: string, event: any = {}): Promise<void> {
    for (const listener of this.listeners.get(name) ?? []) await listener(event);
  }
}

function loadClient(
  document: object, location: { hash: string; href: string }, fetch: (path: string, options?: RequestInit) => Promise<Response>,
): () => void {
  return startDashboardClient({
    document: document as Document,
    location: location as Location,
    fetch: fetch as typeof globalThis.fetch,
    setInterval: () => 0,
    clearInterval: () => {},
  });
}

test("served dashboard controls use the authenticated settings endpoint and ignore stale reads", async (t: TestContext) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit dashboard client "));
  const dashboard = await startDashboard({ stateDirectory });
  t.after(async () => {
    await dashboard.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(dashboard.url);
  const networkFetch = globalThis.fetch.bind(globalThis);
  const token = url.hash.slice(1);
  const authorize = (path: string, options: RequestInit = {}) => networkFetch(new URL(path, url), {
    ...options, headers: { authorization: `Bearer ${token}`, ...options.headers },
  });
  await authorize("/api/settings", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ retentionDays: 7 }),
  });
  const html = await (await networkFetch(dashboard.url)).text();
  assert.match(html, /id="retention-days"[^>]*max="9007199254740991"/);
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const elements = new Map<string, Element>();
  const createdElements: Element[] = [];
  const get = (id: string) => {
    if (!ids.has(id)) throw new Error(`Dashboard references missing control id: ${id}`);
    const existing = elements.get(id);
    if (existing) return existing;
    const created = new Element();
    elements.set(id, created);
    return created;
  };
  let firstSettingsRead: ((response: Response) => void) | undefined;
  let reads = 0;
  let inventoryReads = 0;
  let planReads = 0;
  let requestedPlan: unknown;
  let applyReads = 0;
  let malformedSettings = false;
  let overviewOffline = true;
  const fetch = async (path: string, options: RequestInit = {}) => {
    if (path.startsWith("/api/overview?") && overviewOffline) throw new TypeError("NetworkError when attempting to fetch resource.");
    if (path === "/api/inventory") {
      inventoryReads++;
      if (inventoryReads === 1) return { ok: false, status: 500, json: async () => ({ error: "Inventory unavailable" }) } as Response;
      return { ok: true, status: 200, json: async () => ({ agentkit: { version: "0.26.0" }, globalSelection: { features: [], offered: [] }, tools: [{ id: "claude", detected: true, enrolled: true, delivery: "plugin", actions: [{ id: "repair" }], features: [{ id: "obsidian", status: "enabled" }], version: null, runningVersion: null }] }) } as Response;
    }
    if (path === "/api/plan") {
      requestedPlan = JSON.parse(String(options.body));
      if ((requestedPlan as { action?: string }).action === "repair") return { ok: true, status: 200, json: async () => ({ id: "plan-2", revision: "rev-2", choice: requestedPlan, expiresAt: Date.now() + 60_000, warnings: ["Open a new Claude Code session afterward."] }) } as Response;
      if (++planReads === 1) return { ok: false, status: 409, json: async () => ({ error: "Choose what happens to the nightly dream.", dreamRequired: true }) } as Response;
      return { ok: true, status: 200, json: async () => ({ id: "plan-1", revision: "rev-1", choice: { tool: "claude", enabled: false, dream: "none" }, expiresAt: Date.now() + 60_000 }) } as Response;
    }
    if (path === "/api/apply") { applyReads++; return { ok: true, status: 200, json: async () => ({ id: "job-1", status: "queued" }) } as Response; }
    if (path === "/api/jobs/job-1") return { ok: true, status: 200, json: async () => ({ id: "job-1", status: "succeeded" }) } as Response;
    if (path === "/api/settings" && malformedSettings) {
      return { ok: true, status: 200, json: async () => ({ retentionDays: "invalid" }) } as Response;
    }
    if (path === "/api/settings" && options.method !== "PUT") {
      if (++reads === 1) return new Promise<Response>((resolve) => { firstSettingsRead = resolve; });
    }
    return networkFetch(new URL(path, url), options);
  };
  const pageEvents = new Element();
  const document = {
    hidden: false,
    activeElement: null,
    getElementById: get,
    createElement: () => { const element = new Element(); createdElements.push(element); return element; },
    createElementNS: () => new Element(),
    createTextNode: () => new Element(),
    createDocumentFragment: () => new Element(),
    addEventListener: (name: string, listener: (event: any) => unknown) => pageEvents.addEventListener(name, listener),
  };
  t.after(loadClient(document, { hash: url.hash, href: url.href }, fetch));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(get("inventory-notice").textContent, "Inventory unavailable");
  assert.match(get("notice").textContent, /Can’t reach Agentkit Control.*shortcut/);
  overviewOffline = false;
  await get("refresh").emit("click");
  assert.equal(inventoryReads, 2);
  assert.equal(get("inventory-notice").textContent, "");
  assert.equal(get("notice").textContent, "");
  const vaultToggle = createdElements.find((element) => element.type === "checkbox");
  assert.ok(vaultToggle);
  vaultToggle.checked = false;
  await vaultToggle.emit("change");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(get("vault-review").open, true);
  assert.equal(get("vault-dream-field").hidden, false);
  assert.equal(get("vault-review-apply").disabled, true);
  assert.match(get("vault-review-summary").textContent, /Disable Vault for Claude Code/);
  get("vault-dream-choice").value = "none";
  await get("vault-dream-preview").emit("click");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(get("vault-review-apply").disabled, false);
  assert.match(get("vault-review-choice").textContent, /Nightly dream: stopped/);
  await get("vault-review-apply").emit("click");
  await new Promise((resolve) => setImmediate(resolve));
  // A finished change closes the review and confirms it in the page instead of leaving a dead Apply button.
  assert.equal(get("vault-review").open, false);
  assert.equal(get("inventory-notice").textContent, "Disable Vault for Claude Code: done.");
  assert.equal(applyReads, 1);
  const repair = createdElements.find((element) => element.textContent === "Repair Agentkit");
  assert.ok(repair);
  await repair.emit("click");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requestedPlan, { tool: "claude", action: "repair" });
  assert.match(get("vault-review-summary").textContent, /Repair Agentkit for Claude Code/);
  assert.match(get("vault-review-choice").textContent, /Restores Agentkit's managed integration/);
  assert.match(get("vault-review-choice").textContent, /Open a new Claude Code session afterward/);
  assert.equal(applyReads, 1);
  get("vault-review").close();
  malformedSettings = true;
  await pageEvents.emit("control:settings");
  assert.match(get("control-retention").textContent, /invalid response/i);
  malformedSettings = false;

  // Opening Settings twice: the first, slower read must not overwrite the second.
  const first = pageEvents.emit("control:settings");
  await Promise.resolve();
  assert.equal(reads, 1);
  const second = pageEvents.emit("control:settings");
  await Promise.resolve();
  assert.equal(reads, 2);
  await second;
  firstSettingsRead?.({ ok: true, json: async () => ({ retentionDays: null }) } as Response);
  await first;
  assert.equal(get("control-retention").textContent, "Keeps the last 7 days");
  assert.equal(get("retention-days").value, "7");
  assert.equal(get("day-field").hidden, false);

  get("retention-days").value = "7";
  get("retention-days").valueAsNumber = 7;
  await get("save-settings").emit("click");
  assert.equal(get("control-settings-status").textContent, "Retention saved.");
  const persisted = await authorize("/api/settings");
  assert.equal(persisted.status, 200);
  assert.deepEqual(await persisted.json(), { retentionDays: 7 });

  get("retention-days").valueAsNumber = Number.MAX_SAFE_INTEGER;
  get("retention-days").value = String(Number.MAX_SAFE_INTEGER);
  await assert.doesNotReject(get("retention-days").emit("input"));
  assert.equal(get("cutoff").textContent, "");
  assert.equal(get("save-settings").disabled, false);
  await get("save-settings").emit("click");
  assert.deepEqual(await (await authorize("/api/settings")).json(), { retentionDays: Number.MAX_SAFE_INTEGER });
});

test("reopening Settings while a retention save is in flight waits for the save, then shows the saved value", async (t: TestContext) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit dashboard settings race "));
  const dashboard = await startDashboard({ stateDirectory });
  t.after(async () => {
    await dashboard.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(dashboard.url);
  const networkFetch = globalThis.fetch.bind(globalThis);
  const html = await (await networkFetch(dashboard.url)).text();
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const elements = new Map<string, Element>();
  const get = (id: string) => {
    if (!ids.has(id)) throw new Error(`Dashboard references missing control id: ${id}`);
    const existing = elements.get(id);
    if (existing) return existing;
    const created = new Element();
    elements.set(id, created);
    return created;
  };
  let reads = 0;
  let pendingRead: ((response: Response) => void) | undefined;
  let pendingSave: ((response: Response) => void) | undefined;
  const fetch = async (path: string, options: RequestInit = {}) => {
    if (path === "/api/settings" && options.method === "PUT") {
      return new Promise<Response>((resolve) => { pendingSave = resolve; });
    }
    if (path === "/api/settings" && ++reads === 2) {
      return new Promise<Response>((resolve) => { pendingRead = resolve; });
    }
    const token = url.hash.slice(1);
    return networkFetch(new URL(path, url), {
      ...options, headers: { authorization: `Bearer ${token}`, ...options.headers },
    });
  };
  const pageEvents = new Element();
  const document = {
    hidden: false,
    activeElement: null,
    getElementById: get,
    createElement: () => new Element(),
    createDocumentFragment: () => new Element(),
    addEventListener: (name: string, listener: (event: any) => unknown) => pageEvents.addEventListener(name, listener),
  };
  t.after(loadClient(document, { hash: url.hash, href: url.href }, fetch));

  await pageEvents.emit("control:settings");
  assert.equal(get("control-retention").textContent, "Keeps activity indefinitely");
  get("retention-days").value = "7";
  get("retention-days").valueAsNumber = 7;
  const saving = get("save-settings").emit("click");
  await Promise.resolve();
  assert.equal(get("save-settings").disabled, true);

  const reopening = pageEvents.emit("control:settings");
  await Promise.resolve();
  assert.equal(reads, 1, "the reload waits for the save");
  pendingSave?.({ ok: true, json: async () => ({ retentionDays: 7 }) } as Response);
  await saving;
  for (let attempt = 0; attempt < 10 && reads < 2; attempt++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads, 2);
  pendingRead?.({ ok: true, json: async () => ({ retentionDays: 7 }) } as Response);
  await reopening;
  assert.equal(get("control-retention").textContent, "Keeps the last 7 days");
  assert.equal(get("save-settings").disabled, false);
});

test("repeated timeline navigation during a pending request stays on a valid page", async (t: TestContext) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit dashboard pagination race "));
  const start = Date.now() - 101;
  writeEvents(Array.from({ length: 101 }, (_, at) => ({
    at: start + at, host: "codex" as const, session: "many-events", kind: "tool" as const, phase: "end" as const, name: "shell",
  })), stateDirectory);
  const dashboard = await startDashboard({ stateDirectory });
  t.after(async () => {
    await dashboard.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(dashboard.url);
  const networkFetch = globalThis.fetch.bind(globalThis);
  const html = await (await networkFetch(dashboard.url)).text();
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const elements = new Map<string, Element>();
  const get = (id: string) => {
    if (!ids.has(id)) throw new Error(`Dashboard references missing control id: ${id}`);
    const existing = elements.get(id);
    if (existing) return existing;
    const created = new Element();
    elements.set(id, created);
    return created;
  };
  const timelinePages: string[] = [];
  let blockPageZero = false;
  let releaseBlocked: ((response: Response) => void) | undefined;
  const token = url.hash.slice(1);
  const fetch = async (path: string, options: RequestInit = {}) => {
    const requestUrl = new URL(path, url);
    if (requestUrl.pathname === "/api/session") {
      const page = requestUrl.searchParams.get("page") ?? "0";
      timelinePages.push(page);
      if (page === "0" && blockPageZero) {
        blockPageZero = false;
        return new Promise<Response>((resolve) => { releaseBlocked = resolve; });
      }
    }
    return networkFetch(requestUrl, {
      ...options, headers: { authorization: `Bearer ${token}`, ...options.headers },
    });
  };
  const document = {
    hidden: false,
    activeElement: null,
    getElementById: get,
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element(),
    addEventListener() {},
  };
  get("host").value = "";
  t.after(loadClient(document, { hash: url.hash, href: url.href }, fetch));

  for (let attempt = 0; attempt < 20 && !get("sessions").children.length; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.equal(get("sessions").children.length, 1, get("notice").textContent);
  const sessionButton = get("sessions").children[0] as Element;
  await sessionButton.emit("click");
  await get("event-previous").emit("click");
  assert.equal(get("event-next").disabled, false);

  blockPageZero = true;
  const firstNavigation = get("event-next").emit("click");
  await Promise.resolve();
  const secondNavigation = get("event-next").emit("click");
  await secondNavigation;
  const pageZero = await networkFetch(new URL(`/api/session?host=codex&session=many-events&range=7&page=0`, url), {
    headers: { authorization: `Bearer ${token}` },
  });
  releaseBlocked?.(pageZero);
  await firstNavigation;
  assert.deepEqual(timelinePages.slice(-2), ["0", "0"]);
});

test("installation status refreshes quietly on the timer and when the page becomes visible", async (t: TestContext) => {
  // A Codex restart records a new running version in telemetry. The page must pick it up without a reload.
  const stateDirectory = await mkdtemp(join(tmpdir(), "agentkit dashboard client "));
  const dashboard = await startDashboard({ stateDirectory });
  t.after(async () => {
    await dashboard.close();
    await rm(stateDirectory, { recursive: true, force: true });
  });
  const url = new URL(dashboard.url);
  const networkFetch = globalThis.fetch.bind(globalThis);
  const html = await (await networkFetch(dashboard.url)).text();
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  const elements = new Map<string, Element>();
  const get = (id: string) => {
    if (!ids.has(id)) throw new Error(`Dashboard references missing control id: ${id}`);
    const existing = elements.get(id) ?? new Element();
    elements.set(id, existing);
    return existing;
  };
  const token = url.hash.slice(1);
  const observed: Array<string | undefined> = [];
  const notices: string[] = [];
  let running = "0.27.3";
  const fetch = async (path: string, options: RequestInit = {}) => {
    if (path === "/api/inventory") {
      notices.push(get("inventory-notice").textContent);
      return { ok: true, status: 200, json: async () => ({ agentkit: { version: "0.27.4" }, globalSelection: { features: [], offered: [] },
        tools: [{ id: "codex", detected: true, enrolled: true, delivery: "plugin", status: "current", actions: [], features: [],
          version: { value: "0.27.4", status: "current" }, runningVersion: { value: running, observedAt: 1 } }] }) } as Response;
    }
    return networkFetch(new URL(path, url), { ...options, headers: { authorization: `Bearer ${token}`, ...options.headers } });
  };
  const documentListeners = new Map<string, () => unknown>();
  const document = {
    hidden: false,
    activeElement: null,
    getElementById: get,
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element(),
    addEventListener(name: string, listener: () => unknown) { documentListeners.set(name, listener); },
  };
  get("range").value = "7";
  get("host").value = "";
  const timers: Array<() => void> = [];
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
  t.after(startDashboardClient({
    document: document as unknown as Document, location: { hash: url.hash, href: url.href } as Location,
    fetch: fetch as typeof globalThis.fetch,
    setInterval: (handler: () => void) => { timers.push(handler); return timers.length; }, clearInterval: () => {},
    onInventory: (inventory) => { observed.push(inventory.tools[0]?.runningVersion?.value); },
  }));
  await settle();
  assert.deepEqual(observed, ["0.27.3"]);

  running = "0.27.4";
  for (const tick of timers) tick();
  await settle();
  assert.equal(observed.at(-1), "0.27.4");

  running = "0.27.5";
  document.hidden = true;
  documentListeners.get("visibilitychange")?.();
  document.hidden = false;
  documentListeners.get("visibilitychange")?.();
  await settle();
  assert.equal(observed.at(-1), "0.27.5");
  // Background refreshes keep the page still: only the first load announces itself.
  assert.deepEqual(notices.slice(1).filter(Boolean), []);
});

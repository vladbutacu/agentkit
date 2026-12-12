// @ts-check
import { drawSkillInsights, drawAdoptionTrend, drawReferences, loadEvaluation } from "./skill-insights.js";
import { drawHeatmap, heatLabel } from "./heatmap.js";
import { renderInventory } from "./inventory-view.js";
import { startVaultControls } from "./dashboard-vault.js";
import { skillNames, isSessionReview, isOverviewResponse, isSessionResponse, isRetentionSettings } from "./contracts.mjs";

/** @typedef {import("./contracts.mjs").OverviewResponse} OverviewResponse */
/** @typedef {import("./contracts.mjs").SessionSummary} SessionSummary */
/** @typedef {import("./contracts.mjs").DashboardEvent} DashboardEvent */
/** @typedef {import("./contracts.mjs").SkillOrigins} SkillOrigins */
/** @typedef {import("./contracts.mjs").Host} Host */

/**
 * @typedef {{ document?: Document, location?: Location, fetch?: typeof globalThis.fetch,
 *   token?: string, onInventory?: (inventory: import("./inventory-view.js").Inventory, callbacks: {onVaultChange: (tool: string, enabled: boolean) => void, onToolAction: (choice: import("./inventory-view.js").ToolChoice) => void, refreshInventory: () => Promise<void>}) => void, setInterval?: (handler: () => void, milliseconds: number) => number, clearInterval?: (timer: number) => void }} DashboardClientContext
 */

/** @param {DashboardClientContext} [context] */
export function startDashboardClient(context = {}) {
const document = context.document ?? globalThis.document;
const location = context.location ?? globalThis.location;
const fetch = context.fetch ?? globalThis.fetch;
const setInterval = context.setInterval ?? ((handler, milliseconds) =>
  /** @type {number} */ (/** @type {unknown} */ (globalThis.setInterval(handler, milliseconds))));
const clearInterval = context.clearInterval ?? ((timer) => globalThis.clearInterval(timer));
const listeners = new AbortController();
/** @param {EventTarget} target @param {string} event @param {EventListener} handler */
const listen = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal });

/** @param {string} id */
const byId = (id) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Dashboard is missing control ${id}.`);
  return node;
};
/** @param {string} id @param {string} value */
const write = (id, value) => { byId(id).textContent = value; };
/** @param {string} id */
const input = (id) => /** @type {HTMLInputElement} */ (byId(id));
/** @param {string} id */
const select = (id) => /** @type {HTMLSelectElement} */ (byId(id));
/** @param {string} id */
const dialog = (id) => /** @type {HTMLDialogElement} */ (byId(id));
/** @param {string} id */
const button = (id) => /** @type {HTMLButtonElement} */ (byId(id));
/** @type {Record<Host, string>} */
const hostNames = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", kiro: "Kiro", pi: "Pi", opencode: "OpenCode", kilo: "Kilo", vibe: "Mistral Vibe", freehand: "Freehand" };
/** @type {Partial<Record<DashboardEvent["kind"], string>>} */
const kinds = { skill: "Skill use", "skill-access": "Skill file read", command: "Command", subagent: "Subagent start", "reference-read": "Reference read", "subagent-reference": "Subagent reference read", "plugin-version": "Plugin version" };
/** @type {Record<string, string>} */
const tools = { shell: "Shell", read: "Read", write: "Write", search: "Search", network: "Network",
  mcp: "MCP", subagent: "Subagent", skill: "Skill", other: "Other" };
const formatNumber = new Intl.NumberFormat();
const formatDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const localTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = 86_400_000;
const token = context.token ?? location.hash.slice(1);
const settings = dialog("settings");
const detail = dialog("session-detail");
const inventoryRoot = byId("inventory-tools");
const reviewToolAction = startVaultControls({ api, byId, write, button, select, dialog, document, listen, refreshInventory: () => refreshInventory() });

/** @param {{quiet?: boolean}} [options] A quiet refresh runs in the background and does not announce itself. */
async function refreshInventory({ quiet = false } = {}) {
  const notice = byId("inventory-notice");
  if (!quiet) {
    notice.classList.toggle("error", false);
    notice.textContent = "Refreshing installation status…";
  }
  try {
    const response = await api("/api/inventory", isInventoryResponse);
    /** @param {string} tool @param {boolean} enabled */
    const onVaultChange = (tool, enabled) => reviewToolAction({ tool, enabled });
    if (context.onInventory) context.onInventory(response, { onVaultChange, onToolAction: reviewToolAction, refreshInventory });
    else renderInventory(document, inventoryRoot, response, onVaultChange, reviewToolAction);
    notice.classList.toggle("error", false);
    notice.textContent = "";
  } catch (error) {
    notice.textContent = error instanceof Error ? error.message : "Could not load installation status.";
    notice.classList.toggle("error", true);
  }
}
void refreshInventory();
/** Background refresh, skipped while the person is working in the tool table or a dialog. */
function refreshInventoryQuietly() {
  if (document.hidden || detail.open || byId("control-tool-table").contains(document.activeElement) ||
      inventoryRoot.contains(document.activeElement)) return;
  void refreshInventory({ quiet: true });
}

/** @param {unknown} value @returns {value is {agentkit:{version:string,source?:string},globalSelection:{features:string[],offered:string[]},tools:Array<{id:string,detected:boolean,enrolled:boolean,delivery:string|null,status?:string,features:Array<{id:string,status:string}>,version:{value:string,status:string}|null,runningVersion:{value:string,observedAt:number}|null}>}} */
function isInventoryResponse(value) {
  return value !== null && typeof value === "object" && "agentkit" in value && "tools" in value && Array.isArray(value.tools);
}

/** @type {OverviewResponse | undefined} */
let overview;
let snapshot = "";
/** @type {{at:number,band:number}|null} */
let selectedCell = null;
let heatSnapshot = "";
let page = 0;
/** @type {AbortController | undefined} */
let overviewRequest;
/** @type {SessionSummary | undefined} */
let currentSession;
/** @type {number | undefined} */
let eventPage;
/** @type {AbortController | undefined} */
let detailRequest;
/** @type {AbortController | undefined} */
let settingsRequest;
/** @type {Promise<void> | undefined} */
let retentionSave;
let active = true;

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [value] @param {string} [className] @returns {HTMLElementTagNameMap[K]} */
function element(tag, value = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

/** @param {number} milliseconds */
function formatDuration(milliseconds) {
  if (milliseconds < 1_000) return `${formatNumber.format(Math.round(milliseconds))} ms`;
  if (milliseconds < 60_000) return `${formatDecimal.format(milliseconds / 1000)} s`;
  const seconds = Math.round(milliseconds / 1000);
  return `${formatNumber.format(Math.floor(seconds / 60))}m ${seconds % 60}s`;
}

/** @param {number} count @param {string} label @param {string} [pluralLabel] */
function plural(count, label, pluralLabel = `${label}s`) {
  return `${formatNumber.format(count)} ${count === 1 ? label : pluralLabel}`;
}

/** @param {SkillOrigins} origins @param {boolean} reportsAgentSelections */
function originsText(origins, reportsAgentSelections) {
  const agent = reportsAgentSelections
    ? `${formatNumber.format(origins.agent)} agent-selected`
    : "Agent selection unavailable";
  let text = `${formatNumber.format(origins.manual)} manual · ${agent}`;
  if (origins.unknown) text += ` · ${formatNumber.format(origins.unknown)} unknown`;
  return text;
}

/** @template T @param {string} path @param {(value: unknown) => value is T} predicate @param {RequestInit} [options] @returns {Promise<T>} */
async function api(path, predicate, options = {}) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Open the dashboard using its launch link.");
  const { headers, ...rest } = options;
  let response;
  try {
    response = await fetch(path, { ...rest, headers: { authorization: `Bearer ${token}`, ...headers } });
  } catch (error) {
    if (rest.signal?.aborted || !(error instanceof TypeError)) throw error;
    throw new Error("Can’t reach Agentkit Control. Reopen it from the Agentkit Control shortcut.", { cause: error });
  }
  if ((!rest.method || rest.method === "GET") && (response.status === 401 || response.status === 403)) {
    throw new Error("This Control session expired. Reopen Agentkit Control from the shortcut.");
  }
  /** @type {unknown} */
  const value = await response.json();
  if (!response.ok) {
    const message = value !== null && typeof value === "object" && !Array.isArray(value) &&
      "error" in value && typeof value.error === "string" ? value.error : `Request failed (${response.status}).`;
    const error = new Error(message);
    if (value !== null && typeof value === "object" && "dreamRequired" in value && value.dreamRequired === true) {
      Object.assign(error, { dreamRequired: true });
    }
    throw error;
  }
  if (!predicate(value)) throw new Error("The dashboard returned an invalid response.");
  return value;
}

/** @param {string} id @param {string} [message] @param {boolean} [error] */
function showNotice(id, message = "", error = false) {
  const notice = byId(id);
  notice.textContent = message;
  notice.classList.toggle("error", error);
}

/** @param {Pick<OverviewResponse, "actions" | "reportsAgentSelections">} data */
function drawActions({ actions, reportsAgentSelections }) {
  const filter = select("action-kind");
  const agentOption = filter.querySelector('[value="agent"]');
  if (!agentOption) throw new Error("Dashboard is missing the agent action filter.");
  /** @type {HTMLOptionElement} */ (agentOption).disabled = !reportsAgentSelections;
  if (!reportsAgentSelections && filter.value === "agent") filter.value = "skill";
  const kind = filter.value;
  const origin = kind === "manual" || kind === "agent" ? kind : "";
  const matches = actions.filter((action) => !kind || action.kind === kind || (origin && action.origins?.[origin]))
    .map((action) => ({ ...action, shownCount: origin ? action.origins?.[origin] ?? 0 : action.count }))
    .sort((left, right) => right.shownCount - left.shownCount || left.name.localeCompare(right.name));
  const max = matches[0]?.shownCount || 1;
  const total = matches.reduce((sum, action) => sum + action.shownCount, 0);
  const visible = matches.map(({ name, kind, origins, shownCount }) => {
    const row = element("li", "", "action-row");
    const details = element("div");
    const meta = origins ? `${kinds[kind]} · ${originsText(origins, reportsAgentSelections)}` : kinds[kind];
    details.append(element("span", name, "item-label"), element("span", meta, "item-meta"));
    const rail = element("span", "", "rail");
    rail.setAttribute("aria-hidden", "true");
    rail.style.setProperty("--share", `${100 * shownCount / max}%`);
    rail.append(element("span"));
    row.tabIndex = 0;
    row.dataset.tip = `${formatDecimal.format(shownCount * 100 / total)}% of the ${plural(total, "observation")} in this view`;
    row.setAttribute("aria-label", `${name}, ${meta}, ${shownCount}. ${row.dataset.tip}`);
    row.append(details, rail, element("strong", formatNumber.format(shownCount)));
    return row;
  });
  byId("actions").replaceChildren(...visible);
  byId("actions-empty").hidden = Boolean(visible.length);
}

/** @param {OverviewResponse} data */
function drawSessions(data) {
  const rows = data.sessions.map((session) => {
    const row = element("li");
    const button = element("button", "", "session-button");
    button.type = "button";
    const label = element("span");
    label.append(element("span", hostNames[session.host], "host-label"), element("span", session.session.slice(0, 8), "session-id"));
    if (select("work-filter").value) label.append(element("span", session.review ? reviewLabel(session.review) : session.reads ? "Skill file read" : "No skill evidence", "item-meta"));
    button.append(label, element("span", localDate.format(session.last), "session-time"),
      element("span", formatNumber.format(session.turns)), element("span", session.medianTurnMs == null ? "—" : formatDuration(session.medianTurnMs)));
    button.addEventListener("click", () => {
      button.dataset.selected = "true";
      openSession(session);
    });
    row.append(button);
    return row;
  });
  byId("sessions").replaceChildren(...rows);
  byId("sessions-empty").hidden = Boolean(rows.length);
  const pages = Math.ceil(data.counts.sessions / data.pageSize);
  byId("session-controls").hidden = !data.hasOlder && !data.hasNewer;
  button("session-previous").disabled = !data.hasNewer;
  button("session-next").disabled = !data.hasOlder;
  write("session-page", selectedCell || select("work-filter").value ? `Page ${data.page + 1}` : pages ? `Page ${data.page + 1} of ${pages}` : "");
}

/** @type {{from:number,to:number} | undefined} */
let dateWindow;
/** @type {"name"|"skill"|"count"} */
let referenceSort = "count";
let referenceDirection = -1;
const recentDay = () => Math.floor(Date.now() / day) * day;
/** @param {number} at */
const isoDay = at => new Date(at).toISOString().slice(0, 10);
const ranges = { "1": "Today", "7": "Last 7 days", "30": "Last 30 days", "90": "Last 90 days", all: "All time" };

/** @type {Host[]} */
let clientOptions = [];

/** @param {Host[]} clients */
function updateClientOptions(clients) {
  if (clients.length === clientOptions.length && clients.every((client, i) => client === clientOptions[i])) return;
  const control = select("host");
  const current = control.value;
  clientOptions = clients;
  const all = element("option", "All clients");
  all.value = "";
  control.replaceChildren(all, ...clients.map(client => {
    const option = element("option", hostNames[client]);
    option.value = client;
    return option;
  }));
  control.value = clients.some(client => client === current) ? current : "";
  if (current && !control.value) void refresh(0);
}

function syncFilters() {
  const span = select("range").value;
  write("range-label", dateWindow ? `${isoDay(dateWindow.from)} to ${isoDay(dateWindow.to)}` : ranges[/** @type {keyof typeof ranges} */ (span)] ?? "Last 30 days");
  button("range-back").disabled = !dateWindow && span === "all";
  button("range-forward").disabled = !dateWindow || dateWindow.to >= recentDay();
  button("range-zoom").disabled = !dateWindow && span === "all";
}

/** @param {number} from @param {number} to */
function chooseDates(from, to) {
  to = Math.min(to, recentDay());
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from > to || to - from > 3659 * day) {
    write("range-error", "Choose a range of up to 10 years ending today or earlier.");
    return;
  }
  dateWindow = { from, to };
  input("range-from").value = isoDay(from);
  input("range-to").value = isoDay(to);
  write("range-error", "");
  /** @type {HTMLDetailsElement} */ (byId("range-picker")).open = false;
  syncFilters();
  selectedCell = null;
  void refresh(0);
}

/** @param {string} skill */
function chooseSkill(skill) {
  const filter = select("skill-filter");
  filter.value = filter.value === skill ? "" : skill;
  filter.focus();
  selectedCell = null;
  void refresh(0);
}

function filterParams() {
  const params = new URLSearchParams({ range: select("range").value });
  const host = select("host").value;
  if (host) params.set("host", host);
  const skill = select("skill-filter").value;
  if (skill) params.set("skill", skill);
  if (dateWindow) {
    params.set("from", isoDay(dateWindow.from));
    params.set("to", isoDay(dateWindow.to));
  }
  return params;
}

async function refresh(requestedPage = page) {
  if (!active) return;
  overviewRequest?.abort();
  overviewRequest = new AbortController();
  const { signal } = overviewRequest;
  byId("session-panel").setAttribute("aria-busy", "true");
  const params = filterParams();
  params.set("page", String(requestedPage));
  const work = select("work-filter").value;
  if (work) params.set("work", work);
  if (selectedCell) {
    params.set("bucket", String(selectedCell.at));
    params.set("band", String(selectedCell.band));
  }
  try {
    const data = await api(`/api/overview?${params}`, isOverviewResponse, { signal });
    if (signal.aborted) return;
    page = data.page;
    showNotice("notice", "");
    byId("overview").hidden = false;
    write("updated", `Updated at ${localTime.format(Date.now())}`);
    const next = JSON.stringify([data, selectedCell, params.toString()]);
    if (next === snapshot) return;
    snapshot = next;
    overview = data;
    updateClientOptions(data.availableClients);
    write("session-count", formatNumber.format(Object.values(data.sessionHosts).reduce((sum, count) => sum + count, 0)));
    write("skill-count", formatNumber.format(data.counts.skills));
    drawSkillInsights(document, data, chooseSkill);
    drawReferences(document, data.references, referenceSort, referenceDirection);
    write("command-count", formatNumber.format(data.counts.commands));
    write("subagent-count", formatNumber.format(data.counts.subagents));
    write("turn-count", formatNumber.format(data.performance.turns));
    write("turn-median", data.performance.medianTurnMs === null ? "—" : formatDuration(data.performance.medianTurnMs));
    write("timing-coverage", `${formatNumber.format(data.performance.timedTurns)} of ${plural(data.performance.turns, "turn")} timed`);
    write("failure-count", data.performance.knownToolOutcomes ? `${formatNumber.format(data.performance.failures)} / ${formatNumber.format(data.performance.knownToolOutcomes)}` : "—");
    const nextHeat = JSON.stringify([data.heatmap, data.heatmapIntervalMs, selectedCell]);
    if (heatSnapshot !== nextHeat) {
      heatSnapshot = nextHeat;
      drawHeatmap(document, byId("heat-chart"), byId("heat-readout"), data, selectedCell, (at, band) => {
        select("work-filter").value = "";
        selectedCell = { at, band };
        write("session-filter", "Loading matching sessions…");
        button("clear-cell").hidden = false;
        void refresh(0).then(() => { if (selectedCell?.at === at && selectedCell.band === band) button("clear-cell").focus(); });
      });
    }
    button("clear-cell").hidden = !selectedCell;
    write("session-filter", selectedCell ? heatLabel(selectedCell.at, data.heatmapIntervalMs, selectedCell.band) : "");
    const { reviewed, expected, unnecessary, unobservable, uncertain } = data.assessments;
    write("review-summary", reviewed ? `${reviewed} reviewed · ${unnecessary} unnecessary · ${unobservable} visibility limited · ${uncertain} unclear` : "");
    byId("expected-skills").replaceChildren(...Object.entries(expected).sort((a,b) => b[1] - a[1]).map(([skill,count]) => element("li", `${skill} expected in ${plural(count, "reviewed session")}`)));
    write("reads-only", formatNumber.format(data.workEvidence.readsOnly));
    write("no-evidence", formatNumber.format(data.workEvidence.noEvidence));
    drawAdoptionTrend(document, data, select("host").value, chooseDates);
    write("tool-count", formatNumber.format(data.performance.tools));
    const tokensAvailable = data.performance.tokens !== null && data.performance.tokenSamples > 0;
    write("token-count", tokensAvailable ? formatNumber.format(data.performance.tokens ?? 0) : "Unavailable");
    write("token-coverage", tokensAvailable ? plural(data.performance.tokenSamples, "sampled turn") : "");
    drawActions(data);
    drawSessions(data);
  } catch (error) {
    if (!signal.aborted) showNotice("notice", error instanceof Error ? error.message : "Could not load the dashboard.", true);
  } finally {
    if (!signal.aborted) byId("session-panel").setAttribute("aria-busy", "false");
  }
}

/** @param {DashboardEvent} event */
function eventLabel(event) {
  if (event.kind === "session") return `Session ${event.phase === "end" ? "ended" : "started"}`;
  if (event.kind === "turn") return "Turn ended";
  if (event.kind === "tool") return `${tools[event.name ?? "other"] ?? "Other"} tool`;
  let kind = kinds[event.kind];
  if (event.kind === "subagent" && event.phase === "end") kind = "Subagent stop";
  return event.name && event.name !== "other" ? `${kind ?? "Activity"} · ${event.name}` : kind ?? "Activity";
}

/** @param {DashboardEvent} event */
function drawEvent(event) {
  const row = element("li", "", "event-row");
  const label = element("div");
  label.append(element("span", eventLabel(event), "item-label"));
  const meta = [];
  if (event.origin) meta.push(event.origin === "manual" ? "Manual" : "Agent-selected");
  if (event.outcome === "failure") meta.push("Failed");
  if (event.outcome === "success") meta.push(event.kind === "tool" ? "Succeeded" : "Completed");
  if (event.durationMs !== undefined) meta.push(formatDuration(event.durationMs));
  if (event.tokens !== undefined) meta.push(plural(event.tokens, "token"));
  if (meta.length) label.append(element("span", meta.join(" · "), "item-meta"));
  const time = element("time", localDate.format(event.at));
  time.dateTime = new Date(event.at).toISOString();
  row.append(label, time);
  return row;
}

async function loadSession(requestedPage = eventPage ?? 0) {
  if (!currentSession) return;
  detailRequest?.abort();
  detailRequest = new AbortController();
  const { signal } = detailRequest;
  const params = filterParams();
  params.set("session", currentSession.session);
  params.set("host", currentSession.host);
  params.set("page", String(requestedPage));
  showNotice("detail-status", "Loading session activity…");
  try {
    const result = await api(`/api/session?${params}`, isSessionResponse, { signal });
    if (signal.aborted) return;
    eventPage = result.page;
    byId("event-list").replaceChildren(...result.events.map(drawEvent));
    byId("event-controls").hidden = !result.hasOlder && !result.hasNewer;
    button("event-previous").disabled = !result.hasOlder;
    button("event-next").disabled = !result.hasNewer;
    showNotice("detail-status", result.events.length ? "" : "No events on this page.");
  } catch (error) {
    if (!signal.aborted) showNotice("detail-status", error instanceof Error ? error.message : "Could not load session activity.", true);
  }
}

/** @param {SessionSummary} session */
function openSession(session) {
  currentSession = session;
  eventPage = 0;
  write("detail-session", `${hostNames[session.host]} · ${session.session.slice(0, 8)}`);
  byId("event-list").replaceChildren();
  byId("event-controls").hidden = true;
  byId("review-form").hidden = Boolean(session.calls || !(session.turns || session.tools || session.actions > session.reads));
  select("review-reason").value = session.review?.reason ?? "";
  select("review-skill").replaceChildren(...skillNames.map(name => { const opt = element("option", name); opt.value = name; return opt; }));
  select("review-skill").value = session.review?.skill ?? skillNames[0];
  byId("review-skill-label").hidden = session.review?.reason !== "skill-expected";
  write("review-status", session.review ? reviewLabel(session.review) : "");
  write("review-evidence", `${plural(session.turns, "completed turn")} · ${plural(session.tools, "completed tool call")} · ${plural(session.reads, "skill file read")}. No confirmed skill invocation in this period.`);
  detail.showModal();
  void loadSession();
}

/** @param {import("./contracts.mjs").SessionReview} review */
function reviewLabel(review) {
  return review.reason === "skill-expected" ? `Expected skill: ${review.skill}` : { unnecessary: "No skill needed", unobservable: "Insufficient host visibility", uncertain: "Reason unclear" }[review.reason];
}

listen(byId("review-reason"), "change", () => { byId("review-skill-label").hidden = select("review-reason").value !== "skill-expected"; });
let savingReview = false;
listen(byId("review-form"), "submit", async event => {
  event.preventDefault();
  const session = currentSession;
  if (!session || savingReview) return;
  const reason = select("review-reason").value;
  const review = { reason, skill: reason === "skill-expected" ? select("review-skill").value : null };
  if (!isSessionReview(review)) return;
  savingReview = true;
  try {
    const params = new URLSearchParams({host: session.host, session: session.session});
    await api(`/api/review?${params}`, isSessionReview, {method:"PUT", headers:{"content-type":"application/json"}, body:JSON.stringify(review)});
    session.review = review;
    if (currentSession === session) write("review-status", "Assessment saved.");
    void refresh();
  } catch (error) {
    if (currentSession === session) write("review-status", error instanceof Error ? error.message : "Could not save your assessment.");
  } finally { savingReview = false; }
});
function previewCutoff() {
  const limited = select("retention-mode").value === "limited";
  const days = input("retention-days");
  byId("day-field").hidden = !limited;
  days.disabled = !limited;
  days.required = limited;
  const canPreview = limited && Number.isSafeInteger(days.valueAsNumber) && days.checkValidity();
  const date = canPreview ? new Date(Date.now() - days.valueAsNumber * day) : undefined;
  const cutoff = date && Number.isFinite(date.getTime()) ? localDate.format(date) : "";
  write("cutoff", cutoff ? `Saving this limit permanently deletes events recorded before ${cutoff}.` : "");
}

listen(button("refresh"), "click", () => Promise.all([refresh(), refreshInventory()]));
listen(button("clear-cell"), "click", () => { selectedCell = null; void refresh(0); });
listen(byId("work-filter"), "change", () => { selectedCell = null; void refresh(0); });
for (const [id, filter] of /** @type {const} */ ([["open-reads", "reads-only"], ["open-neither", "no-evidence"]])) {
  listen(byId(id), "click", event => {
    event.preventDefault();
    select("work-filter").value = filter;
    selectedCell = null;
    byId("session-panel").focus();
    void refresh(0);
  });
}
listen(byId("filters"), "change", event => {
  const target = /** @type {HTMLElement|null} */ (event.target);
  if (target?.id === "range-from" || target?.id === "range-to") return;
  if (target?.id === "range") {
    dateWindow = undefined;
    /** @type {HTMLDetailsElement} */ (byId("range-picker")).open = false;
  }
  syncFilters();
  selectedCell = null;
  void refresh(0);
});
listen(button("range-apply"), "click", () => chooseDates(Date.parse(input("range-from").value), Date.parse(input("range-to").value)));
for (const [id, delta] of /** @type {const} */ ([["back",-1],["forward",1],["zoom",0]])) {
  listen(button(`range-${id}`), "click", () => {
    const right = dateWindow?.to ?? recentDay();
    const left = dateWindow?.from ?? right - (Number(select("range").value) - 1) * day;
    const width = right - left + day;
    if (delta === 0) chooseDates(Math.max(0, right - Math.min(3660 * day, width * 2) + day), right);
    else {
      const shifted = Math.min(right + delta * width, recentDay());
      chooseDates(Math.max(0, shifted - width + day), shifted);
    }
  });
}
for (const key of /** @type {const} */ (["name", "skill", "count"])) {
  listen(button(`ref-${key}-sort`), "click", () => {
    referenceDirection = key === referenceSort ? -referenceDirection : key === "count" ? -1 : 1;
    referenceSort = key;
    if (overview) drawReferences(document, overview.references, referenceSort, referenceDirection);
  });
}
listen(byId("filters"), "submit", (event) => event.preventDefault());
listen(byId("eval-file"), "change", () => loadEvaluation(document));
listen(byId("action-kind"), "change", () => { if (overview) drawActions(overview); });
listen(button("session-previous"), "click", () => { void refresh(Math.max(0, page - 1)); });
listen(button("session-next"), "click", () => { void refresh(page + 1); });
listen(button("event-previous"), "click", () => { void loadSession((eventPage ?? 0) + 1); });
listen(button("event-next"), "click", () => { void loadSession(Math.max(0, (eventPage ?? 0) - 1)); });
listen(detail, "close", () => {
  detailRequest?.abort();
  const selected = byId("sessions").querySelectorAll?.("[data-selected]");
  selected?.forEach(node => node.removeAttribute("data-selected"));
});
listen(settings, "close", () => settingsRequest?.abort());

for (const dialog of [settings, detail]) {
  const close = dialog.querySelector("[data-close]");
  if (!close) throw new Error("Dashboard dialog is missing its close control.");
  listen(close, "click", () => dialog.close());
}
listen(byId("settings-open"), "click", async () => {
  settingsRequest?.abort();
  settingsRequest = new AbortController();
  const { signal } = settingsRequest;
  button("save-settings").disabled = true;
  select("retention-mode").disabled = true;
  byId("day-field").hidden = true;
  showNotice("settings-status", "Loading retention settings…");
  settings.showModal();
  try {
    if (retentionSave) await retentionSave;
    if (signal.aborted || !settings.open) return;
    const { retentionDays } = await api("/api/settings", isRetentionSettings, { signal });
    if (signal.aborted || !settings.open) return;
    select("retention-mode").value = retentionDays === null ? "indefinite" : "limited";
    input("retention-days").value = retentionDays === null ? "" : String(retentionDays);
    previewCutoff();
    select("retention-mode").disabled = false;
    button("save-settings").disabled = false;
    showNotice("settings-status");
    byId("retention-mode").focus();
  } catch (error) {
    if (!signal.aborted) showNotice("settings-status", error instanceof Error ? error.message : "Could not load retention settings.", true);
  }
});
listen(select("retention-mode"), "change", previewCutoff);
listen(input("retention-days"), "input", previewCutoff);
listen(byId("settings-form"), "submit", async (event) => {
  event.preventDefault();
  if (retentionSave) return;
  const request = settingsRequest;
  const isCurrent = () => request !== undefined && settingsRequest === request && !request.signal.aborted && settings.open;
  button("save-settings").disabled = true;
  const retentionDays = select("retention-mode").value === "indefinite" ? null : input("retention-days").valueAsNumber;
  let saving = Promise.resolve();
  saving = (async () => {
    try {
      await api("/api/settings", isRetentionSettings, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retentionDays }),
      });
      if (isCurrent()) showNotice("settings-status", "Retention saved.");
      if (active) void refresh();
    } catch (error) {
      if (isCurrent()) showNotice("settings-status", error instanceof Error ? error.message : "Could not save retention settings.", true);
    } finally {
      if (isCurrent()) button("save-settings").disabled = false;
      if (retentionSave === saving) retentionSave = undefined;
    }
  })();
  retentionSave = saving;
  await saving;
});

void refresh();
const timer = setInterval(() => {
  if (!document.hidden && !detail.open && !byId("sessions").contains(document.activeElement)) void refresh();
  refreshInventoryQuietly();
}, 30_000);
listen(document, "visibilitychange", () => {
  if (!document.hidden && !detail.open) void refresh();
  refreshInventoryQuietly();
});
return () => {
  active = false;
  clearInterval(timer);
  listeners.abort();
  overviewRequest?.abort();
  detailRequest?.abort();
  settingsRequest?.abort();
};
}

// @ts-check
import { drawSkillInsights, drawAdoptionTrend, drawDeltas, drawReferences, loadEvaluation } from "./skill-insights.js";
import { drawHeatmap, heatLabel } from "./heatmap.js";
import { renderInventory } from "./inventory-view.js";
import { expireSettings } from "./session-token.js";
import { icon } from "./control-icons.js";
import { closeSheet, openSheet, sheetPane, useSheetDocument } from "./control-sheet.js";
import { startTurnReview } from "./turn-review-ui.js";
import { startVaultControls } from "./dashboard-vault.js";
import { formatPiRate, skillNames, isSessionReview, isOverviewResponse, isSessionResponse, isRetentionSettings } from "./contracts.mjs";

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
const hostNames = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", kiro: "Kiro", crew: "Kiro Crew", pi: "Pi", opencode: "OpenCode", kilo: "Kilo", vibe: "Mistral Vibe", freehand: "Freehand" };
/** @type {Partial<Record<DashboardEvent["kind"], string>>} */
const kinds = { skill: "Skill use", "skill-access": "Skill file read", command: "Command", subagent: "Subagent start", "reference-read": "Reference read", "subagent-reference": "Subagent reference read", "plugin-version": "Plugin version" };
/** @type {Record<string, string>} */
const tools = { shell: "Shell", read: "Read", write: "Write", search: "Search", network: "Network",
  mcp: "MCP", subagent: "Subagent", skill: "Skill", other: "Other" };
const formatNumber = new Intl.NumberFormat();
const formatDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const localTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const localDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
/** Today and yesterday by name, older days by date, as in the Integrations list. @param {number} at */
const when = at => {
  const day = new Date(at).toDateString();
  const label = day === new Date().toDateString() ? "Today" : day === new Date(Date.now() - 86_400_000).toDateString() ? "Yesterday" : localDay.format(at);
  return `${label}, ${localTime.format(at)}`;
};
const day = 86_400_000;
const token = context.token ?? location.hash.slice(1);
const detail = byId("session-detail");
useSheetDocument(document);
const openDetail = () => sheetPane() === "session-detail";
const inventoryRoot = byId("inventory-tools");
startTurnReview(document, api);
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
  if (document.hidden || openDetail() || byId("control-tool-table").contains(document.activeElement) ||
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
  if (path === "/api/settings" && response.status === 403) expireSettings(document);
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
  const agentOption = /** @type {HTMLOptionElement} */ (filter.querySelector('[value="agent"]'));
  agentOption.disabled = !reportsAgentSelections;
  if (!reportsAgentSelections && filter.value === "agent") filter.value = "skill";
  const kind = filter.value;
  const origin = kind === "manual" || kind === "agent" ? kind : "";
  const matches = actions.filter((action) => !kind || action.kind === kind || (origin && action.origins?.[origin]))
    .map((action) => ({ ...action, shownCount: origin ? /** @type {number} */ (action.origins?.[origin]) : action.count }))
    .sort((left, right) => right.shownCount - left.shownCount || left.name.localeCompare(right.name));
  const max = matches[0]?.shownCount || 1;
  const total = matches.reduce((sum, action) => sum + action.shownCount, 0);
  const visible = matches.map(({ name, kind, origins, shownCount }) => {
    const row = element("div", "", "bar");
    const meta = origins ? `${kinds[kind]} · ${originsText(origins, reportsAgentSelections)}` : kinds[kind];
    const tip = `${formatDecimal.format(shownCount * 100 / total)}% of the ${plural(total, "observation")} in this view`;
    const label = element("span", name, "ell");
    label.title = `${name} · ${meta}`;
    if (!filter.value) label.append(element("small", kinds[kind], "activity-kind"));
    const track = element("span", "", "trk");
    track.setAttribute("aria-hidden", "true");
    const fill = element("i");
    fill.style.width = `${100 * shownCount / max}%`;
    track.append(fill);
    row.tabIndex = 0;
    row.title = tip;
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", `${name}, ${meta}, ${shownCount}. ${tip}`);
    row.append(label, track, element("span", formatNumber.format(shownCount), "n"));
    return row;
  });
  byId("actions").replaceChildren(...visible);
  byId("actions-empty").hidden = Boolean(visible.length);
}

/** @param {OverviewResponse} data */
function drawSessions(data) {
  const rows = data.sessions.map((session) => {
    const row = element("button", "", "lrow srow");
    row.type = "button";
    row.dataset.sheetOpener = "";
    row.dataset.session = session.session;
    if (currentSession?.session === session.session && currentSession.host === session.host && openDetail()) row.setAttribute("aria-selected", "true");
    const id = element("span", session.session.slice(0, 8), "ell mono");
    id.title = session.session;
    if (select("work-filter").value) id.title += ` · ${session.review ? reviewLabel(session.review) : session.reads ? "Skill file read" : "No skill evidence"}`;
    const client = element("span", hostNames[session.host], "t-detail ell session-client");
    const last = element("span", when(session.last), "t-detail nw session-last");
    const turns = element("span", formatNumber.format(session.turns), "mono session-turns");
    const activity = element("span", formatNumber.format(session.actions), "mono session-activity");
    const median = element("span", session.medianTurnMs == null ? "—" : formatDuration(session.medianTurnMs), "mono nw session-median");
    row.setAttribute("aria-description", `${plural(session.turns, "turn")}, ${plural(session.actions, "Agentkit action")}, median turn ${session.medianTurnMs == null ? "unavailable" : median.textContent}`);
    row.append(id, client, last, turns, activity, median, icon("chev-r", "sm", document));
    row.addEventListener("click", () => {
      for (const other of byId("sessions").querySelectorAll("[aria-selected]")) other.removeAttribute("aria-selected");
      row.setAttribute("aria-selected", "true");
      openSession(session);
    });
    return row;
  });
  byId("sessions").replaceChildren(...rows);
  byId("sessions-empty").hidden = Boolean(rows.length);
  const pages = Math.ceil(data.counts.sessions / data.pageSize);
  byId("session-controls").hidden = !data.hasOlder && !data.hasNewer;
  button("session-previous").disabled = !data.hasNewer;
  button("session-next").disabled = !data.hasOlder;
  write("session-page", selectedCell || select("work-filter").value ? `Page ${data.page + 1}` : pages ? `${data.page * data.pageSize + 1}–${data.page * data.pageSize + data.sessions.length} of ${formatNumber.format(data.counts.sessions)}` : "");
}

/** @type {{from:number,to:number} | undefined} */
let dateWindow;
/** @type {"name"|"skill"|"count"} */
let referenceSort = "count";
let referenceDirection = -1;
let referenceIndex = 0;
let referenceQuery = "";
let referenceFilters = "";

function renderReferenceInventory() {
  if (overview) referenceIndex = drawReferences(document, overview.references, referenceSort, referenceDirection, referenceQuery, referenceIndex);
}
const recentDay = () => Math.floor(Date.now() / day) * day;
/** @param {number} at */
const isoDay = at => new Date(at).toISOString().slice(0, 10);

/** @type {Host[]} */
let clientOptions = [];
let range = "30";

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

const preset = select("range-preset");
for (const choice of byId("range").querySelectorAll("button[data-range]")) {
  const option = element("option", choice.textContent);
  option.value = /** @type {string} */ (choice.getAttribute("data-range"));
  preset.append(option);
}
preset.value = range;

function syncFilters() {
  preset.value = dateWindow ? "" : range;
  for (const choice of byId("range").querySelectorAll("button[data-range]")) {
    choice.setAttribute("aria-pressed", String(!dateWindow && /** @type {HTMLElement} */ (choice).dataset.range === range));
  }
  byId("range-custom").setAttribute("aria-pressed", String(Boolean(dateWindow)));
  button("range-back").disabled = !dateWindow && range === "all";
  button("range-forward").disabled = !dateWindow || dateWindow.to >= recentDay();
  button("range-zoom").disabled = !dateWindow && range === "all";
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
  byId("range-picker").hidden = true;
  byId("range-custom").setAttribute("aria-expanded", "false");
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
  const params = new URLSearchParams({ range });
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

/** The same filters over the period of equal length just before this one. Today and All time have no such period.
 * @param {AbortSignal} signal */
async function previousPeriod(signal) {
  if (!dateWindow && (range === "all" || range === "1")) return undefined;
  const right = dateWindow?.to ?? recentDay();
  const left = dateWindow?.from ?? right - (Number(range) - 1) * day;
  const width = right - left + day;
  if (left - width < 0) return undefined;
  const params = filterParams();
  params.set("from", isoDay(left - width));
  params.set("to", isoDay(left - day));
  params.set("page", "0");
  try { return await api(`/api/overview?${params}`, isOverviewResponse, { signal }); }
  catch { return undefined; }
}

/** @param {OverviewResponse} data */
function renderDelegations(data) {
  /** @param {string} id @param {(string | number)[][]} rows @param {number} columns @param {string} empty */
  function fill(id, rows, columns, empty) {
    const body = document.getElementById(id);
    if (!body) return;
    if (!rows.length) {
      const row = element("tr");
      const cell = element("td", empty);
      cell.colSpan = columns;
      row.append(cell);
      body.replaceChildren(row);
      return;
    }
    body.replaceChildren(...rows.map(values => {
      const row = element("tr");
      row.append(...values.map(value => element("td", String(value))));
      return row;
    }));
  }
  const adoption = document.getElementById("delegation-adoption");
  if (adoption) adoption.hidden = data.delegationWeeks === undefined;
  const weeks = data.delegationWeeks ?? [];
  const scale = document.getElementById("delegation-scale");
  if (scale) scale.hidden = !weeks.length;
  const peak = weeks.reduce((max, week) => week.sessions ? Math.max(max, 100 * week.replySessions / week.sessions) : max, 0);
  const limit = [1, 5, 10, 25, 50, 100].find(tick => tick >= peak) ?? 100;
  const axis = document.getElementById("delegation-limit");
  if (axis) axis.textContent = `${limit}%`;
  const latest = weeks[0];
  const sessions = latest?.sessions ?? 0;
  const replies = latest?.replySessions ?? 0;
  const rate = document.getElementById("delegation-rate");
  const count = document.getElementById("delegation-count");
  if (rate) rate.textContent = formatPiRate(replies, sessions);
  if (count) count.textContent = latest && sessions ? `${replies.toLocaleString()} of ${sessions.toLocaleString()} Codex sessions received a Pi reply · week of ${new Date(latest.at).toISOString().slice(0, 10)}${latest.partial ? " (partial)" : ""}` :
    latest ? "No recorded Codex sessions in the latest tracked week." : "No tracked weeks in this range.";
  const chart = document.getElementById("delegation-chart");
  if (chart) {
    const rows = weeks.map(week => {
      const row = element("div");
      row.className = "delegation-week";
      row.setAttribute("role", "listitem");
      const date = new Date(week.at).toISOString().slice(0, 10);
      const label = element("span", week.partial ? date + " · partial" : date);
      const track = element("span");
      track.className = "delegation-track";
      track.setAttribute("aria-hidden", "true");
      const bar = element("span");
      bar.className = "delegation-bar";
      bar.style.width = `${week.sessions ? 100 * week.replySessions / week.sessions * 100 / limit : 0}%`;
      track.append(bar);
      const value = element("span", week.sessions ? `${formatPiRate(week.replySessions, week.sessions)} · ${formatNumber.format(week.replySessions)}/${formatNumber.format(week.sessions)}` : "No sessions");
      value.className = "delegation-value";
      row.append(label, track, value);
      return row;
    });
    chart.hidden = !rows.length;
    chart.replaceChildren(...rows);
  }
  const details = document.getElementById("delegation-details");
  if (details) details.hidden = !weeks.length;
  fill("delegation-weeks", weeks.map(week => [
    new Date(week.at).toISOString().slice(0, 10) + (week.partial ? " (partial)" : ""),
    week.attempts, week.failures, week.incomplete, week.unlinked,
    week.medianMs === null ? "Unavailable" : formatDuration(week.medianMs)
  ]), 6, "No Pi activity recorded in this range.");
  const models = data.delegationModels ?? [];
  /** @param {Pick<typeof models[number], "successes" | "failures" | "endedUnknown" | "incomplete">} model */
  function outcomes(model) {
    return [[model.successes, "succeeded"], [model.failures, "failed"],
      [model.endedUnknown, "outcome unknown"], [model.incomplete, "incomplete"]]
      .filter(([count]) => count).map(([count, label]) => `${formatNumber.format(Number(count))} ${label}`).join(", ");
  }
  /** @param {typeof models[number]} model */
  function modelRow(model) {
    return [model.delegate === "pi" ? "Pi" : "Native", model.requested ?? "Unknown", model.observed ?? "Unknown",
      formatNumber.format(model.count), outcomes(model), model.medianMs === null ? "Unknown" : formatDuration(model.medianMs)];
  }
  fill("delegation-models", models.filter(model => !model.historical).map(modelRow), 6, "No tracked delegations in this range.");
  const historical = models.filter(model => model.historical);
  const historyBody = document.getElementById("delegation-history");
  const historySection = document.getElementById("delegation-history-section");
  if (historySection) historySection.hidden = !historical.length;
  if (historyBody) {
    const totals = historical.reduce((sum, row) => ({
      count: sum.count + row.count, successes: sum.successes + row.successes, failures: sum.failures + row.failures,
      endedUnknown: sum.endedUnknown + row.endedUnknown, incomplete: sum.incomplete + row.incomplete
    }), { count: 0, successes: 0, failures: 0, endedUnknown: 0, incomplete: 0 });
    historyBody.textContent = `${plural(totals.count, "run")} · ${outcomes(totals)}`;
  }
}

async function refresh(requestedPage = page) {
  if (!active || document.getElementById("filters")?.hidden) return;
  overviewRequest?.abort();
  overviewRequest = new AbortController();
  const { signal } = overviewRequest;
  byId("session-panel").setAttribute("aria-busy", "true");
  const params = filterParams();
  const inventoryFilters = params.toString();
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
    showNotice("notice", data.partialHistory ? "Some Crew or Pi history exceeds the local scan limit." : "");
    byId("overview").hidden = false;
    write("updated", `updated ${localTime.format(Date.now())}`);
    const next = JSON.stringify([data, selectedCell, params.toString()]);
    if (next === snapshot) return;
    snapshot = next;
    overview = data;
    updateClientOptions(data.availableClients);
    write("session-count", formatNumber.format(Object.values(data.sessionHosts).reduce((sum, count) => sum + count, 0)));
    renderDelegations(data);
    write("skill-count", formatNumber.format(data.counts.skills));
    drawSkillInsights(document, data, chooseSkill);
    if (inventoryFilters !== referenceFilters) {
      referenceFilters = inventoryFilters;
      referenceIndex = 0;
    }
    renderReferenceInventory();
    write("command-count", formatNumber.format(data.counts.commands));
    write("subagent-count", formatNumber.format(data.counts.subagents));
    write("turn-count", formatNumber.format(data.performance.turns));
    write("turn-median", data.performance.medianTurnMs === null ? "—" : formatDuration(data.performance.medianTurnMs));
    write("timing-coverage", `${formatNumber.format(data.performance.timedTurns)} of ${plural(data.performance.turns, "turn")} timed`);
    write("failure-count", data.performance.knownToolOutcomes ? `${formatNumber.format(data.performance.failures)} of ${formatNumber.format(data.performance.knownToolOutcomes)} known` : "—");
    const nextHeat = JSON.stringify([data.heatmap, data.heatmapIntervalMs, selectedCell]);
    if (heatSnapshot !== nextHeat) {
      heatSnapshot = nextHeat;
      drawHeatmap(document, byId("heat-chart"), byId("heat-readout"), data, selectedCell, (at, band) => {
        select("work-filter").value = "";
        selectedCell = { at, band };
        write("session-filter", "Loading matching sessions…");
        byId("session-chip").hidden = false;
        void refresh(0).then(() => { if (selectedCell?.at === at && selectedCell.band === band) button("clear-cell").focus(); });
      });
    }
    byId("session-chip").hidden = !selectedCell;
    write("session-filter", selectedCell ? heatLabel(selectedCell.at, data.heatmapIntervalMs, selectedCell.band) : "");
    const { reviewed, expected, unnecessary, unobservable, uncertain } = data.assessments;
    write("review-summary", reviewed ? `${reviewed} reviewed · ${unnecessary} unnecessary · ${unobservable} visibility limited · ${uncertain} unclear` : "");
    byId("expected-skills").replaceChildren(...Object.entries(expected).sort((a,b) => b[1] - a[1]).map(([skill,count]) => element("li", `${skill} expected in ${plural(count, "reviewed session")}`)));
    write("reads-only", formatNumber.format(data.workEvidence.readsOnly));
    write("no-evidence", formatNumber.format(data.workEvidence.noEvidence));
    drawAdoptionTrend(document, data, select("host").value, chooseDates);
    write("tool-count", formatNumber.format(data.performance.tools));
    const tokensAvailable = data.performance.tokens !== null && data.performance.tokenSamples > 0;
    write("token-count", tokensAvailable ? formatNumber.format(/** @type {number} */ (data.performance.tokens)) : "Unavailable");
    write("token-coverage", tokensAvailable ? plural(data.performance.tokenSamples, "sampled turn") : "");
    drawActions(data);
    drawSessions(data);
    drawDeltas(document, data, undefined);
    if (!selectedCell && !work) void previousPeriod(signal).then(previous => { if (!signal.aborted && overview === data) drawDeltas(document, data, previous); });
  } catch (error) {
    if (!signal.aborted) showNotice("notice", error instanceof Error ? error.message : "Could not load the dashboard.", true);
  } finally {
    if (!signal.aborted) byId("session-panel").setAttribute("aria-busy", "false");
  }
}

/** @param {DashboardEvent} event */
function eventLabel(event) {
  if (event.kind === "session" && event.name === "last-user-activity") return "Last user activity";
  if (event.kind === "session") return `Session ${event.phase === "end" ? "ended" : "started"}`;
  if (event.kind === "turn") return "Turn ended";
  if (event.kind === "tool") return `${tools[event.name ?? "other"] ?? "Other"} tool`;
  let kind = /** @type {string} */ (kinds[event.kind]);
  if (event.kind === "subagent" && event.phase === "end") kind = "Subagent stop";
  return event.name && event.name !== "other" ? `${kind} · ${event.name}` : kind;
}

/** @param {DashboardEvent} event */
function drawEvent(event) {
  const row = element("div", "", "ev");
  const label = element("div");
  label.append(element("div", eventLabel(event), "t-item"));
  const meta = [];
  if (event.readEvidence) meta.push(({ access: "Confirmed access", mention: "Shell path mention", unverified: "Unverified read", unresolved: "Unresolved read" })[event.readEvidence]);
  if (event.role && event.role !== "unknown") meta.push(event.role === "parent" ? "Parent" : "Subagent");
  if (event.pluginVersion) meta.push(`Plugin ${event.pluginVersion}`);
  if (event.origin) meta.push(event.origin === "manual" ? "Manual" : "Agent-selected");
  if (event.outcome === "failure") meta.push("Failed");
  if (event.outcome === "success") meta.push(event.kind === "tool" ? "Succeeded" : "Completed");
  if (event.durationMs !== undefined) meta.push(formatDuration(event.durationMs));
  if (event.tokens !== undefined) meta.push(plural(event.tokens, "token"));
  if (meta.length) {
    const line = element("div", meta.join(" · "), "t-detail ell");
    line.title = meta.join(" · ");
    label.append(line);
  }
  const time = element("time", when(event.at));
  time.title = localDate.format(event.at);
  time.dateTime = new Date(event.at).toISOString();
  row.append(label, time);
  return row;
}

async function loadSession(requestedPage = 0) {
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
  write("detail-title", `${hostNames[session.host]} · ${session.session.slice(0, 8)}`);
  write("detail-session", `${when(session.last)} · ${plural(session.turns, "turn")}${session.medianTurnMs == null ? "" : ` · median ${formatDuration(session.medianTurnMs)}`}`);
  byId("event-list").replaceChildren();
  byId("event-controls").hidden = true;
  byId("review-form").hidden = Boolean(session.calls || !(session.turns || session.tools || session.actions > session.reads));
  select("review-reason").value = session.review?.reason ?? "";
  select("review-skill").replaceChildren(...skillNames.map(name => { const opt = element("option", name); opt.value = name; return opt; }));
  select("review-skill").value = session.review?.skill ?? skillNames[0];
  byId("review-skill-label").hidden = session.review?.reason !== "skill-expected";
  write("review-status", session.review ? reviewLabel(session.review) : "");
  write("review-evidence", `${plural(session.turns, "completed turn")} · ${plural(session.tools, "completed tool call")} · ${plural(session.reads, "skill file read")}. No confirmed skill invocation in this period.`);
  openSheet("session-detail", () => detailRequest?.abort());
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
/** @type {"indefinite"|"limited"} */
let retentionChoice = "indefinite";
const retentionMode = () => retentionChoice;
/** @param {"indefinite"|"limited"} mode */
function setRetentionMode(mode) {
  retentionChoice = mode;
  for (const choice of byId("retention-mode").querySelectorAll("button")) choice.setAttribute("aria-pressed", String(/** @type {HTMLElement} */ (choice).dataset.v === mode));
  previewCutoff();
}
/** @param {number|null} days */
const retentionText = days => days === null ? "Keeps activity indefinitely" : `Keeps the last ${days} ${days === 1 ? "day" : "days"}`;
function previewCutoff() {
  const limited = retentionMode() === "limited";
  const days = input("retention-days");
  byId("day-field").hidden = !limited;
  days.disabled = !limited;
  days.required = limited;
  const canPreview = limited && Number.isSafeInteger(days.valueAsNumber) && days.checkValidity();
  const date = canPreview ? new Date(Date.now() - days.valueAsNumber * day) : undefined;
  const cutoff = date && Number.isFinite(date.getTime()) ? localDate.format(date) : "";
  write("cutoff", cutoff ? `Saving this limit permanently deletes events recorded before ${cutoff}.` : "");
}

async function loadRetention() {
  settingsRequest?.abort();
  settingsRequest = new AbortController();
  const { signal } = settingsRequest;
  try {
    if (retentionSave) await retentionSave;
    if (signal.aborted) return;
    const { retentionDays } = await api("/api/settings", isRetentionSettings, { signal });
    if (signal.aborted) return;
    input("retention-days").value = retentionDays === null ? "" : String(retentionDays);
    for (const choice of byId("retention-mode").querySelectorAll("button")) /** @type {HTMLButtonElement} */ (choice).disabled = false;
    setRetentionMode(retentionDays === null ? "indefinite" : "limited");
    write("control-retention", retentionText(retentionDays));
  } catch (error) {
    if (!signal.aborted) write("control-retention", error instanceof Error ? error.message : "Could not load retention settings.");
  }
}

/** @param {number|null} retentionDays */
function saveRetention(retentionDays) {
  if (retentionSave) return;
  button("save-settings").disabled = true;
  /** @type {Promise<void>} */
  let saving = Promise.resolve();
  saving = (async () => {
    try {
      await api("/api/settings", isRetentionSettings, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retentionDays }),
      });
      write("control-retention", retentionText(retentionDays));
      showNotice("control-settings-status", "Retention saved.");
      if (active) void refresh();
    } catch (error) {
      showNotice("control-settings-status", error instanceof Error ? error.message : "Could not save retention settings.", true);
    } finally {
      button("save-settings").disabled = false;
      if (retentionSave === saving) retentionSave = undefined;
    }
  })();
  retentionSave = saving;
  return saving;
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
  if (target === preset) {
    range = preset.value;
    dateWindow = undefined;
    byId("range-picker").hidden = true;
    byId("range-custom").setAttribute("aria-expanded", "false");
  }
  if (target?.id === "range-from" || target?.id === "range-to") return;
  syncFilters();
  selectedCell = null;
  void refresh(0);
});
listen(byId("range"), "click", event => {
  const choice = /** @type {HTMLElement|null} */ (/** @type {HTMLElement|null} */ (event.target)?.closest?.("button[data-range]"));
  if (!choice?.dataset.range) return;
  range = choice.dataset.range;
  dateWindow = undefined;
  byId("range-picker").hidden = true;
  syncFilters();
  selectedCell = null;
  void refresh(0);
});
listen(button("range-apply"), "click", () => chooseDates(Date.parse(input("range-from").value), Date.parse(input("range-to").value)));
for (const [id, delta] of /** @type {const} */ ([["back",-1],["forward",1],["zoom",0]])) {
  listen(button(`range-${id}`), "click", () => {
    const right = dateWindow?.to ?? recentDay();
    const left = dateWindow?.from ?? right - (Number(range) - 1) * day;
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
    referenceIndex = 0;
    renderReferenceInventory();
  });
}
listen(input("reference-search"), "input", () => {
  referenceQuery = input("reference-search").value;
  referenceIndex = 0;
  renderReferenceInventory();
});
listen(button("reference-previous"), "click", () => { referenceIndex--; renderReferenceInventory(); });
listen(button("reference-next"), "click", () => { referenceIndex++; renderReferenceInventory(); });
listen(byId("filters"), "submit", (event) => event.preventDefault());
listen(byId("eval-file"), "change", () => loadEvaluation(document));
listen(byId("action-kind"), "change", () => { if (overview) drawActions(overview); });
listen(button("session-previous"), "click", () => { void refresh(Math.max(0, page - 1)); });
listen(button("session-next"), "click", () => { void refresh(page + 1); });
listen(button("event-previous"), "click", () => { void loadSession((eventPage ?? 0) + 1); });
listen(button("event-next"), "click", () => { void loadSession(Math.max(0, (eventPage ?? 0) - 1)); });
listen(document, "control:settings", () => loadRetention());
listen(byId("retention-mode"), "click", event => {
  const choice = /** @type {HTMLButtonElement|null} */ (/** @type {HTMLElement|null} */ (event.target)?.closest?.("button[data-v]"));
  if (!choice || /** @type {HTMLButtonElement} */ (choice).disabled) return;
  setRetentionMode(choice.dataset.v === "limited" ? "limited" : "indefinite");
  if (choice.dataset.v === "indefinite") void saveRetention(null);
  else input("retention-days").focus();
});
listen(input("retention-days"), "input", previewCutoff);
listen(button("save-settings"), "click", () => {
  const days = input("retention-days");
  if (!days.checkValidity()) { days.reportValidity?.(); return; }
  return saveRetention(days.valueAsNumber);
});

listen(document, "agentkit:analytics-tab", () => {
  if (document.getElementById("filters")?.hidden) overviewRequest?.abort();
  else if (!overview) void refresh();
});
void refresh();
const timer = setInterval(() => {
  if (!document.hidden && !openDetail() && !byId("sessions").contains(document.activeElement)) void refresh();
  refreshInventoryQuietly();
}, 30_000);
listen(document, "visibilitychange", () => {
  if (!document.hidden && !openDetail()) void refresh();
  refreshInventoryQuietly();
});
return () => {
  active = false;
  if (openDetail()) closeSheet({ notify: false, restoreFocus: false });
  clearInterval(timer);
  listeners.abort();
  overviewRequest?.abort();
  detailRequest?.abort();
  settingsRequest?.abort();
};
}

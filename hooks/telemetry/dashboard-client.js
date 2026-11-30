// @ts-check
import { isOverviewResponse, isSessionResponse, isRetentionSettings } from "./contracts.mjs";

/** @typedef {import("./contracts.mjs").OverviewResponse} OverviewResponse */
/** @typedef {import("./contracts.mjs").SessionSummary} SessionSummary */
/** @typedef {import("./contracts.mjs").DashboardEvent} DashboardEvent */
/** @typedef {import("./contracts.mjs").SkillOrigins} SkillOrigins */
/** @typedef {import("./contracts.mjs").Host} Host */

/**
 * @typedef {{ document?: Document, location?: Location, fetch?: typeof globalThis.fetch,
 *   setInterval?: (handler: () => void, milliseconds: number) => number, clearInterval?: (timer: number) => void }} DashboardClientContext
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
const hostNames = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };
/** @type {Partial<Record<DashboardEvent["kind"], string>>} */
const kinds = { skill: "Skill use", "skill-access": "Skill file read", command: "Command", subagent: "Subagent start" };
/** @type {Record<string, string>} */
const tools = { shell: "Shell", read: "Read", write: "Write", search: "Search", network: "Network",
  mcp: "MCP", subagent: "Subagent", skill: "Skill", other: "Other" };
const formatNumber = new Intl.NumberFormat();
const formatDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const chartDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const chartDateFull = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const localTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = 86_400_000;
const token = location.hash.slice(1);
const settings = dialog("settings");
const detail = dialog("session-detail");

/** @type {OverviewResponse | undefined} */
let overview;
let snapshot = "";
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

/** @param {SkillOrigins} origins @param {Host | null} agentSkillHost */
function originsText(origins, agentSkillHost) {
  const agent = agentSkillHost
    ? `${formatNumber.format(origins.agent)} agent-selected (${hostNames[agentSkillHost]})`
    : "Agent selection unavailable";
  let text = `${formatNumber.format(origins.manual)} manual · ${agent}`;
  if (origins.unknown) text += ` · ${formatNumber.format(origins.unknown)} unknown`;
  return text;
}

/** @template T @param {string} path @param {(value: unknown) => value is T} predicate @param {RequestInit} [options] @returns {Promise<T>} */
async function api(path, predicate, options = {}) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Open the dashboard using its launch link.");
  const { headers, ...rest } = options;
  const response = await fetch(path, { ...rest, headers: { authorization: `Bearer ${token}`, ...headers } });
  /** @type {unknown} */
  const value = await response.json();
  if (!response.ok) {
    const message = value !== null && typeof value === "object" && !Array.isArray(value) &&
      "error" in value && typeof value.error === "string" ? value.error : `Request failed (${response.status}).`;
    throw new Error(message);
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

/** @param {OverviewResponse} data */
function drawTrend(data) {
  const chart = byId("chart");
  const series = data.series;
  const total = series.reduce((count, point) => count + point.count, 0);
  write("trend-total", total ? formatNumber.format(total) : "");
  byId("trend-total").setAttribute("aria-label", plural(total, "observation"));
  chart.replaceChildren();
  byId("chart-details").hidden = !total;
  if (!total) {
    chart.append(element("p", "Recorded Agentkit activity will appear here.", "empty"));
    return;
  }

  const plot = element("div", "", "plot");
  const yAxis = element("div", "", "y-axis");
  const bars = element("div", "", "bars");
  bars.style.setProperty("--buckets", String(series.length));
  const step = Math.ceil(Math.max(...series.map((point) => point.count)) / 4);
  const max = step * 4;
  for (let value = max; value >= 0; value -= step) yAxis.append(element("span", formatNumber.format(value)));
  const xAxis = element("div", "", "x-axis");
  const table = document.createDocumentFragment();
  const labels = new Set([0, Math.round((series.length - 1) / 2), series.length - 1]);
  series.forEach(({ at, count }, index) => {
    const bar = element("div", "", "bar");
    bar.style.setProperty("--bar", `${100 * count / max}%`);
    bar.title = `${chartDateFull.format(at)} (UTC) · ${plural(count, "observation")}`;
    if (!count) bar.dataset.empty = "";
    bars.append(bar);
    if (labels.has(index)) xAxis.append(element("span", chartDate.format(at)));
    const row = document.createElement("tr");
    row.append(element("td", chartDateFull.format(at)), element("td", formatNumber.format(count)));
    table.append(row);
  });
  if (data.intervalDays > 1) xAxis.append(element("span", `${data.intervalDays}-day groups`));
  plot.append(yAxis, bars, xAxis);
  chart.append(plot);
  byId("chart-table").replaceChildren(table);
}

/** @param {OverviewResponse["performance"]} stats */
function drawPerformance(stats) {
  const knownRate = stats.knownToolOutcomes ? formatDecimal.format(stats.failures / stats.knownToolOutcomes * 100) : null;
  const rows = [
    ["Turn endings", formatNumber.format(stats.turns), "Observed response ends and interruptions"],
    ["Median turn time", stats.medianTurnMs === null ? "Unavailable" : formatDuration(stats.medianTurnMs),
      `${plural(stats.timedTurns, "timed turn")} out of ${formatNumber.format(stats.turns)}`],
    ["Tool failures", knownRate === null ? "Unavailable" : `${knownRate}%`,
      `${plural(stats.failures, "failure")} in ${plural(stats.knownToolOutcomes, "known outcome")} · ${plural(stats.tools, "completed call")}`],
    ["Reported tokens", stats.tokens === null || !stats.tokenSamples ? "Unavailable" : formatNumber.format(stats.tokens),
      `${plural(stats.tokenSamples, "turn")} with token counts`],
  ];
  byId("performance").replaceChildren(...rows.map(([label, value, note]) => {
    const group = document.createElement("div");
    const term = element("dt", label);
    const definition = element("dd", value);
    const description = element("dd", note, "performance-note");
    group.append(term, definition, description);
    return group;
  }));
}

/** @param {Pick<OverviewResponse, "actions" | "agentSkillHost">} data */
function drawActions({ actions, agentSkillHost }) {
  const filter = select("action-kind");
  const agentOption = filter.querySelector('[value="agent"]');
  if (!agentOption) throw new Error("Dashboard is missing the agent action filter.");
  /** @type {HTMLOptionElement} */ (agentOption).disabled = !agentSkillHost;
  if (!agentSkillHost && filter.value === "agent") filter.value = "skill";
  const kind = filter.value;
  const origin = kind === "manual" || kind === "agent" ? kind : "";
  const matches = actions.filter((action) => !kind || action.kind === kind || (origin && action.origins?.[origin]))
    .map((action) => ({ ...action, shownCount: origin ? action.origins?.[origin] ?? 0 : action.count }))
    .sort((left, right) => right.shownCount - left.shownCount || left.name.localeCompare(right.name));
  const max = matches[0]?.shownCount || 1;
  const visible = matches.map(({ name, kind, origins, shownCount }) => {
    const row = element("li", "", "action-row");
    const details = element("div");
    const meta = origins ? `${kinds[kind]} · ${originsText(origins, agentSkillHost)}` : kinds[kind];
    details.append(element("span", name, "item-label"), element("span", meta, "item-meta"));
    const rail = element("span", "", "rail");
    rail.setAttribute("aria-hidden", "true");
    rail.style.setProperty("--share", `${100 * shownCount / max}%`);
    rail.append(element("span"));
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
    label.append(element("span", `${hostNames[session.host]} · ${session.session.slice(0, 8)}`, "item-label"));
    label.append(element("span", localDate.format(session.last), "item-meta"));
    const stats = element("span", `${plural(session.actions, "action")} · ${plural(session.turns, "turn")}`, "session-count");
    button.append(label, stats);
    button.addEventListener("click", () => openSession(session));
    row.append(button);
    return row;
  });
  byId("sessions").replaceChildren(...rows);
  byId("sessions-empty").hidden = Boolean(rows.length);
  const pages = Math.ceil(data.counts.sessions / data.pageSize);
  byId("session-controls").hidden = !data.hasOlder && !data.hasNewer;
  button("session-previous").disabled = !data.hasNewer;
  button("session-next").disabled = !data.hasOlder;
  write("session-page", pages ? `Page ${data.page + 1} of ${pages}` : "");
}

function filterParams() {
  const params = new URLSearchParams({ range: select("range").value });
  const host = select("host").value;
  if (host) params.set("host", host);
  return params;
}

async function refresh(requestedPage = page) {
  if (!active) return;
  overviewRequest?.abort();
  overviewRequest = new AbortController();
  const { signal } = overviewRequest;
  const params = filterParams();
  params.set("page", String(requestedPage));
  try {
    const data = await api(`/api/overview?${params}`, isOverviewResponse, { signal });
    if (signal.aborted) return;
    page = data.page;
    showNotice("notice", "");
    byId("overview").hidden = false;
    write("updated", `Updated at ${localTime.format(Date.now())}`);
    const next = JSON.stringify(data);
    if (next === snapshot) return;
    snapshot = next;
    overview = data;
    write("session-count", formatNumber.format(data.counts.sessions));
    write("skill-count", formatNumber.format(data.counts.skills));
    write("skill-origins", originsText(data.skillOrigins, data.agentSkillHost));
    write("command-count", formatNumber.format(data.counts.commands));
    write("subagent-count", formatNumber.format(data.counts.subagents));
    drawTrend(data);
    drawPerformance(data.performance);
    drawActions(data);
    drawSessions(data);
  } catch (error) {
    if (!signal.aborted) showNotice("notice", error instanceof Error ? error.message : "Could not load the dashboard.", true);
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
  detail.showModal();
  void loadSession();
}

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

listen(byId("filters"), "change", () => { page = 0; void refresh(); });
listen(byId("filters"), "submit", (event) => event.preventDefault());
listen(byId("action-kind"), "change", () => { if (overview) drawActions(overview); });
listen(button("session-previous"), "click", () => { void refresh(Math.max(0, page - 1)); });
listen(button("session-next"), "click", () => { void refresh(page + 1); });
listen(button("event-previous"), "click", () => { void loadSession((eventPage ?? 0) + 1); });
listen(button("event-next"), "click", () => { void loadSession(Math.max(0, (eventPage ?? 0) - 1)); });
listen(detail, "close", () => detailRequest?.abort());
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
}, 30_000);
listen(document, "visibilitychange", () => { if (!document.hidden && !detail.open) void refresh(); });
return () => {
  active = false;
  clearInterval(timer);
  listeners.abort();
  overviewRequest?.abort();
  detailRequest?.abort();
  settingsRequest?.abort();
};
}

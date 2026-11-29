const byId = (id) => document.getElementById(id);
const write = (id, value) => { byId(id).textContent = value; };
const hostNames = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };
const kinds = { skill: "Skill use", "skill-access": "Skill file read", command: "Command", subagent: "Subagent start" };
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
const settings = byId("settings");
const detail = byId("session-detail");

let overview;
let snapshot = "";
let page = 0;
let overviewRequest;
let currentSession;
let eventPage;
let detailRequest;

function element(tag, value = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function formatDuration(milliseconds) {
  if (milliseconds < 1_000) return `${formatNumber.format(Math.round(milliseconds))} ms`;
  if (milliseconds < 60_000) return `${formatDecimal.format(milliseconds / 1000)} s`;
  const seconds = Math.round(milliseconds / 1000);
  return `${formatNumber.format(Math.floor(seconds / 60))}m ${seconds % 60}s`;
}

function plural(count, label, pluralLabel = `${label}s`) {
  return `${formatNumber.format(count)} ${count === 1 ? label : pluralLabel}`;
}

function originsText(origins, agentSkillHost) {
  const agent = agentSkillHost
    ? `${formatNumber.format(origins.agent)} agent-selected (${hostNames[agentSkillHost]})`
    : "Agent selection unavailable";
  let text = `${formatNumber.format(origins.manual)} manual · ${agent}`;
  if (origins.unknown) text += ` · ${formatNumber.format(origins.unknown)} unknown`;
  return text;
}

async function api(path, options = {}) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Open the dashboard using its launch link.");
  const { headers, ...rest } = options;
  const response = await fetch(path, { ...rest, headers: { authorization: `Bearer ${token}`, ...headers } });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}

function showNotice(id, message = "", error = false) {
  const notice = byId(id);
  notice.textContent = message;
  notice.classList.toggle("error", error);
}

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
  bars.style.setProperty("--buckets", series.length);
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

function drawPerformance(stats) {
  const knownRate = stats.knownToolOutcomes ? formatDecimal.format(stats.failures / stats.knownToolOutcomes * 100) : null;
  const rows = [
    ["Turn endings", formatNumber.format(stats.turns), "Observed response ends and interruptions"],
    ["Median turn time", stats.medianTurnMs === null ? "Unavailable" : formatDuration(stats.medianTurnMs),
      `${plural(stats.timedTurns, "timed turn")} out of ${formatNumber.format(stats.turns)}`],
    ["Tool failures", knownRate === null ? "Unavailable" : `${knownRate}%`,
      `${plural(stats.failures, "failure")} in ${plural(stats.knownToolOutcomes, "known outcome")} · ${plural(stats.tools, "completed call")}`],
    ["Reported tokens", stats.tokenSamples ? formatNumber.format(stats.tokens) : "Unavailable",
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

function drawActions({ actions, agentSkillHost }) {
  const filter = byId("action-kind");
  filter.querySelector('[value="agent"]').disabled = !agentSkillHost;
  if (!agentSkillHost && filter.value === "agent") filter.value = "skill";
  const kind = filter.value;
  const origin = kind === "manual" || kind === "agent" ? kind : "";
  const matches = actions.filter((action) => !kind || action.kind === kind || (origin && action.origins?.[origin]))
    .map((action) => ({ ...action, shownCount: origin ? action.origins[origin] : action.count }))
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
  byId("session-controls").hidden = pages < 2;
  byId("session-previous").disabled = data.page === 0;
  byId("session-next").disabled = data.page >= pages - 1;
  write("session-page", pages ? `Page ${data.page + 1} of ${pages}` : "");
}

function filterParams() {
  const params = new URLSearchParams({ range: byId("range").value });
  const host = byId("host").value;
  if (host) params.set("host", host);
  return params;
}

async function refresh() {
  overviewRequest?.abort();
  overviewRequest = new AbortController();
  const { signal } = overviewRequest;
  const params = filterParams();
  params.set("page", page);
  try {
    const data = await api(`/api/overview?${params}`, { signal });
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
    if (!signal.aborted) showNotice("notice", error.message, true);
  }
}

function eventLabel(event) {
  if (event.kind === "session") return `Session ${event.phase === "end" ? "ended" : "started"}`;
  if (event.kind === "turn") return "Turn ended";
  if (event.kind === "tool") return `${tools[event.name] ?? "Other"} tool`;
  let kind = kinds[event.kind];
  if (event.kind === "subagent" && event.phase === "end") kind = "Subagent stop";
  return event.name && event.name !== "other" ? `${kind} · ${event.name}` : kind;
}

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

async function loadSession() {
  detailRequest?.abort();
  detailRequest = new AbortController();
  const { signal } = detailRequest;
  const params = filterParams();
  params.set("session", currentSession.session);
  params.set("host", currentSession.host);
  params.set("page", eventPage);
  showNotice("detail-status", "Loading session activity…");
  try {
    const result = await api(`/api/session?${params}`, { signal });
    if (signal.aborted) return;
    byId("event-list").replaceChildren(...result.events.map(drawEvent));
    byId("event-controls").hidden = !result.earlier && !eventPage;
    byId("event-previous").disabled = !result.earlier;
    byId("event-next").disabled = !eventPage;
    showNotice("detail-status", result.events.length ? "" : "No events on this page.");
  } catch (error) {
    if (!signal.aborted) showNotice("detail-status", error.message, true);
  }
}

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
  const limited = byId("retention-mode").value === "limited";
  const days = byId("retention-days");
  byId("day-field").hidden = !limited;
  days.disabled = !limited;
  days.required = limited;
  const canPreview = limited && Number.isInteger(days.valueAsNumber) && days.checkValidity();
  const cutoff = canPreview ? localDate.format(Date.now() - days.valueAsNumber * day) : "";
  write("cutoff", cutoff ? `Saving this limit permanently deletes events recorded before ${cutoff}.` : "");
}

byId("filters").addEventListener("change", () => { page = 0; void refresh(); });
byId("filters").addEventListener("submit", (event) => event.preventDefault());
byId("action-kind").addEventListener("change", () => { if (overview) drawActions(overview); });
byId("session-previous").addEventListener("click", () => { page--; void refresh(); });
byId("session-next").addEventListener("click", () => { page++; void refresh(); });
byId("event-previous").addEventListener("click", () => { eventPage++; void loadSession(); });
byId("event-next").addEventListener("click", () => { eventPage--; void loadSession(); });
detail.addEventListener("close", () => detailRequest?.abort());

for (const dialog of [settings, detail]) {
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
}
byId("settings-open").addEventListener("click", async () => {
  byId("save-settings").disabled = true;
  byId("retention-mode").disabled = true;
  byId("day-field").hidden = true;
  showNotice("settings-status", "Loading retention settings…");
  settings.showModal();
  try {
    const { retentionDays } = await api("/api/settings");
    byId("retention-mode").value = retentionDays === null ? "indefinite" : "limited";
    byId("retention-days").value = retentionDays ?? "";
    previewCutoff();
    byId("retention-mode").disabled = false;
    byId("save-settings").disabled = false;
    showNotice("settings-status");
    if (settings.open) byId("retention-mode").focus();
  } catch (error) {
    showNotice("settings-status", error.message, true);
  }
});
byId("retention-mode").addEventListener("change", previewCutoff);
byId("retention-days").addEventListener("input", previewCutoff);
byId("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  byId("save-settings").disabled = true;
  const retentionDays = byId("retention-mode").value === "indefinite" ? null : byId("retention-days").valueAsNumber;
  try {
    await api("/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ retentionDays }),
    });
    showNotice("settings-status", "Retention saved.");
    void refresh();
  } catch (error) {
    showNotice("settings-status", error.message, true);
  } finally {
    byId("save-settings").disabled = false;
  }
});

void refresh();
setInterval(() => {
  if (!document.hidden && !detail.open && !byId("sessions").contains(document.activeElement)) void refresh();
}, 30_000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !detail.open) void refresh(); });

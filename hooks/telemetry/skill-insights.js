import { skillNames } from "./contracts.mjs";

const number = new Intl.NumberFormat();

/** @param {import("./contracts.mjs").Action[]} actions @param {string} order */
export function rankedSkills(actions, order) {
  const names = new Set([...skillNames, ...actions.filter(a => a.kind === "skill" || a.kind === "skill-access").map(a => a.name)]);
  const rows = [...names].map(name => {
    const call = actions.find(a => a.kind === "skill" && a.name === name);
    const reads = actions.find(a => a.kind === "skill-access" && a.name === name)?.count ?? 0;
    return { name, calls: call?.count ?? 0, reads, manual: call?.origins?.manual ?? 0,
      agent: call?.origins?.agent ?? 0, unknown: call?.origins?.unknown ?? call?.count ?? 0 };
  });
  const key = order === "agent" || order === "manual" || order === "reads" ? order : "calls";
  return rows.sort((a, b) => b[key] - a[key] || b.calls - a.calls || b.reads - a.reads || a.name.localeCompare(b.name));
}

/** @param {Document} doc @param {string} id */
function node(doc, id) {
  const result = doc.getElementById(id);
  if (!result) throw new Error(`Missing dashboard control: ${id}`);
  return result;
}

/** @param {Document} doc @param {string} tag @param {string} value */
function label(doc, tag, value) {
  const el = doc.createElement(tag);
  el.textContent = value;
  return el;
}

/** @param {number} rate */
function rateLevel(rate) { return rate >= .8 ? "good" : rate >= .6 ? "warn" : "bad"; }

/**
 * @typedef {{name:string, count:number, text?:string, tip?:string, color?:string,
 *   parts?:{count:number,color:string}[], skill?:string}} Gauge
 */

/** @param {Document} doc @param {string} id @param {Gauge[]} rows
 * @param {(skill:string)=>void} choose @param {number} [max] */
function gauges(doc, id, rows, choose, max = Math.max(1, ...rows.map(row => row.count))) {
  const panel = node(doc, id);
  panel.replaceChildren();
  if (!rows.length) {
    const empty = label(doc, "p", "No recorded data.");
    empty.className = "empty";
    panel.append(empty);
  }
  for (const row of rows) {
    const line = doc.createElement("div");
    line.className = "gauge";
    const name = label(doc, row.skill ? "button" : "span", row.name);
    name.className = "gauge-name";
    if (row.skill) {
      name.setAttribute("type", "button");
      name.addEventListener("click", () => { if (row.skill) choose(row.skill); });
    }
    const bar = doc.createElement("span");
    bar.className = "gauge-track";
    bar.setAttribute("aria-hidden", "true");
    for (const part of row.parts ?? [{count: row.count, color: row.color ?? "blue"}]) {
      if (!part.count) continue;
      const mark = doc.createElement("i");
      mark.className = part.color;
      mark.style.width = `${100 * part.count / max}%`;
      bar.append(mark);
    }
    const value = label(doc, "span", row.text ?? number.format(row.count));
    value.className = "gauge-number";
    line.dataset.tip = row.tip ?? `${row.name} · ${value.textContent}`;
    if (!row.skill) {
      line.tabIndex = 0;
      line.setAttribute("role", "img");
      line.setAttribute("aria-label", line.dataset.tip);
    }
    if (row.skill) name.setAttribute("aria-label", line.dataset.tip);
    line.append(name, bar, value);
    panel.append(line);
  }
}

/** @param {Document} doc @param {import("./contracts.mjs").OverviewResponse} data @param {(skill:string)=>void} choose */
export function drawSkillInsights(doc, data, choose) {
  const skills = rankedSkills(data.actions, "calls").filter(row => row.calls > 0);
  gauges(doc, "skill-ranking", skills.map(row => ({name:row.name, skill:row.name, count:row.calls})), choose);
  const routes = data.routing.filter(row => row.invocations > 0).sort((a, b) => a.followed / a.invocations - b.followed / b.invocations || a.skill.localeCompare(b.skill));
  gauges(doc, "skill-routing", routes.map(({ skill, followed, invocations }) => {
    const rate = followed / invocations;
    return { name: skill, skill, count: rate, color: rateLevel(rate), text: percentage.format(rate),
      tip: `${skill} · ${followed} of ${invocations} invocations opened a reference` };
  }), choose, 1);
  gauges(doc, "subagent-reads", countRows(data.subagentReads), choose);
  gauges(doc, "version-counts", countRows(data.versions), choose);
  gauges(doc, "trigger-counts", skills.map(row => ({
    name: row.name, skill: row.name, count: 1,
    parts: [{count: row.manual / row.calls, color:"blue"}, {count:row.agent / row.calls, color:"teal"}, {count: row.unknown / row.calls, color:"unknown"}],
    text: `${percentage.format(row.manual / row.calls)} typed`,
    tip: `${row.name} · ${row.manual} typed · ${row.agent} picked by model · ${row.unknown} unknown`,
  })), choose, 1);
  node(doc, "read-count").textContent = `${number.format(data.references.reduce((total,row) => total + row.count, 0))} reference reads`;
  const total = data.routing.reduce((sum,row) => sum + row.invocations, 0);
  const followed = data.routing.reduce((sum,row) => sum + row.followed, 0);
  const rate = total ? followed / total : 0;
  node(doc, "routing-rate").textContent = total ? percentage.format(rate) : "—";
  node(doc, "routing-count").textContent = total ? `${number.format(followed)} of ${number.format(total)} opened a reference` : "No tracked invocations";
  const level = node(doc, "routing-level");
  level.hidden = !total;
  level.className = "badge " + rateLevel(rate);
  level.textContent = rate >= .8 ? "OK" : rate >= .6 ? "Review" : "Low";
  node(doc, "session-breakdown").textContent = Object.entries(data.sessionHosts)
    .filter(([,count]) => count > 0)
    .map(([client,count]) => `${clientNames[/** @type {import("./contracts.mjs").Host} */ (client)]} ${number.format(count)}`).join(" · ");
}

/** @param {{id:string,count:number}[]} rows */
function countRows(rows) {
  return [...rows].sort((a,b) => b.count - a.count || a.id.localeCompare(b.id)).map(row => ({name:row.id,count:row.count}));
}

/** @typedef {"name"|"skill"|"count"} ReferenceSort */

/** @param {Document} doc @param {{id:string,count:number}[]} references @param {ReferenceSort} key @param {number} direction */
export function drawReferences(doc, references, key, direction) {
  const rows = references.map(row => {
    const slash = row.id.indexOf("/");
    return { count: row.count, skill: row.id.slice(0, slash), name: row.id.slice(slash + 1) };
  });
  rows.sort((a,b) => direction * (key === "count" ? a.count - b.count : a[key].localeCompare(b[key])) || a.name.localeCompare(b.name));
  const max = Math.max(1, ...rows.map(r => r.count));
  for (const column of ["name", "skill", "count"]) {
    node(doc, `ref-${column}-heading`).setAttribute("aria-sort", column === key ? direction < 0 ? "descending" : "ascending" : "none");
  }
  node(doc, "ref-summary").textContent = `${rows.filter(row => row.count > 0).length} of ${rows.length} read`;
  node(doc, "reference-rows").replaceChildren(...rows.map(item => {
    const row = doc.createElement("tr");
    const reference = label(doc, "td", item.name);
    reference.className = "reference-name";
    const count = doc.createElement("td");
    count.className = "reference-count";
    const bar = doc.createElement("span");
    bar.className = "reference-bar";
    bar.setAttribute("aria-hidden", "true");
    const mark = doc.createElement("i");
    mark.style.width = `${100 * item.count / max}%`;
    bar.append(mark);
    count.append(bar, label(doc, "span", number.format(item.count)));
    row.append(reference, label(doc, "td", item.skill), count);
    return row;
  }));
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) { return typeof value === "object" && value !== null && !Array.isArray(value); }

/** @param {unknown} report */
export function routingChecks(report) {
  if (!record(report) || report.schemaVersion !== 1 || !Array.isArray(report.trials)) throw new Error("Choose a normalized Agentkit run results.json.");
  const checks = [];
  for (const trial of report.trials) {
    if (!record(trial) || typeof trial.caseId !== "string" || !Array.isArray(trial.checks)) throw new Error("Invalid trial in report.");
    for (const check of trial.checks) {
      if (!record(check)) throw new Error("Invalid check in report.");
      if (check.category !== "selection") continue;
      if (typeof check.expected !== "string" || typeof check.observed !== "string" || typeof check.coverageId !== "string" ||
          !["pass","fail","inconclusive"].includes(String(check.outcome))) throw new Error("Invalid selection result.");
      checks.push({ ...check, caseId: trial.caseId, expected: check.expected, observed: check.observed, coverageId: check.coverageId, outcome: String(check.outcome) });
    }
  }
  return checks;
}

/** @param {{coverageId: string, outcome: string}[]} checks */
export function summarizeRouting(checks) {
  /** @type {Map<string, {skill: string, pass: number, fail: number, inconclusive: number}>} */
  const skills = new Map();
  for (const { coverageId, outcome } of checks) {
    if (outcome !== "pass" && outcome !== "fail" && outcome !== "inconclusive") continue;
    const skill = coverageId.split("/", 1)[0] || "Unassigned";
    const row = skills.get(skill) ?? { skill, pass: 0, fail: 0, inconclusive: 0 };
    row[outcome]++;
    skills.set(skill, row);
  }
  return [...skills.values()].sort((a, b) => a.skill.localeCompare(b.skill));
}

/** @param {Document} doc */
export async function loadEvaluation(doc) {
  const picker = /** @type {HTMLInputElement} */ (node(doc, "eval-file"));
  const file = picker.files?.[0];
  const status = node(doc, "eval-status");
  const results = node(doc, "eval-results");
  results.replaceChildren();
  status.textContent = "";
  node(doc, "eval-summary").hidden = true;
  if (!file) return;
  try {
    if (file.size > 32 * 1024 * 1024) throw new Error("Choose an individual run report under 32 MB.");
    const checks = routingChecks(JSON.parse(await file.text()));
    if (picker.files?.[0] !== file) return;
    const failed = checks.filter(c => c.outcome === "fail");
    const unknown = checks.filter(c => c.outcome === "inconclusive");
    status.textContent = `${checks.length} selection checks · ${failed.length} failed · ${unknown.length} inconclusive · ${checks.length - failed.length - unknown.length} passed`;
    const skills = summarizeRouting(checks);
    node(doc, "eval-skills").replaceChildren(...skills.map(({ skill, pass, fail, inconclusive }) => {
      const row = doc.createElement("tr");
      const heading = label(doc, "th", skill);
      heading.setAttribute("scope", "row");
      row.append(heading, ...[pass, fail, inconclusive].map(count => label(doc, "td", number.format(count))));
      return row;
    }));
    node(doc, "eval-summary").hidden = !skills.length;
    for (const check of [...failed, ...unknown, ...checks.filter(c => c.outcome === "pass")]) {
      const row = doc.createElement("details");
      row.append(label(doc, "summary", `${check.outcome} · ${check.coverageId} · ${check.caseId}`), label(doc, "p", `Expected: ${check.expected}. Observed: ${check.observed}.`));
      results.append(row);
    }
  } catch (error) {
    if (picker.files?.[0] === file) status.textContent = error instanceof Error ? error.message : "Could not read the evaluation report.";
  }
}

const chartDate = new Intl.DateTimeFormat(undefined, { month: "2-digit", day: "2-digit", timeZone: "UTC" });
const chartHour = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const percentage = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const svgNamespace = "http://www.w3.org/2000/svg";
const clientNames = { claude: "Claude Code", cursor: "Cursor", codex: "Codex", kiro: "Kiro", pi: "Pi", opencode: "OpenCode", kilo: "Kilo", vibe: "Mistral Vibe", freehand: "Freehand" };

/** @typedef {{name:string, color:string, values:number[]}} GraphSeries */

/** @param {Document} doc @param {GraphSeries[]} series @param {number} ceiling @param {number} height @param {boolean} fill */
function chartLines(doc, series, ceiling, height, fill) {
  const svg = doc.createElementNS(svgNamespace, "svg");
  svg.setAttribute("viewBox", `0 0 600 ${height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const { values, color } of series) {
    if (!values.length) continue;
    const points = values.map((value, i) => [600 * (i + 0.5) / values.length, height - value / ceiling * (height - 4)]);
    const coordinates = points.map(point => point.join(","));
    if (points.length === 1) coordinates.push(`306,${points[0]?.[1]}`);
    const line = doc.createElementNS(svgNamespace, "polyline");
    line.setAttribute("points", coordinates.join(" "));
    line.setAttribute("class", `line ${color}`);
    line.setAttribute("vector-effect", "non-scaling-stroke");
    if (fill) {
      const area = doc.createElementNS(svgNamespace, "polygon");
      area.setAttribute("class", `area ${color}`);
      area.setAttribute("points", [`${points[0]?.[0]},${height}`, ...coordinates, `${points.at(-1)?.[0]},${height}`].join(" "));
      svg.append(area);
    }
    svg.append(line);
  }
  return svg;
}

/** @param {Document} doc @param {import("./contracts.mjs").OverviewResponse} data @param {string} host
 * @param {(from:number, to:number)=>void} zoom */
export function drawAdoptionTrend(doc, data, host, zoom) {
  const { series, intervalDays } = data;
  const hourly = data.seriesIntervalMs < 86_400_000;
  const calls = series.map(point => point.calls);
  const sessions = series.map(point => Object.values(point.hostSessions).reduce((sum, count) => sum + count, 0));
  const rates = series.map(point => point.routeStarts ? point.routed / point.routeStarts : 0);
  for (const [id, values, color] of /** @type {const} */ ([["calls-spark", calls, "blue"], ["sessions-spark", sessions, "teal"], ["routing-spark", series.some(point => point.routeStarts) ? rates : [], "good"]])) {
    node(doc, id).replaceChildren(chartLines(doc, [{name:"",color,values}], Math.max(1, ...values), 36, true));
  }
  const clients = /** @type {(keyof typeof clientNames)[]} */ (Object.keys(clientNames)).filter(name => data.availableClients.includes(name) && (!host || name === host));
  const all = clients.map(client => ({name: clientNames[client], color: client, values: series.map(point => point.hostSessions[client])}));
  const dates = series.map(point => point.at);
  const legend = node(doc, "session-legend");
  legend.replaceChildren();
  const active = new Set(all.map(({ name }) => name));
  const drawSessions = () => plotTrend(doc, "session-chart", dates, all.filter(item => active.has(item.name)), intervalDays, zoom, false, hourly);
  for (const line of all) {
    const toggle = label(doc, "button", line.name);
    toggle.className = line.color;
    toggle.setAttribute("type", "button");
    toggle.setAttribute("aria-pressed", "true");
    toggle.addEventListener("click", () => {
      if (active.has(line.name)) active.delete(line.name);
      else active.add(line.name);
      toggle.setAttribute("aria-pressed", String(active.has(line.name)));
      drawSessions();
    });
    legend.append(toggle);
  }
  drawSessions();
  node(doc, "trend-title").textContent = hourly ? "Skill invocations per hour" : intervalDays === 1 ? "Skill invocations per day" : `Skill invocations per ${intervalDays} days`;
  plotTrend(doc, "chart", dates, [{name:"Invocations", color:"blue", values:calls}], intervalDays, zoom, true, hourly);
  node(doc, "chart-details").hidden = !series.some(point => point.calls || point.reads);
  node(doc, "chart-table").replaceChildren(...series.map(({ at, calls, reads }) => {
    const row = doc.createElement("tr");
    row.append(label(doc, "td", (hourly ? chartHour : chartDate).format(at)), label(doc, "td", number.format(calls)), label(doc, "td", number.format(reads)));
    return row;
  }));
}

/** @param {Document} doc @param {string} id @param {number[]} dates @param {GraphSeries[]} lines
 * @param {number} intervalDays @param {(from:number,to:number)=>void} zoom @param {boolean} [fill] @param {boolean} [hourly] */
function plotTrend(doc, id, dates, lines, intervalDays, zoom, fill = false, hourly = false) {
  const chart = node(doc, id);
  chart.replaceChildren();
  const max = Math.max(0, ...lines.flatMap(line => line.values));
  if (!max) {
    const empty = label(doc, "p", lines.length ? "No recorded activity." : "Select a client.");
    empty.className = "empty";
    chart.append(empty);
    return;
  }
  const step = Math.ceil(max / 4);
  const ceiling = step * 4;
  const plot = doc.createElement("div");
  plot.className = "adoption-plot";
  const scale = doc.createElement("div");
  scale.className = "y-axis";
  for (let i = 4; i >= 0; i--) scale.append(label(doc, "span", number.format(step * i)));
  const graph = doc.createElement("div");
  graph.className = "adoption-graph";
  const positions = doc.createElement("div");
  positions.className = "chart-positions";
  const axis = doc.createElement("div");
  axis.className = "x-axis";
  axis.style.setProperty("--buckets", String(dates.length));
  const ticks = new Set(Array.from({length: 7}, (_,i) => Math.round(i * (dates.length - 1) / 6)));
  const selectRange = (/** @type {number} */ first, /** @type {number} */ last) => {
    const start = dates[Math.min(first,last)];
    const end = dates[Math.max(first,last)];
    if (start !== undefined && end !== undefined) {
      // Hour buckets belong to one day, so a selection keeps that day.
      if (hourly) zoom(Math.floor(start / 86_400_000) * 86_400_000, Math.floor(end / 86_400_000) * 86_400_000);
      else zoom(start, end + (intervalDays - 1) * 86_400_000);
    }
  };
  dates.forEach((at,index) => {
    const date = (hourly ? chartHour : chartDate).format(at);
    const description = [date + " UTC", ...lines.map(line => `${line.name} ${number.format(line.values[index] ?? 0)}`)].join(" · ");
    const point = doc.createElement("button");
    point.type = "button";
    point.className = "chart-point";
    point.setAttribute("aria-label", description);
    point.dataset.tip = description;
    point.addEventListener("click", event => { if (event.detail === 0) selectRange(index,index); });
    positions.append(point);
    if (ticks.has(index)) {
      const tick = label(doc, "span", date);
      tick.style.gridColumn = String(index + 1);
      axis.append(tick);
    }
  });
  const brush = doc.createElement("div");
  brush.className = "chart-brush";
  brush.hidden = true;
  let start = -1;
  const bucketAt = (/** @type {PointerEvent} */ event) => {
    const { left,width } = graph.getBoundingClientRect();
    return Math.max(0, Math.min(dates.length - 1, Math.floor((event.clientX - left) / width * dates.length)));
  };
  graph.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    start = bucketAt(event);
    graph.setPointerCapture(event.pointerId);
  });
  graph.addEventListener("pointermove", event => {
    if (start < 0) return;
    const at = bucketAt(event);
    brush.hidden = false;
    brush.style.left = `${100 * Math.min(start, at) / dates.length}%`;
    brush.style.width = `${100 * (Math.abs(at - start) + 1) / dates.length}%`;
  });
  graph.addEventListener("pointerup", event => {
    if (start >= 0 && start !== bucketAt(event)) selectRange(start,bucketAt(event));
    start = -1;
    brush.hidden = true;
  });
  graph.addEventListener("pointercancel", () => { start = -1; brush.hidden = true; });
  const units = label(doc, "span", intervalDays > 1 ? `UTC · ${intervalDays}d` : "UTC");
  units.className = "chart-unit";
  graph.append(chartLines(doc, lines, ceiling, 180, fill), positions, brush);
  plot.append(scale, graph, units, axis);
  chart.append(plot);
}

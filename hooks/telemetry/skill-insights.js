import { skillNames } from "./contracts.mjs";

const number = new Intl.NumberFormat();
const percentage = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const share = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
const svgNamespace = "http://www.w3.org/2000/svg";
const clientNames = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", kiro: "Kiro", crew: "Kiro Crew", pi: "Pi", opencode: "OpenCode", kilo: "Kilo", vibe: "Mistral Vibe", freehand: "Freehand" };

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

/** @param {Document} doc @param {string} tag @param {string} value @param {string} [className] */
function label(doc, tag, value, className = "") {
  const el = doc.createElement(tag);
  el.textContent = value;
  if (className) el.className = className;
  return el;
}

/** @param {import("./contracts.mjs").CoverageRatio} ratio */
function coverageLabel(ratio) {
  return ratio.total ? `${percentage.format(ratio.matched / ratio.total)} (${number.format(ratio.matched)}/${number.format(ratio.total)})` : "No data";
}

/** @param {Document} doc @param {string} id @param {string} toggleId @param {{name:string,count:number}[]} rows */
function bars(doc, id, toggleId, rows) {
  const panel = node(doc, id);
  const toggle = node(doc, toggleId);
  let expanded = toggle.getAttribute("aria-expanded") === "true";
  toggle.hidden = rows.length <= 3;
  if (toggle.hidden) expanded = false;
  const render = () => {
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? "Show less" : "Show more";
    panel.replaceChildren();
    if (!rows.length) panel.append(label(doc, "p", "No recorded data.", "empty"));
    const max = Math.max(1, ...rows.map(row => row.count));
    for (const row of expanded ? rows : rows.slice(0, 3)) {
      const line = doc.createElement("div");
      line.className = "bar";
      const name = label(doc, "span", row.name, "ell");
      name.title = row.name;
      const track = doc.createElement("span");
      track.className = "trk";
      track.setAttribute("aria-hidden", "true");
      const fill = doc.createElement("i");
      fill.style.width = `${100 * row.count / max}%`;
      track.append(fill);
      line.append(name, track, label(doc, "span", number.format(row.count), "n"));
      panel.append(line);
    }
  };
  render();
  toggle.onclick = () => { expanded = !expanded; render(); };
}

/** @param {{id:string,count:number}[]} rows */
function countRows(rows) {
  return [...rows].sort((a,b) => b.count - a.count || a.id.localeCompare(b.id)).map(row => ({name:row.id,count:row.count}));
}

/** One row per skill: invocations, routing rate, and who triggered it.
 * @param {Document} doc @param {import("./contracts.mjs").OverviewResponse} data @param {ReturnType<typeof rankedSkills>} skills @param {(skill:string)=>void} choose */
function skillTable(doc, data, skills, choose) {
  const body = node(doc, "skill-rows");
  body.replaceChildren();
  if (!skills.length) body.append(label(doc, "p", "No recorded data.", "empty"));
  const max = Math.max(1, ...skills.map(row => row.calls));
  for (const row of skills) {
    const line = doc.createElement("div");
    line.className = "rw";
    const name = label(doc, "button", row.name, "ell t-item");
    name.setAttribute("type", "button");
    name.title = row.name;
    name.addEventListener("click", () => choose(row.name));
    const calls = doc.createElement("div");
    calls.className = "bar";
    const callTrack = doc.createElement("span");
    callTrack.className = "trk";
    const callFill = doc.createElement("i");
    callFill.style.width = `${100 * row.calls / max}%`;
    callFill.className = "c2";
    callTrack.append(callFill);
    calls.append(callTrack, label(doc, "span", number.format(row.calls), "n"));
    const coverage = data.coverage.skills.find(item => item.id === row.name);
    const rate = doc.createElement("div");
    rate.className = "routing-value";
    rate.append(label(doc, "span", coverage ? `Sessions: ${coverageLabel(coverage.session)}` : "No data", "n"));
    if (coverage) rate.append(label(doc, "span", `Turns: ${coverageLabel(coverage.turn)}`, "n"));
    const origins = Object.entries({ You: row.manual, Model: row.agent, Unknown: row.unknown }).map(([source, count]) => {
      const cell = label(doc, "span", number.format(count), "origin-count");
      cell.setAttribute("data-label", source);
      return cell;
    });
    line.append(name, calls, rate, ...origins);
    body.append(line);
  }
}

/** @param {Document} doc @param {import("./contracts.mjs").OverviewResponse} data @param {(skill:string)=>void} choose */
export function drawSkillInsights(doc, data, choose) {
  const skills = rankedSkills(data.actions, "calls").filter(row => row.calls > 0 || data.coverage.skills.some(item => item.id === row.name && item.turn.total > 0));
  skillTable(doc, data, skills, choose);
  bars(doc, "subagent-reads", "subagent-expand", countRows(data.subagentReads));
  bars(doc, "version-counts", "versions-expand", countRows(data.versions));
  node(doc, "read-count").textContent = `${number.format(data.references.reduce((total,row) => total + row.count, 0))} reference reads`;
  const { session, turn, historical, reads, excluded } = data.coverage;
  node(doc, "routing-rate").textContent = session.total ? percentage.format(session.matched / session.total) : "—";
  node(doc, "routing-count").textContent = session.total ? `${number.format(session.matched)} of ${number.format(session.total)} skill and session pairs` : "No invoked sessions";
  node(doc, "turn-coverage").textContent = coverageLabel(turn);
  node(doc, "historical-coverage").textContent = coverageLabel(historical);
  node(doc, "coverage-reads").textContent = `Direct reads: ${number.format(reads.direct)} (${number.format(reads.earlier)} earlier, ${number.format(reads.unmatched)} unmatched). Unknown attribution: ${number.format(reads.unknown)}. Unverified: ${number.format(reads.unverified)}. Unresolved: ${number.format(reads.unresolved)}.`;
  node(doc, "coverage-excluded").textContent = `${number.format(excluded.incomplete)} incomplete, ${number.format(excluded.inferred)} inferred, ${number.format(excluded.unknown)} unknown.`;
  const coverageBreakdown = node(doc, "coverage-breakdown");
  coverageBreakdown.replaceChildren();
  for (const [title, rows] of /** @type {const} */ ([["Role", data.coverage.roles], ["Version", data.coverage.versions]])) {
    for (const row of rows) coverageBreakdown.append(label(doc, "p", `${title} ${row.id}: sessions ${coverageLabel(row.session)}, turns ${coverageLabel(row.turn)}`, "t-detail"));
  }
  const hostCounts = Object.entries(data.sessionHosts).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  const sessionTotal = hostCounts.reduce((sum, [, count]) => sum + count, 0);
  const [top] = hostCounts;
  const breakdown = node(doc, "session-breakdown");
  breakdown.textContent = !top ? "No sessions in this view" : hostCounts.length === 1
    ? `All in ${clientNames[/** @type {import("./contracts.mjs").Host} */ (top[0])]}`
    : `${share.format(top[1] / sessionTotal)} of them in ${clientNames[/** @type {import("./contracts.mjs").Host} */ (top[0])]}`;
  breakdown.title = hostCounts.map(([client, count]) => `${clientNames[/** @type {import("./contracts.mjs").Host} */ (client)]} ${number.format(count)}`).join(" · ");
}

/** @param {import("./contracts.mjs").OverviewResponse} data */
function routingTotals(data) {
  return { total: data.coverage.session.total, followed: data.coverage.session.matched };
}

/** Change badges compare with the previous period of equal length. No previous data, no badge.
 * @param {Document} doc @param {import("./contracts.mjs").OverviewResponse} data @param {import("./contracts.mjs").OverviewResponse|undefined} previous */
export function drawDeltas(doc, data, previous) {
  /** @param {string} id @param {string|undefined} text @param {number} sign */
  const badge = (id, text, sign) => {
    const el = node(doc, id);
    el.hidden = text === undefined;
    el.textContent = text ?? "";
    el.className = `delta ${sign > 0 ? "up" : sign < 0 ? "down" : ""}`.trim();
  };
  /** @param {number} now @param {number} before @returns {[string|undefined, number]} */
  const change = (now, before) => {
    if (!before) return [undefined, 0];
    const value = (now - before) / before;
    return [`${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(Math.round(value * 100))}%`, Math.sign(value)];
  };
  const sessions = (/** @type {import("./contracts.mjs").OverviewResponse} */ item) => Object.values(item.sessionHosts).reduce((sum, count) => sum + count, 0);
  if (!previous) { for (const id of ["sessions-delta", "skills-delta", "routing-delta"]) badge(id, undefined, 0); return; }
  badge("sessions-delta", ...change(sessions(data), sessions(previous)));
  badge("skills-delta", ...change(data.counts.skills, previous.counts.skills));
  const now = routingTotals(data);
  const before = routingTotals(previous);
  if (!now.total || !before.total) badge("routing-delta", undefined, 0);
  else {
    const points = 100 * (now.followed / now.total - before.followed / before.total);
    badge("routing-delta", `${points > 0 ? "+" : points < 0 ? "−" : ""}${Math.abs(Math.round(points * 10) / 10)} pt`, 0);
  }
}

/** @typedef {"name"|"skill"|"count"} ReferenceSort */
const referencePageSize = 10;

/** @param {{id:string,count:number}[]} references @param {ReferenceSort} key @param {number} direction @param {string} query @param {number} page */
export function referencePage(references, key, direction, query, page) {
  const rows = references.map(row => {
    const slash = row.id.indexOf("/");
    return { count: row.count, skill: row.id.slice(0, slash), name: row.id.slice(slash + 1) };
  });
  const covered = rows.filter(row => row.count > 0).length;
  const term = query.trim().toLocaleLowerCase();
  const matches = rows.filter(row => `${row.skill}/${row.name}`.toLocaleLowerCase().includes(term));
  matches.sort((a,b) => direction * (key === "count" ? a.count - b.count : a[key].localeCompare(b[key])) ||
    a.name.localeCompare(b.name) || a.skill.localeCompare(b.skill));
  const current = Math.max(0, Math.min(page, Math.ceil(matches.length / referencePageSize) - 1));
  return { covered, total: rows.length, matches: matches.length, page: current, rows: matches.slice(current * referencePageSize, current * referencePageSize + referencePageSize) };
}

/** @param {Document} doc @param {{id:string,count:number}[]} references @param {ReferenceSort} key @param {number} direction @param {string} [query] @param {number} [page] */
export function drawReferences(doc, references, key, direction, query = "", page = 0) {
  const result = referencePage(references, key, direction, query, page);
  for (const column of ["name", "skill", "count"]) {
    const heading = node(doc, `ref-${column}-heading`);
    const sorted = column === key ? direction < 0 ? "descending" : "ascending" : "none";
    heading.setAttribute("data-sort", sorted);
    heading.setAttribute("aria-sort", sorted);
    const button = node(doc, `ref-${column}-sort`);
    const name = column === "name" ? "Reference" : column === "skill" ? "Skill" : "Reads";
    button.setAttribute("aria-label", sorted === "none" ? name : `${name}, sorted ${sorted}`);
  }
  node(doc, "ref-summary").textContent = `${result.covered} of ${result.total} references read`;
  const body = node(doc, "reference-rows");
  const max = Math.max(1, ...references.map(row => row.count));
  body.replaceChildren(...result.rows.map(item => {
    const row = doc.createElement("div");
    row.className = "lrow rrow";
    row.setAttribute("role", "row");
    const name = label(doc, "span", item.name, "reference-name");
    name.title = `${item.skill}/${item.name}`;
    const skill = label(doc, "span", item.skill, "t-detail");
    skill.title = item.skill;
    const reads = doc.createElement("span");
    reads.className = "reference-reads";
    const track = doc.createElement("span");
    track.className = "trk";
    track.setAttribute("aria-hidden", "true");
    const fill = doc.createElement("i");
    fill.style.width = `${100 * item.count / max}%`;
    track.append(fill);
    reads.append(track, label(doc, "span", number.format(item.count), "mono nw"));
    for (const cell of [name, skill, reads]) cell.setAttribute("role", "cell");
    row.append(name, skill, reads);
    return row;
  }));
  if (!result.matches) {
    const row = doc.createElement("div");
    row.setAttribute("role", "row");
    const cell = label(doc, "div", query.trim() ? "No references match your search." : "No recorded data.", "empty");
    cell.setAttribute("role", "cell");
    row.append(cell);
    body.append(row);
  }
  const start = result.page * referencePageSize;
  node(doc, "reference-count").textContent = result.matches ? `${start + 1} to ${start + result.rows.length} of ${result.matches}` : "0 references";
  node(doc, "reference-page").textContent = `Page ${result.page + 1} of ${Math.max(1, Math.ceil(result.matches / referencePageSize))}`;
  /** @type {HTMLButtonElement} */ (node(doc, "reference-previous")).disabled = result.page === 0;
  /** @type {HTMLButtonElement} */ (node(doc, "reference-next")).disabled = start + referencePageSize >= result.matches;
  return result.page;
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
      if (check.direction !== undefined && (typeof check.direction !== "string" || !["required", "forbidden", "alternative"].includes(check.direction))) throw new Error("Invalid selection direction.");
      checks.push({ ...check, ...(typeof check.direction === "string" ? { direction: check.direction } : {}), caseId: trial.caseId, expected: check.expected, observed: check.observed, coverageId: check.coverageId, outcome: String(check.outcome) });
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

/** @param {ReturnType<typeof routingChecks>} checks */
export function summarizeReferenceRouting(checks) {
  /** @type {Map<string, {coverageId: string, caseId: string, direction: string, pass: number, fail: number, inconclusive: number}>} */
  const rows = new Map();
  for (const { coverageId, caseId, direction, outcome } of checks) {
    if (coverageId.endsWith("/router")) continue;
    const expectedDirection = typeof direction === "string" ? direction : "unknown";
    const key = JSON.stringify([coverageId, caseId, expectedDirection]);
    const row = rows.get(key) ?? { coverageId, caseId, direction: expectedDirection, pass: 0, fail: 0, inconclusive: 0 };
    if (outcome === "pass" || outcome === "fail" || outcome === "inconclusive") row[outcome]++;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.coverageId.localeCompare(b.coverageId) || a.caseId.localeCompare(b.caseId) || a.direction.localeCompare(b.direction));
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
  node(doc, "eval-reference-summary").hidden = true;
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
    const references = summarizeReferenceRouting(checks);
    node(doc, "eval-reference-rows").replaceChildren(...references.map(({ coverageId, caseId, direction, pass, fail, inconclusive }) => {
      const row = doc.createElement("tr");
      const heading = label(doc, "th", coverageId);
      heading.setAttribute("scope", "row");
      row.append(heading, label(doc, "td", caseId), label(doc, "td", direction),
        ...[pass, fail, inconclusive].map(count => label(doc, "td", number.format(count))));
      return row;
    }));
    node(doc, "eval-reference-summary").hidden = !references.length;
    for (const check of [...failed, ...unknown, ...checks.filter(c => c.outcome === "pass")]) {
      const row = doc.createElement("div");
      row.className = "evrow";
      row.append(label(doc, "span", `${check.outcome} · ${check.coverageId} · ${check.caseId}`, "t-item"),
        label(doc, "span", `Expected: ${check.expected}. Observed: ${check.observed}.${check.direction ? ` Direction: ${check.direction}.` : ""}`, "t-detail"));
      results.append(row);
    }
  } catch (error) {
    if (picker.files?.[0] === file) status.textContent = error instanceof Error ? error.message : "Could not read the evaluation report.";
  }
}

const chartDate = new Intl.DateTimeFormat(undefined, { month: "2-digit", day: "2-digit", timeZone: "UTC" });
const chartHour = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const tipDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
let gradients = 0;

/** @typedef {{name:string, color:string, values:number[]}} GraphSeries */

/** Smooth Catmull-Rom curve through the points, in a 0..100 box.
 * @param {[number, number][]} points */
function curve(points) {
  const f = (/** @type {number} */ n) => n.toFixed(2);
  return points.map(([x, y], i) => {
    if (!i) return `M${f(x)},${f(y)}`;
    const [x0, y0] = /** @type {[number, number]} */ (points[i - 1]);
    const [xa, ya] = points[i - 2] ?? [x0, y0], [xb, yb] = points[i + 1] ?? [x, y], k = .18;
    const clamp = (/** @type {number} */ v) => Math.min(100, Math.max(0, v));
    return `C${f(x0 + (x - xa) * k)},${f(clamp(y0 + (y - ya) * k))} ${f(x - (xb - x0) * k)},${f(clamp(y - (yb - y0) * k))} ${f(x)},${f(y)}`;
  }).join("");
}

/** The latest bucket is still filling when its period has not ended, so it is drawn dashed and left out of the fill.
 * @param {Document} doc @param {GraphSeries[]} series @param {number} ceiling @param {boolean} fill @param {boolean} [partial] */
function chartLines(doc, series, ceiling, fill, partial = false) {
  const svg = doc.createElementNS(svgNamespace, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  series.forEach(({ values, color }, index) => {
    const y = (/** @type {number} */ value) => 100 - value / ceiling * 100;
    // One value draws a flat line across the plot.
    /** @type {[number, number][]} */
    const points = values.length === 1 ? [[0, y(/** @type {number} */ (values[0]))], [100, y(/** @type {number} */ (values[0]))]] : values.map((value, i) => [i / (values.length - 1) * 100, y(value)]);
    const open = partial && points.length > 2;
    const closed = open ? points.slice(0, -1) : points;
    const path = curve(closed);
    const end = /** @type {[number, number]} */ (closed.at(-1));
    const group = doc.createElementNS(svgNamespace, "g");
    group.setAttribute("class", color);
    if (fill && index === 0) {
      const id = `fade-${++gradients}`;
      const defs = doc.createElementNS(svgNamespace, "defs");
      const gradient = doc.createElementNS(svgNamespace, "linearGradient");
      gradient.setAttribute("id", id);
      gradient.setAttribute("x1", "0"); gradient.setAttribute("y1", "0"); gradient.setAttribute("x2", "0"); gradient.setAttribute("y2", "1");
      for (const [offset, className] of /** @type {const} */ ([["0", "grad-top"], [".7", "grad-mid"], ["1", "grad-end"]])) {
        const stop = doc.createElementNS(svgNamespace, "stop");
        stop.setAttribute("offset", offset);
        stop.setAttribute("class", className);
        gradient.append(stop);
      }
      defs.append(gradient);
      const area = doc.createElementNS(svgNamespace, "path");
      area.setAttribute("class", "area-g");
      area.setAttribute("fill", `url(#${id})`);
      area.setAttribute("d", `${path}L${end[0].toFixed(2)},100L0,100Z`);
      group.append(defs, area);
    }
    const line = doc.createElementNS(svgNamespace, "path");
    line.setAttribute("class", "ln-s");
    line.setAttribute("d", path);
    group.append(line);
    const last = points.at(-1);
    if (open && last) {
      const tail = doc.createElementNS(svgNamespace, "path");
      tail.setAttribute("class", "ln-s partial");
      tail.setAttribute("d", `M${end[0].toFixed(2)},${end[1].toFixed(2)}L${last[0].toFixed(2)},${last[1].toFixed(2)}`);
      group.append(tail);
    }
    svg.append(group);
  });
  return svg;
}

/** The dot marks the latest complete value; a partial bucket keeps its dashed tail without one.
 * @param {Document} doc @param {GraphSeries[]} series @param {number} ceiling @param {boolean} [partial] */
function endDots(doc, series, ceiling, partial = false) {
  return series.filter(({ values }) => values.length > 1).map(({ values, color }) => {
    const open = partial && values.length > 2;
    const dot = doc.createElement("i");
    dot.className = `dot ${color}`;
    dot.style.top = `${100 - /** @type {number} */ (values.at(open ? -2 : -1)) / ceiling * 100}%`;
    if (open) dot.style.right = `${100 / (values.length - 1)}%`;
    return dot;
  });
}

/** @param {Document} doc @param {import("./contracts.mjs").OverviewResponse} data @param {string} host
 * @param {(from:number, to:number)=>void} zoom */
export function drawAdoptionTrend(doc, data, host, zoom) {
  const { series, intervalDays } = data;
  const hourly = data.seriesIntervalMs < 86_400_000;
  const calls = series.map(point => point.calls);
  const sessions = series.map(point => Object.values(point.hostSessions).reduce((sum, count) => sum + count, 0));
  const latest = series.at(-1);
  const partial = latest !== undefined && latest.at + data.seriesIntervalMs > Date.now();
  for (const [id, values, color] of /** @type {const} */ ([["calls-spark", calls, "c2"], ["sessions-spark", sessions, "c4"]])) {
    const ceiling = Math.max(1, ...values) * 1.15;
    const holder = node(doc, id);
    holder.replaceChildren();
    if (values.length > 1) holder.append(chartLines(doc, [{ name: "", color, values }], ceiling, true, partial), ...endDots(doc, [{ name: "", color, values }], ceiling, partial));
  }
  for (const [id, kind, color] of /** @type {const} */ ([["routing-spark", "session", "c2"], ["turn-coverage-spark", "turn", "c4"]])) {
    const holder = node(doc, id);
    holder.replaceChildren();
    const values = series.map(point => {
      const ratio = point.coverage?.[kind];
      return ratio?.total ? ratio.matched / ratio.total : null;
    });
    if (values.length < 2 || values.every(value => value === null)) continue;
    const svg = doc.createElementNS(svgNamespace, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const group = doc.createElementNS(svgNamespace, "g");
    group.setAttribute("class", color);
    /** @type {[number, number][]} */
    let points = [];
    const flush = () => {
      const first = points[0];
      if (!first) return;
      const path = doc.createElementNS(svgNamespace, "path");
      path.setAttribute("class", "ln-s");
      path.setAttribute("d", points.length === 1 ? `M${first[0].toFixed(2)},${first[1].toFixed(2)}h0.5` : curve(points));
      group.append(path);
      points = [];
    };
    values.forEach((value, i) => {
      if (value === null) flush();
      else points.push([100 * i / (values.length - 1), 100 - 100 * value]);
    });
    flush();
    svg.append(group);
    holder.append(svg);
  }
  const clients = /** @type {(keyof typeof clientNames)[]} */ (Object.keys(clientNames)).filter(name => data.availableClients.includes(name) && (!host || name === host));
  const all = clients.map(client => ({ name: clientNames[client], color: client, values: series.map(point => point.hostSessions[client]) }));
  const dates = series.map(point => point.at);
  const legend = node(doc, "session-legend");
  legend.replaceChildren();
  const active = new Set(all.map(({ name }) => name));
  const drawSessions = () => plotTrend(doc, "session-chart", dates, all.filter(item => active.has(item.name)), intervalDays, zoom, true, hourly, partial);
  for (const line of all) {
    const toggle = label(doc, "button", line.name, line.color);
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
  plotTrend(doc, "chart", dates, [{ name: "Invocations", color: "c2", values: calls }], intervalDays, zoom, true, hourly, partial);
  node(doc, "chart-details").hidden = !series.some(point => point.calls || point.reads || point.coverage?.turn.total);
  node(doc, "chart-table").replaceChildren(...series.map(({ at, calls, reads, coverage }) => {
    const row = doc.createElement("tr");
    row.append(label(doc, "td", (hourly ? chartHour : chartDate).format(at)), label(doc, "td", number.format(calls)), label(doc, "td", number.format(reads)),
      label(doc, "td", coverage ? coverageLabel(coverage.session) : "No data"),
      label(doc, "td", coverage ? coverageLabel(coverage.turn) : "No data"));
    return row;
  }));
}

/** @param {Document} doc @param {string} id @param {number[]} dates @param {GraphSeries[]} lines
 * @param {number} intervalDays @param {(from:number,to:number)=>void} zoom @param {boolean} [fill] @param {boolean} [hourly] @param {boolean} [partial] */
function plotTrend(doc, id, dates, lines, intervalDays, zoom, fill = false, hourly = false, partial = false) {
  const chart = node(doc, id);
  chart.replaceChildren();
  const max = Math.max(0, ...lines.flatMap(line => line.values));
  if (!max) {
    chart.append(label(doc, "p", lines.length ? "No recorded activity." : "Select a client.", "empty"));
    return;
  }
  // Round axis steps: 1, 2 or 5 times a power of ten.
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, ([1, 2, 5].find(factor => factor * power >= rough) ?? 10) * power);
  const ceiling = step * 4;
  const scale = doc.createElement("div");
  scale.className = "y";
  for (let i = 4; i >= 0; i--) scale.append(label(doc, "span", number.format(step * i)));
  const plot = doc.createElement("div");
  plot.className = "plot";
  const count = dates.length;
  const xAt = (/** @type {number} */ index) => count > 1 ? index / (count - 1) * 100 : 50;
  const points = doc.createElement("div");
  points.className = "points";
  points.style.setProperty("--buckets", String(count));
  const axis = doc.createElement("div");
  axis.className = "x";
  const ticks = new Set(Array.from({ length: Math.min(7, count) }, (_, i) => count > 1 ? Math.round(i * (count - 1) / (Math.min(7, count) - 1)) : 0));
  const selectRange = (/** @type {number} */ first, /** @type {number} */ last) => {
    const start = dates[Math.min(first, last)];
    const end = dates[Math.max(first, last)];
    if (start !== undefined && end !== undefined) {
      // Hour buckets belong to one day, so a selection keeps that day.
      if (hourly) zoom(Math.floor(start / 86_400_000) * 86_400_000, Math.floor(end / 86_400_000) * 86_400_000);
      else zoom(start, end + (intervalDays - 1) * 86_400_000);
    }
  };
  const format = hourly ? chartHour : chartDate;
  dates.forEach((at, index) => {
    const date = format.format(at);
    const description = [date + " UTC", ...lines.map(line => `${line.name} ${number.format(/** @type {number} */ (line.values[index]))}`)].join(" · ");
    const point = doc.createElement("button");
    point.type = "button";
    point.setAttribute("aria-label", description);
    point.addEventListener("click", event => { if (event.detail === 0) selectRange(index, index); });
    points.append(point);
    if (ticks.has(index)) {
      const tick = label(doc, "span", date);
      tick.style.left = `${xAt(index)}%`;
      axis.append(tick);
    }
  });
  const crosshair = doc.createElement("span");
  crosshair.className = "xh";
  crosshair.hidden = true;
  const tooltip = doc.createElement("span");
  tooltip.className = "tip";
  tooltip.hidden = true;
  const brush = doc.createElement("div");
  brush.className = "brush";
  brush.hidden = true;
  const indexAt = (/** @type {PointerEvent} */ event) => {
    const { left, width } = plot.getBoundingClientRect();
    return Math.max(0, Math.min(count - 1, Math.round((event.clientX - left) / width * (count - 1))));
  };
  let start = -1;
  plot.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    start = indexAt(event);
    plot.setPointerCapture(event.pointerId);
  });
  plot.addEventListener("pointermove", event => {
    const index = indexAt(event);
    const x = xAt(index);
    crosshair.hidden = tooltip.hidden = false;
    crosshair.style.left = `${x}%`;
    const stamp = new Date(/** @type {number} */ (dates[index]));
    const when = hourly ? `${tipDate.format(stamp)}, ${chartHour.format(stamp)}` : tipDate.format(stamp);
    const head = label(doc, "b", partial && index === count - 1 ? `${when} · so far` : when);
    tooltip.replaceChildren(head, ...lines.map(line => {
      const row = doc.createElement("span");
      row.className = line.color;
      row.append(doc.createElement("i"), line.name, label(doc, "em", number.format(/** @type {number} */ (line.values[index]))));
      return row;
    }));
    tooltip.style.left = `${x}%`;
    tooltip.classList.toggle("flip", x > 62);
    if (start >= 0) {
      brush.hidden = false;
      brush.style.left = `${xAt(Math.min(start, index))}%`;
      brush.style.width = `${Math.max(1, xAt(Math.max(start, index)) - xAt(Math.min(start, index)))}%`;
    }
  });
  plot.addEventListener("pointerleave", () => { crosshair.hidden = tooltip.hidden = true; });
  plot.addEventListener("pointerup", event => {
    if (start >= 0 && start !== indexAt(event)) selectRange(start, indexAt(event));
    start = -1;
    brush.hidden = true;
  });
  plot.addEventListener("pointercancel", () => { start = -1; brush.hidden = true; });
  plot.append(chartLines(doc, lines, ceiling, fill, partial), ...endDots(doc, lines, ceiling, partial), points, brush, crosshair, tooltip);
  chart.append(scale, plot, axis);
}

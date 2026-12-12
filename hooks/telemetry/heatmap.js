// @ts-check
const bands = ["Under 15s", "15–30s", "30–60s", "1–2m", "2–5m", "5m and up"];
const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const hour = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const day = 86_400_000;

/** @param {number} at @param {number} intervalMs @param {number} band */
export function heatLabel(at, intervalMs, band) {
  const end = at + intervalMs;
  const period = intervalMs < day ? `${date.format(at)}, ${hour.format(at)}–${hour.format(end)}`
    : intervalMs === day ? date.format(at) : date.formatRange(at, Math.max(at, Math.min(Date.now(), end - 1)));

  return `${period} UTC · ${bands[band]}`;
}

/** @param {Document} doc @param {HTMLElement} chart @param {HTMLElement} readout
 * @param {import("./contracts.mjs").OverviewResponse} data
 * @param {{at:number,band:number}|null} selected
 * @param {(at:number,band:number)=>void} choose */
export function drawHeatmap(doc, chart, readout, data, selected, choose) {
  const columns = data.heatmap;
  const maximum = Math.max(0, ...columns.flatMap(column => column.bands));
  chart.replaceChildren();
  const hint = selected ? heatLabel(selected.at, data.heatmapIntervalMs, selected.band) : "";
  readout.textContent = maximum ? hint : "No timed turns in this period.";
  if (!maximum) return;
  const tip = doc.createElement("span");
  tip.className = "heat-tooltip";
  tip.hidden = true;
  tip.setAttribute("aria-hidden", "true");
  const grid = doc.createElement("div");
  grid.className = "heat-grid";
  grid.style.setProperty("--columns", String(columns.length));
  /** @type {HTMLButtonElement[]} */
  const cells = [];
  /** @type {(() => void) | null} */
  let hovered = null;
  /** @type {(() => void) | null} */
  let focused = null;
  const restore = () => {
    const active = hovered ?? focused;
    if (active) active();
    else { tip.hidden = true; readout.textContent = hint; }
  };
  for (let band = bands.length - 1; band >= 0; band--) {
    const label = doc.createElement("span");
    label.className = "heat-axis";
    label.textContent = /** @type {string} */ (bands[band]);
    grid.append(label);
    for (const column of columns) {
      const count = /** @type {number} */ (column.bands[band]);
      const cell = doc.createElement("button");
      cell.type = "button";
      cell.className = "heat-cell";
      cell.dataset.level = String(count ? Math.ceil(5 * Math.log1p(count) / Math.log1p(maximum)) : 0);
      const future = column.at > Date.now();
      if (future) cell.dataset.future = "true";
      const value = future ? "Upcoming period" : `${count} timed ${count === 1 ? "turn" : "turns"}`;
      const description = `${heatLabel(column.at, data.heatmapIntervalMs, band)} · ${value}`;
      cell.setAttribute("aria-label", description);
      cell.setAttribute("aria-pressed", String(selected?.at === column.at && selected.band === band));
      cell.setAttribute("aria-disabled", String(!count));
      cell.tabIndex = cells.length === 0 ? 0 : -1;
      const index = cells.length;
      cells.push(cell);
      cell.addEventListener("keydown", event => {
        if (event.key === "Escape") { tip.hidden = true; return; }
        const offsets = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns.length, ArrowUp: -columns.length };
        if (!(event.key in offsets)) return;
        event.preventDefault();
        const offset = offsets[/** @type {keyof typeof offsets} */ (event.key)];
        cells[Math.min(cells.length - 1, Math.max(0, index + offset))]?.focus();
      });
      const inspect = () => {
        readout.textContent = description;
        tip.textContent = description;
        tip.hidden = false;
        const x = cell.offsetLeft + cell.offsetWidth / 2 - tip.offsetWidth / 2;
        tip.style.left = Math.max(0, Math.max(chart.scrollLeft, Math.min(x, chart.scrollLeft + chart.clientWidth - tip.offsetWidth))) + "px";
        tip.style.top = (cell.offsetTop > tip.offsetHeight + 5 ? cell.offsetTop - tip.offsetHeight - 5 : cell.offsetTop + cell.offsetHeight + 4) + "px";
      };
      cell.addEventListener("pointerenter", () => { hovered = inspect; inspect(); });
      cell.addEventListener("focus", () => {
        focused = inspect;
        for (const other of cells) other.tabIndex = other === cell ? 0 : -1;
        inspect();
      });
      cell.addEventListener("pointerleave", () => { hovered = null; restore(); });
      cell.addEventListener("blur", () => { focused = null; restore(); });
      cell.addEventListener("click", () => { if (count) choose(column.at, band); });
      grid.append(cell);
    }
  }
  grid.append(doc.createElement("span"));
  const every = data.heatmapIntervalMs < day ? day / data.heatmapIntervalMs : Math.ceil(columns.length / 5);
  columns.forEach((column, i) => {
    const tick = doc.createElement("span");
    tick.className = "heat-tick";
    if (i % every === 0) tick.textContent = date.format(column.at);
    grid.append(tick);
  });
  chart.append(grid, tip);
}

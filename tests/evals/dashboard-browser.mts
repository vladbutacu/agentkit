/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

import { decodeEmbeddedReports, loadReports } from './dashboard-reports.mts';
import type { DashboardCheck, DashboardCoverage, DashboardReport, DashboardTrial, EmbeddedReport } from './dashboard-reports.mts';
import { renderDetails, renderEvidence } from './dashboard-details.mts';
import type { Finding } from './dashboard-details.mts';
import { addRow, batchConfiguration, byId, caseLabel, chartText, count, element, empty, number, runMetric, statusName, summarize } from './dashboard-view.mts';

type TrialBatch = { report: DashboardReport; trials: [DashboardTrial, ...DashboardTrial[]]; fingerprint?: string };
type TrialSeries = { current: TrialBatch; prior: TrialBatch | null };
type CoverageFinding = Pick<Finding, 'report' | 'trial'> & { check: DashboardCheck };
type CoverageValues = [string, number | null, number | null, number | null, number];
type CoverageColumn = 0 | 1 | 2 | 3 | 4;

let reports: DashboardReport[] = [];
let filesByPath: ReadonlyMap<string, EmbeddedReport> = new Map();
let catalog: DashboardCoverage[] = [];
let selectedArea = '';
let coverageSort: { column: CoverageColumn; direction: number } | null = null;
const trialDialog = element('trial-panel', HTMLDialogElement);
let evidenceOpener: HTMLElement | undefined;
let pressedBackdrop = false;
const measurementTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const runTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
function currentSeries(reports: DashboardReport[]): TrialSeries[] {
  const series = new Map<string, TrialSeries>();
  for (const report of reports) {
    if (report.legacy) continue;
    const batches = new Map<string, TrialBatch['trials']>();
    for (const trial of report.trials) {
      const metadata = trial.metadata ?? {};
      if (metadata.pairId || metadata.variant === 'absent') continue;
      const key = JSON.stringify([trial.caseId, metadata.host, metadata.variant,
        metadata.model ?? report.model, metadata.reasoning ?? report.effort]);
      const batch = batches.get(key);
      if (batch) batch.push(trial);
      else batches.set(key, [trial]);
    }
    for (const [key, trials] of batches) {
      const fingerprint = trials[0].metadata?.suiteFingerprint;
      const batch = { report, trials, fingerprint };
      const slot = series.get(key);
      if (!slot) series.set(key, { current: batch, prior: null });
      else if (!slot.prior && fingerprint && fingerprint === slot.current.fingerprint) slot.prior = batch;
    }
  }
  return [...series.values()];
}

function behaviorPassRate(checks: DashboardCheck[]) {
  const graded = checks.filter(check => check.category !== 'selection' && ['pass', 'fail'].includes(check.outcome));
  const required = checks.filter(check => check.category !== 'selection');
  return graded.length && graded.length === required.length
    ? graded.filter(check => check.outcome === 'pass').length / graded.length : null;
}

function compareCoverage(id: string, series: TrialSeries[]) {
  const deltas = [];
  for (const { current, prior } of series) {
    if (!prior || current.trials.length !== prior.trials.length ||
      [...current.trials, ...prior.trials].some(trial => ['run-error','not-run'].includes(trial.outcome))) continue;
    const checks = (batch: TrialBatch) => batch.trials.flatMap(trial => trial.checks.filter(check => check.coverageId === id && check.required));
    const now = behaviorPassRate(checks(current));
    const before = behaviorPassRate(checks(prior));
    if (now !== null && before !== null) deltas.push(now - before);
  }
  if (!deltas.length) return null;
  if (deltas.some(delta => delta > 0) && deltas.some(delta => delta < 0)) return 'Mixed';
  return deltas.reduce((sum, value) => sum + value, 0) / deltas.length;
}

function showEvidence(opener: HTMLElement, title: string, context: string) {
  evidenceOpener = opener;
  byId('trial-heading').textContent = title;
  byId('trial-context').textContent = context;
  trialDialog.showModal();
  byId('details').scrollTop = 0;
  byId('trial-heading').focus();
}

function openEvidence(opener: HTMLElement, report: DashboardReport, trials = report.trials) {
  renderDetails(report, trials, filesByPath);
  const caseId = trials[0]?.caseId;
  const title = caseId && trials.every(trial => trial.caseId === caseId) ? caseLabel(caseId) : 'Trial details';
  showEvidence(opener, title, '');
}

trialDialog.addEventListener('pointerdown', event => {
  pressedBackdrop = event.target === trialDialog;
});
trialDialog.addEventListener('click', event => {
  if (pressedBackdrop && event.target === trialDialog) trialDialog.close();
  pressedBackdrop = false;
});
trialDialog.addEventListener('close', () => {
  evidenceOpener?.focus({ preventScroll: true });
});

function areaOf(coverageId: string) {
  return coverageId.split('/')[0] ?? '';
}

function renderAreas(trials: DashboardTrial[]) {
  const root = byId('areas');
  const areas = new Map<string, { items: Set<string>; evidence: Set<string>; attention: Set<string> }>();
  for (const item of catalog) {
    const area = areaOf(item.id);
    const group = areas.get(area);
    if (group) group.items.add(item.id);
    else areas.set(area, { items: new Set([item.id]), evidence: new Set(), attention: new Set() });
  }
  for (const trial of trials) {
    for (const check of trial.checks) {
      if (!check.coverageId) continue;
      const area = areas.get(areaOf(check.coverageId));
      if (!area?.items.has(check.coverageId)) continue;
      area.evidence.add(check.coverageId);
      if (check.required && check.outcome !== 'pass') area.attention.add(check.coverageId);
    }
  }
  root.replaceChildren();
  byId('area-key').hidden = !areas.size;
  byId('area-hint').hidden = !areas.size;
  if (!areas.has(selectedArea)) selectedArea = '';
  if (!areas.size) {
    root.textContent = 'No coverage catalog.';
    return;
  }
  const ordered = [...areas].sort(([a, first], [b, second]) =>
    second.attention.size - first.attention.size || a.localeCompare(b));
  for (const [name, area] of ordered) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'area';
    button.setAttribute('aria-pressed', String(selectedArea === name));
    button.setAttribute('aria-controls', 'coverage-panel');
    const title = document.createElement('strong');
    title.className = 'area-title';
    title.textContent = name;
    const coverage = document.createElement('span');
    coverage.className = 'area-count';
    const covered = document.createElement('strong');
    covered.textContent = String(area.evidence.size);
    coverage.append(covered, '/' + area.items.size);
    const tiles = document.createElement('span');
    tiles.className = 'area-tiles';
    tiles.setAttribute('aria-hidden', 'true');
    for (const id of area.items) {
      const status = area.attention.has(id) ? 'attention' : area.evidence.has(id) ? 'evidence' : 'no-evidence';
      const tile = document.createElement('span');
      tile.className = 'area-tile ' + status;
      tile.textContent = {attention: '!', evidence: '✓', 'no-evidence': ''}[status];
      tile.title = id;
      tiles.append(tile);
    }
    button.setAttribute('aria-label', name + ', ' + area.evidence.size + ' of ' + area.items.size +
      ' items with evidence, ' + area.attention.size + ' need attention');
    button.append(title, coverage, tiles);
    button.addEventListener('click', () => {
      selectedArea = selectedArea === name ? '' : name;
      for (const peer of root.children) peer.setAttribute('aria-pressed', String(peer === button && Boolean(selectedArea)));
      renderCoverage();
    });
    root.append(button);
  }
}

const scenarioOutcomes = {
  'behavior-failure': ['Failed', 'fail'],
  'run-error': ['Run error', 'error'],
  'review-needed': ['Needs review', 'review'],
  pass: ['Passed', 'pass'],
  'not-run': ['Not run', 'muted'],
} as const;

function renderCases(series: TrialSeries[]) {
  const root = element('latest-cases', HTMLTableSectionElement);
  root.replaceChildren();
  const outcome = element('outcome', HTMLSelectElement).value;
  const matching = series.filter(({ current: { trials } }) =>
    !outcome || trials.some(trial => trial.outcome === outcome));
  if (!matching.length) {
    const cell = empty(root, 5, series.length ? 'No matching scenarios.' : 'No saved scenario results.');
    cell.parentElement?.setAttribute('role', 'row');
    cell.setAttribute('role', 'cell');
    return;
  }
  const priority = Object.keys(scenarioOutcomes);
  const rank = ({ current }: TrialSeries) => priority.findIndex(outcome => current.trials.some(trial => trial.outcome === outcome));
  matching.sort((a, b) => rank(a) - rank(b) || a.current.trials[0].caseId.localeCompare(b.current.trials[0].caseId));
  for (const { current: { report, trials } } of matching) {
    const { caseId, metadata = {} } = trials[0];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'run-link case-link';
    button.textContent = caseLabel(caseId);
    button.title = caseId;
    button.addEventListener('click', () => openEvidence(button, report, trials));
    const outcomes = document.createElement('span');
    outcomes.className = 'scenario-outcomes';
    const totals = new Map<DashboardTrial['outcome'], number>();
    for (const trial of trials) totals.set(trial.outcome, (totals.get(trial.outcome) ?? 0) + 1);
    for (const [result, total] of totals) {
      const [label, style] = scenarioOutcomes[result] ?? [statusName(result), 'muted'];
      const outcomeLabel = document.createElement('span');
      outcomeLabel.className = style;
      outcomeLabel.title = statusName(result);
      outcomeLabel.textContent = total > 1 ? total + ' ' + label.toLowerCase() : label;
      outcomes.append(outcomeLabel);
    }
    const batch = { trials };
    const config = batchConfiguration(report, metadata);
    const row = addRow(root, [config, outcomes, chartText(runMetric(batch, 'latency'), 'latency'), chartText(runMetric(batch, 'tokens'), 'tokens')]);
    const heading = document.createElement('th');
    row.setAttribute('role', 'row');
    heading.scope = 'row';
    heading.setAttribute('role', 'rowheader');
    heading.append(button);
    row.prepend(heading);
    ['Configuration', 'Run outcomes', 'Median latency', 'Median tokens'].forEach((label, index) => {
      const cell = row.cells[index + 1];
      if (cell) {
        cell.dataset.label = label;
        cell.setAttribute('role', 'cell');
      }
    });
  }
}

function renderCoverage() {
  const body = element('coverage', HTMLTableSectionElement);
  body.replaceChildren();
  byId('coverage-panel').hidden = !selectedArea;
  if (!selectedArea) return;

  const series = currentSeries(reports);
  const evidence = new Map<string, CoverageFinding[]>();
  for (const { current: { report, trials } } of series) {
    for (const trial of trials) {
      for (const check of trial.checks) {
        if (!check.coverageId) continue;
        const checkGroup = evidence.get(check.coverageId);
        const finding = { report, trial, check };
        if (checkGroup) checkGroup.push(finding);
        else evidence.set(check.coverageId, [finding]);
      }
    }
  }
  const items = catalog.filter(item => areaOf(item.id) === selectedArea);
  const measured = items.filter(item => item.status === 'measured').length;
  byId('coverage-heading').textContent = selectedArea.charAt(0).toUpperCase() + selectedArea.slice(1) + ' coverage';
  byId('coverage-count').textContent = measured + '/' + items.length + ' mapped';
  const needsAttention = (item: DashboardCoverage) => (evidence.get(item.id) ?? []).some(({ check }) => check.required && check.outcome !== 'pass');
  items.sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) ||
    Number(evidence.has(b.id)) - Number(evidence.has(a.id)));
  for (const kind of ['router', 'reference', 'resource']) {
    appendCoverageRows(body, items.filter(item => item.kind === kind), series, evidence);
  }
}
function appendCoverageRows(body: HTMLTableSectionElement, items: DashboardCoverage[], series: TrialSeries[], evidence: Map<string, CoverageFinding[]>) {
  const entries = items.map(item => appendCoverageRow(body, item, series, evidence.get(item.id) ?? []));
  if (coverageSort) {
    const { column, direction } = coverageSort;
    entries.sort((a, b) => {
      if (column === 0) return direction * a.values[0].localeCompare(b.values[0]);
      const left = a.values[column], right = b.values[column];
      if (left === null || right === null) return Number(left === null) - Number(right === null);
      return direction * (left - right);
    });
    for (const { row } of entries) body.append(row);
  }
}

function appendCoverageRow(body: HTMLTableSectionElement, item: DashboardCoverage, series: TrialSeries[], candidates: CoverageFinding[]): { row: HTMLTableRowElement; values: CoverageValues } {
  const relevant = candidates.map(({ check }) => check);
  const selection = relevant.filter(check => check.category === 'selection');
  const behavior = relevant.filter(check => check.category !== 'selection');
  const passed = (checks: DashboardCheck[]) => checks.filter(check => check.outcome === 'pass').length;
  const counts = (checks: DashboardCheck[]) => checks.length ? passed(checks) + '/' + checks.length : '—';
  const rate = (checks: DashboardCheck[]) => checks.length ? passed(checks) / checks.length : null;
  const failure = relevant.find(check => check.required && check.outcome === 'fail');
  const unknown = relevant.find(check => check.required && check.outcome !== 'pass');
  const status = failure ? 'Failed · ' + failure.id.replaceAll('-', ' ') :
    unknown ? 'Unknown · ' + unknown.id.replaceAll('-', ' ') :
    relevant.length ? 'Checks passing' : 'Unmeasured';
  const comparison = compareCoverage(item.id, series);
  let delta = comparison ?? '—';
  if (typeof comparison === 'number') {
    delta = comparison ? (comparison > 0 ? '+' : '') + number.format(comparison * 100) + ' pp' : 'Unchanged';
  }
  const link = document.createElement('button');
  link.type = 'button';
  link.className = 'coverage-link';
  link.textContent = item.id.slice(selectedArea.length + 1);
  link.setAttribute('aria-haspopup', 'dialog');
  link.addEventListener('click', () => {
    const counts = new Map<string, number>();
    for (const { check } of candidates) counts.set(check.id, (counts.get(check.id) ?? 0) + 1);
    const entries = candidates.map(({ report, trial, check }, index) => ({
      report, trial, check, name: check.id.replaceAll('-', ' '),
      group: (counts.get(check.id) ?? 0) > 1 ? caseLabel(trial.caseId) + ' · Result ' + (index + 1) : '',
    }));
    const preferred = failure ?? unknown ?? relevant.find(check => check.required);
    const support = item.hostSupport?.codex;
    renderEvidence(entries, filesByPath, item.hostLimitations, support ? { codex: support } : undefined, preferred);
    const missingEvidence = item.status === 'measured' ? status : item.reason ?? status;
    showEvidence(link, item.id, entries.length ? '' : missingEvidence);
  });
  const row = addRow(body, [link, counts(selection), counts(behavior), delta, status]);
  row.className = 'coverage-row';
  row.addEventListener('click', event => {
    if (event.target !== link && !window.getSelection()?.toString()) link.click();
  });
  const label = document.createElement('span');
  label.className = 'coverage-kind';
  label.textContent = item.kind;
  row.cells[0]?.prepend(label);
  const statusCell = row.cells[4];
  if (statusCell) statusCell.className = failure ? 'fail' : unknown ? 'review' : relevant.length ? 'pass' : '';
  const priority = failure ? 0 : unknown ? 1 : relevant.length ? 2 : item.status === 'unmeasured' ? 4 : 3;
  return { row, values: [item.id, rate(selection), rate(behavior), typeof comparison === 'number' ? comparison : null, priority] };
}

function renderTrend(reports: DashboardReport[]) {
  const root = byId('trend');
  const selected = element('chart-metric', HTMLSelectElement).value;
  const metric = selected === 'latency' || selected === 'tokens' ? selected : 'pass';
  root.replaceChildren();
  if (!reports.length) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = 'No reports loaded.';
    root.append(empty);
    return;
  }
  const values = reports.slice(0, 8).map((report) => ({ report, value: runMetric(report, metric) }));
  const max = metric === 'pass' ? 100 : Math.max(1, ...values.map(({value}) => value ?? 0));
  const list = document.createElement('div');
  list.className = 'trend';
  for (const {report, value} of values) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'trend-item';
    button.title = report.label;
    const name = document.createElement('span');
    name.className = 'run-stamp';
    name.textContent = runTime.format(report.date);
    const track = document.createElement('span');
    track.className = 'track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'fill';
    fill.style.width = 100 * (value ?? 0) / max + '%';
    track.append(fill);
    const figure = document.createElement('span');
    figure.className = 'trend-value';
    figure.textContent = chartText(value, metric);
    button.append(name, track, figure);
    button.addEventListener('click', () => openEvidence(button, report));
    list.append(button);
  }
  root.append(list);
}

function renderDistribution(root: HTMLElement, trials: DashboardTrial[]) {
  root.replaceChildren();
  const series = [
    ['pass', 'Passed', 'pass'], ['fail', 'Behavior failure', 'behavior-failure'],
    ['review', 'Review needed', 'review-needed'], ['error', 'Run error', 'run-error'], ['skip', 'Not run', 'not-run'],
  ] as const;
  const bar = document.createElement('div');
  bar.className = 'distribution';
  bar.setAttribute('aria-hidden', 'true');
  const legend = document.createElement('div');
  legend.className = 'legend';
  for (const [style, label, outcome] of series) {
    const total = trials.filter((trial) => trial.outcome === outcome).length;
    if (total) {
      const segment = document.createElement('span');
      segment.className = style;
      segment.style.width = 100 * total / trials.length + '%';
      bar.append(segment);
    }
    const row = document.createElement('div');
    row.className = 'legend-row';
    const name = document.createElement('span');
    name.className = 'legend-name';
    const dot = document.createElement('span');
    dot.className = 'legend-dot ' + (style === 'skip' ? 'muted' : style);
    name.append(dot, document.createTextNode(label));
    const value = document.createElement('strong');
    value.textContent = trials.length ? number.format(total) : '—';
    row.append(name, value);
    legend.append(row);
  }
  root.append(bar, legend);
}

function renderHistory(reports: DashboardReport[]) {
  const history = element('history', HTMLTableSectionElement);
  history.replaceChildren();
  if (!reports.length) {
    empty(history, 5, 'No reports loaded.');
    return;
  }
  for (const report of reports) {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'run-link';
    open.textContent = report.label;
    open.addEventListener('click', () => openEvidence(open, report));
    const totals = summarize(report.trials);
    const outcomes = document.createElement('div');
    outcomes.className = 'outcomes';
    const skipped = report.trials.filter(trial => trial.outcome === 'not-run').length;
    for (const [style, label, amount] of [
      ['pass', 'pass', totals.pass], ['fail', 'fail', totals.fail], ['error', 'error', totals.error],
      ['review', 'review', totals.review - skipped], ['muted', 'not run', skipped],
    ] as const) {
      if (!amount) continue;
      const item = document.createElement('span');
      item.className = style;
      item.textContent = count(amount) + ' ' + label;
      outcomes.append(item);
    }
    addRow(history, [open, report.revision, report.model + ' / ' + report.effort,
      outcomes, report.legacy ? 'Legacy smoke' : report.trials.length + ' trials']);
  }
}

function render() {
  const series = currentSeries(reports);
  const trials = series.flatMap(({ current }) => current.trials);
  const totals = summarize(trials);
  const latest = series.reduce<DashboardReport | null>((newest, { current: { report } }) =>
    !newest || report.date > newest.date ? report : newest, null);
  byId('measurement').textContent = latest
    ? 'Measured · ' + measurementTime.format(latest.date) + ' · ' + latest.revision
    : 'No current measurements';
  byId('rate').textContent = totals.rate;
  byId('graded-count').textContent = trials.length ? totals.pass + ' of ' + (totals.pass + totals.fail) + ' graded' : '';
  byId('latest-count').textContent = count(trials.length);
  byId('tokens').textContent = chartText(runMetric({ trials }, 'tokens'), 'tokens');
  renderDistribution(byId('latest-outcomes'), trials);
  renderAreas(trials);
  renderCases(series);
  renderHistory(reports);
  renderCoverage();
  renderTrend(reports);
  const historicalTrials = reports.flatMap(report => report.trials);
  byId('trial-count').textContent = count(historicalTrials.length) + ' trials';
  renderDistribution(byId('distribution'), historicalTrials);
}

byId('outcome').addEventListener('change', () => renderCases(currentSeries(reports)));
for (const button of byId('coverage-sort').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    const column = Number(button.dataset.column);
    if (column !== 0 && column !== 1 && column !== 2 && column !== 3 && column !== 4) return;
    const direction = coverageSort?.column === column ? -coverageSort.direction : 1;
    coverageSort = { column, direction };
    byId('coverage-sort').querySelector('[aria-sort]')?.removeAttribute('aria-sort');
    button.parentElement?.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending');
    renderCoverage();
  });
}
byId('chart-metric').addEventListener('change',()=>renderTrend(reports));
let unreadable = 0;
try {
  const result = loadReports(decodeEmbeddedReports(JSON.parse(byId('board-data').textContent ?? '[]')));
  reports = result.reports;
  filesByPath = result.files;
  unreadable = result.unreadable;
  catalog = reports.find(report => report.coverage)?.coverage?.filter(item =>
    ['router', 'reference', 'resource'].includes(item.kind)) ?? [];
} catch {
  unreadable = 1;
}
const warning = byId('report-warning');
warning.hidden = !unreadable;
warning.textContent = unreadable ? unreadable + (unreadable === 1 ? ' unreadable report' : ' unreadable reports') : '';
render();

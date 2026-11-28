/// <reference lib="dom" />

import type { DashboardReport, DashboardTrial } from './dashboard-reports.mts';

export type Metric = 'latency' | 'tokens' | 'pass';
export type TrialMetric = Exclude<Metric, 'pass'>;
export const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const labels: Record<string, string> = {
  new: 'New feature', resume: 'Resume design', approved: 'Approved work', 'handoff-approved': 'Approved handoff',
  quick: 'Quick edit', 'explicit-feature-work': 'Explicit feature-work', 'adjacent-brainstorming': 'Adjacent brainstorming',
};
export const count = (value: number | undefined) => value === undefined ? '—' : number.format(value);

export function caseLabel(caseId: string): string {
  return Object.hasOwn(labels, caseId) ? labels[caseId] ?? caseId : caseId;
}

export function byId(id: string): HTMLElement {
  const value = document.getElementById(id);
  if (!value) throw new Error('Dashboard template missing #' + id);
  return value;
}

export function element<T extends HTMLElement>(id: string, kind: { prototype: T }): T {
  const value = byId(id);
  if (!kind.prototype.isPrototypeOf(value)) throw new Error('Dashboard template has incorrect element #' + id);
  return value as T;
}

export function batchConfiguration(report: DashboardReport, metadata: DashboardTrial['metadata'] = {}) {
  return [metadata.host, metadata.model ?? report.model, metadata.reasoning ?? report.effort].filter(Boolean).join(' · ');
}

export function statusName(outcome: string): string {
  const names: Record<string, string> = {
    pass: 'PASS', fail: 'FAIL', inconclusive: 'REVIEW', 'behavior-failure': 'FAIL',
    'review-needed': 'REVIEW', 'run-error': 'RUN ERROR', 'not-run': 'NOT RUN',
  };
  return names[outcome] ?? outcome.toUpperCase();
}

export function summarize(trials: DashboardTrial[]) {
  const totals = { pass: 0, fail: 0, error: 0, review: 0 };
  for (const { outcome } of trials) {
    if (outcome === 'pass') totals.pass++;
    else if (outcome === 'run-error') totals.error++;
    else if (outcome === 'review-needed' || outcome === 'not-run') totals.review++;
    else totals.fail++;
  }
  const graded = totals.pass + totals.fail;
  return { ...totals, rate: graded ? number.format(100 * totals.pass / graded) + '%' : '—' };
}

function median(values: (number | undefined)[]) {
  const sorted = values.filter((value): value is number => value !== undefined && Number.isFinite(value))
    .sort((a, b) => a - b);
  const lower = sorted[Math.floor((sorted.length - 1) / 2)];
  const upper = sorted[Math.floor(sorted.length / 2)];
  return lower === undefined || upper === undefined ? undefined : (lower + upper) / 2;
}

export function empty(body: HTMLTableSectionElement, width: number, message: string) {
  const cell = body.insertRow().insertCell();
  cell.colSpan = width;
  cell.className = 'empty';
  cell.textContent = message;
  return cell;
}

export function addRow(body: HTMLTableSectionElement, values: (Node | string | number)[]) {
  const row = body.insertRow();
  for (const value of values) {
    const cell = row.insertCell();
    if (value instanceof Node) cell.append(value);
    else cell.textContent = String(value);
  }
  return row;
}

export function trialMetric(trial: DashboardTrial, metric: TrialMetric) {
  return metric === 'latency'
    ? trial.metadata?.latencyMs ?? trial.latencyMs
    : trial.metadata?.totalTokens ?? trial.totalTokens;
}

export function runMetric(report: Pick<DashboardReport, "trials">, metric: Metric) {
  const trials = report.trials.filter((trial) => !['run-error', 'not-run'].includes(trial.outcome));
  if (metric !== 'pass') return median(trials.map((trial) => trialMetric(trial, metric)));
  const graded = trials.filter((trial) => ['pass', 'behavior-failure'].includes(trial.outcome));
  return graded.length ? 100 * graded.filter((trial) => trial.outcome === 'pass').length / graded.length : undefined;
}

export function chartText(value: number | undefined, metric: Metric) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (metric === 'latency') return number.format(value / 1000) + ' s';
  if (metric === 'tokens' && value >= 1000) return number.format(value / 1000) + 'k';
  return number.format(value) + (metric === 'pass' ? '%' : '');
}

import { objectRecord, type CoverageRow, type TrialError } from './contracts.mts';
import type { CheckOutcome, TrialOutcome, normalizeTrial } from './results.mts';

export interface EmbeddedReport {
  path: string;
  modified: number;
  content: string;
}

export type DashboardCheck = ReturnType<typeof normalizeTrial>['checks'][number];
type DashboardMetadata = {
  host?: string;
  variant?: string;
  pairId?: string;
  model?: string;
  reasoning?: string;
  suiteFingerprint?: string;
  latencyMs?: number;
  totalTokens?: number;
};
export interface DashboardTrial {
  caseId: string;
  outcome: TrialOutcome;
  error: TrialError | null;
  checks: DashboardCheck[];
  metadata?: DashboardMetadata;
  output?: string;
  reason?: string;
  latencyMs?: number;
  totalTokens?: number;
}
export type DashboardCoverage = CoverageRow & { hostLimitations?: Record<string, string> };
export interface DashboardReport {
  base: string;
  coverage?: DashboardCoverage[];
  date: number;
  label: string;
  legacy: boolean;
  model: string;
  effort: string;
  revision: string;
  trials: DashboardTrial[];
}

type RecordValue = Record<string, unknown>;

function parse(content: string): unknown {
  return JSON.parse(content);
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function metric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function safePath(path: string): boolean {
  return !path.includes('\\') && !path.includes(':') && path.split('/').every(part => part && part !== '..' && part !== '.');
}

export function decodeEmbeddedReports(value: unknown): EmbeddedReport[] {
  if (!Array.isArray(value)) throw new Error('Embedded reports must be an array');
  return value.map((item: unknown) => {
    const record = objectRecord(item);
    const path = string(record?.path);
    const content = string(record?.content);
    const modified = metric(record?.modified);
    if (!path || !safePath(path) || content === undefined || modified === undefined) {
      throw new Error('Invalid embedded report file');
    }
    return { path, modified, content };
  });
}

function trialOutcome(value: unknown): TrialOutcome {
  switch (value) {
    case 'pass':
    case 'behavior-failure':
    case 'review-needed':
    case 'run-error':
    case 'not-run':
      return value;
    default:
      throw new Error('Invalid trial outcome');
  }
}

function checkOutcome(value: unknown): CheckOutcome {
  switch (value) {
    case 'pass':
    case 'fail':
    case 'inconclusive':
      return value;
    default:
      throw new Error('Invalid check outcome');
  }
}

function dashboardCheck(value: unknown): DashboardCheck {
  const check = objectRecord(value);
  const id = string(check?.id);
  if (!check || !id || !Array.isArray(check.evidence) || typeof check.required !== 'boolean') {
    throw new Error('Invalid trial check');
  }
  return {
    id,
    category: string(check.category) ?? 'behavior',
    coverageId: string(check.coverageId),
    required: check.required,
    outcome: checkOutcome(check.outcome),
    expected: string(check.expected) ?? '',
    observed: string(check.observed) ?? '',
    evidence: check.evidence.map((value: unknown) => {
      const path = string(value);
      if (!path || !safePath(path)) throw new Error('Invalid saved evidence path');
      return path;
    }),
  };
}

function dashboardTrial(trial: RecordValue): DashboardTrial {
  const caseId = string(trial.caseId);
  const error = objectRecord(trial.error);
  const source = objectRecord(trial.metadata);
  if (!caseId || !Array.isArray(trial.checks)) throw new Error('Invalid normalized trial');
  return {
    caseId,
    outcome: trialOutcome(trial.outcome),
    error: error ? { cause: string(error.cause) ?? 'Unknown', message: string(error.message) } : null,
    checks: trial.checks.map(dashboardCheck),
    metadata: {
      host: string(source?.host),
      variant: string(source?.variant),
      pairId: string(source?.pairId),
      model: string(source?.model),
      reasoning: string(source?.reasoning),
      suiteFingerprint: string(source?.suiteFingerprint),
      latencyMs: metric(source?.latencyMs),
      totalTokens: metric(source?.totalTokens),
    },
    latencyMs: metric(trial.latencyMs),
    totalTokens: metric(trial.totalTokens),
  };
}

function legacyTrial(value: unknown): DashboardTrial {
  const row = objectRecord(value);
  if (!row || typeof row.success !== 'boolean') throw new Error('Invalid legacy trial');
  const response = objectRecord(row.response);
  const responseError = string(response?.error);
  const grade = objectRecord(row.gradingResult);
  const label = string(objectRecord(row.testCase)?.description) ?? 'unknown';
  return {
    caseId: label.replace(/-\d+$/, ''),
    outcome: row.success ? 'pass' : responseError || (row.error && !grade) ? 'run-error' : 'behavior-failure',
    checks: [],
    error: responseError ? { cause: 'provider', message: responseError } : null,
    output: string(response?.output) ?? '',
    reason: String(row.error || grade?.reason || 'No reason recorded'),
    latencyMs: metric(row.latencyMs),
    totalTokens: metric(objectRecord(response?.tokenUsage)?.total),
  };
}

function coverageRows(content: string | undefined): DashboardCoverage[] | undefined {
  if (content === undefined) return undefined;
  const coverage = objectRecord(parse(content))?.coverage;
  if (!Array.isArray(coverage)) return undefined;
  return coverage.flatMap((value: unknown) => {
    const item = objectRecord(value);
    if (!item || typeof item.id !== 'string' || !item.id ||
        typeof item.status !== 'string' || typeof item.kind !== 'string') return [];
    const codexSupport = string(objectRecord(item.hostSupport)?.codex);
    const codexLimitation = string(objectRecord(item.hostLimitations)?.codex);
    return [{
      id: item.id, kind: item.kind, status: item.status, reason: string(item.reason),
      hostSupport: codexSupport ? { codex: codexSupport } : undefined,
      hostLimitations: codexLimitation ? { codex: codexLimitation } : undefined,
    }];
  });
}

function reportMetadata(content: string | undefined): RecordValue | undefined {
  try {
    return content === undefined ? undefined : objectRecord(parse(content));
  } catch {
    return undefined;
  }
}

function readReport(file: EmbeddedReport, files: ReadonlyMap<string, EmbeddedReport>): DashboardReport | undefined {
  const result = objectRecord(parse(file.content));
  if (!result) throw new Error('Unsupported report');
  const base = file.path.slice(0, -'results.json'.length);
  const meta = reportMetadata(files.get(base + 'run.json')?.content);
  const metadata = objectRecord(result.metadata);
  let trials: DashboardTrial[];
  let legacy = false;
  if (result.schemaVersion === 1 && Array.isArray(result.trials)) {
    trials = [];
    for (const value of result.trials as unknown[]) {
      const row = objectRecord(value);
      if (!row) throw new Error('Invalid report trial');
      const host = string(objectRecord(row.metadata)?.host);
      if (!host || host === 'codex') trials.push(dashboardTrial(row));
    }
    if (!trials.length && result.trials.length) return undefined;
  } else if (Array.isArray(result.results)) {
    trials = result.results.map(legacyTrial);
    legacy = true;
  } else {
    throw new Error('Unsupported report');
  }
  const recorded = Date.parse(string(result.createdAt ?? result.timestamp) ?? '');
  const date = Number.isFinite(recorded) ? recorded : file.modified;
  if (!Number.isFinite(new Date(date).valueOf())) throw new Error('Invalid report date');
  return {
    base, date, trials, legacy,
    coverage: coverageRows(files.get(base + 'catalog.json')?.content),
    label: new Date(date).toLocaleString() + (metadata?.replayedFrom ? ' · Regraded' : ''),
    model: string(meta?.model) ?? string(metadata?.model) ?? 'Unknown',
    effort: string(meta?.reasoning) ?? string(metadata?.reasoning) ?? 'Unknown',
    revision: (string(meta?.revision) ?? string(metadata?.revision) ?? '—').slice(0, 8),
  };
}

export function loadReports(embedded: EmbeddedReport[]) {
  const files = new Map(embedded.map(file => [file.path, file]));
  const reports: DashboardReport[] = [];
  let unreadable = 0;
  for (const [path, file] of files) {
    if (path !== 'results.json' && !path.endsWith('/results.json')) continue;
    try {
      const report = readReport(file, files);
      if (report) reports.push(report);
    } catch {
      unreadable++;
    }
  }
  reports.sort((a, b) => b.date - a.date);
  return { reports, unreadable, files };
}

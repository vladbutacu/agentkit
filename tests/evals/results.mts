import { objectRecord, type CheckInput, type TrialError, type TrialMetadata } from './contracts.mts';

const checkOutcomes = ['pass', 'fail', 'inconclusive'] as const;
const trialOutcomes = ['pass', 'behavior-failure', 'review-needed', 'run-error', 'not-run'] as const;
export type CheckOutcome = typeof checkOutcomes[number];
export type TrialOutcome = typeof trialOutcomes[number];

interface TrialInput {
  trialId?: string;
  caseId?: string;
  error?: TrialError | null;
  checks?: CheckInput[];
  evidence?: string[];
  metadata?: TrialMetadata;
}

interface NormalizedCheck {
  id: string;
  category: string;
  coverageId?: string;
  direction?: CheckInput['direction'];
  required: boolean;
  outcome: CheckOutcome;
  expected: string;
  observed: string;
  evidence: string[];
}

export function normalizeTrial(input: TrialInput) {
  const checks = (input.checks ?? []).map((check): NormalizedCheck => ({
    id: check.id,
    category: check.category ?? 'behavior',
    ...(check.coverageId ? { coverageId: check.coverageId } : {}),
    ...(check.direction ? { direction: check.direction } : {}),
    required: check.required !== false,
    outcome: check.pass === null || check.pass === undefined ? 'inconclusive' : check.pass ? 'pass' : 'fail',
    expected: String(check.expected ?? ''),
    observed: String(check.observed ?? ''),
    evidence: Array.isArray(check.evidence) ? check.evidence : [],
  }));
  const required = checks.filter((check) => check.required);
  const outcome: TrialOutcome = input.error ? 'run-error' : required.some((check) => check.outcome === 'fail') ? 'behavior-failure'
    : !checks.length || required.some((check) => check.outcome === 'inconclusive') ? 'review-needed' : 'pass';
  return {
    schemaVersion: 1,
    trialId: input.trialId ?? 'unassigned',
    caseId: input.caseId ?? 'unknown',
    outcome,
    error: input.error ?? null,
    checks,
    evidence: input.evidence ?? [],
    metadata: input.metadata ?? {},
  };
}

export function validateTrial(value: unknown) {
  const trial = objectRecord(value);
  const errors = [];
  if (trial?.schemaVersion !== 1) errors.push('Unsupported trial schema');
  if (!trial?.trialId || !trial?.caseId) errors.push('Trial and case IDs are required');
  if (!trialOutcomes.some((outcome) => outcome === trial?.outcome)) errors.push('Invalid trial outcome');
  const checks: unknown[] = Array.isArray(trial?.checks) ? trial.checks : [];
  if (!Array.isArray(trial?.checks)) errors.push('Checks must be an array');
  for (const value of checks) {
    const check = objectRecord(value);
    const id = String(check?.id ?? '');
    if (!id) errors.push('Check ID is required');
    if (!checkOutcomes.some((outcome) => outcome === check?.outcome)) errors.push(`Invalid outcome for ${id}`);
    const evidence: unknown[] = Array.isArray(check?.evidence) ? check.evidence : [];
    if (!evidence.length) errors.push(`Check evidence is required: ${id}`);
    for (const pointer of evidence) {
      if (typeof pointer !== 'string' || pointer.startsWith('/') || pointer.split('/').includes('..')) errors.push(`Evidence must use a safe relative pointer: ${id}`);
    }
  }
  return errors;
}

// These are visible tool events only. A partial read or a truncated output cannot prove full context use.
export function traceEffort(items: import('./contracts.mts').TraceItem[] | undefined) {
  const tools = items?.filter(item => ['command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'collabAgentToolCall'].includes(item.type));
  const commands = tools?.filter(item => item.type === 'command_execution') ?? [];
  const outputs = commands.flatMap(item => item.aggregated_output ? [item.aggregated_output] : []);
  const reads = commands.filter(item => item.exit_code === 0 && item.aggregated_output && /\b(?:cat|head|tail|sed|nl)\s/.test(item.command ?? ''));
  const unique = new Set(reads.map(item => JSON.stringify([item.command, item.aggregated_output])));
  const tests = commands.filter(item => /^(?:make test(?:-[\w-]+)?|npm test|node --test)(?:\s|$)/.test(item.command ?? ''));
  const durations = tests.map(item => Number(item.completedAtMs) - Number(item.startedAtMs));
  return {
    toolCalls: tools?.length ?? null,
    delegations: tools?.filter(item => item.tool === 'spawnAgent').length ?? null,
    commandOutputWords: outputs.length ? outputs.reduce((n, output) => n + (output.match(/\S+/gu)?.length ?? 0), 0) : null,
    repeatLoads: reads.length ? reads.length - unique.size : null,
    testDurationMs: durations.length && durations.every(ms => Number.isFinite(ms) && ms >= 0)
      ? durations.reduce((sum, ms) => sum + ms, 0) : null,
  };
}

import type { TrialError, TrialMetadata } from './contracts.mts';
import type { CheckOutcome, TrialOutcome } from './results.mts';

export interface ComparableTrial {
  caseId: string;
  trialId?: string;
  repeat?: number;
  metadata?: TrialMetadata;
  error?: TrialError | null;
  outcome: TrialOutcome;
  checks?: { category?: string; required?: boolean; outcome: CheckOutcome }[];
}

function effort(metadata: TrialMetadata = {}) {
  const metric = (key: string) => {
    const value = metadata[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  };
  return {
    startMode: metadata.startMode === 'cold' || metadata.startMode === 'warm' ? metadata.startMode : null,
    contextWords: metric('contextWords'), totalTokens: metric('totalTokens'),
    commandOutputWords: metric('commandOutputWords'), repeatLoads: metric('repeatLoads'),
    firstUsefulActionMs: metric('firstUsefulActionMs'), latencyMs: metric('latencyMs'),
    userInterruptions: metric('userInterruptions'), toolCalls: metric('toolCalls'),
    testDurationMs: metric('testDurationMs'), delegations: metric('delegations'),
  };
}

function passValue(trial: ComparableTrial) {
  if (trial.error) return null;
  const checks = trial.checks?.filter((check) => check.required !== false && check.category !== 'selection') ?? [];
  if (checks.length) {
    if (checks.some((check) => check.outcome === 'fail')) return 0;
    if (checks.some((check) => check.outcome === 'inconclusive')) return null;
    return 1;
  }
  return trial.outcome === 'pass' ? 1 : trial.outcome === 'behavior-failure' ? 0 : null;
}
const matchedFields = ['host', 'repeat', 'caseHash', 'fixtureHash', 'graderHash', 'instructionHash', 'adapterHash', 'model', 'reasoning', 'hostVersion', 'siblingHash', 'startMode'];

export function comparisonPlan(cases: string[] | undefined, hosts: string[] | undefined, repeats: number, variants = ['installed', 'absent']) {
  if (!Array.isArray(cases) || !Array.isArray(hosts) || !Array.isArray(variants) || variants.length !== 2 ||
      !Number.isInteger(repeats) || repeats < 1 || new Set(variants).size !== 2) {
    throw new Error('Comparison requires cases, hosts, two distinct variants, and a positive repeat count');
  }
  return cases.flatMap((caseId) => hosts.flatMap((host) => Array.from({ length: repeats }, (_, index) => {
    const repeat = index + 1;
    const pairId = `${caseId}/${host}/${repeat}`;
    const order = repeat % 2 ? variants : [...variants].reverse();
    return order.map((variant, orderIndex) => ({ pairId, caseId, host, repeat, variant, order: orderIndex + 1 }));
  }).flat()));
}

function identity(trial: ComparableTrial) {
  const metadata = trial.metadata ?? {};
  const suffix = new RegExp(`(?:^|-)${trial.caseId}-(\\d+)$`).exec(trial.trialId ?? '');
  const host = metadata.host ?? 'unknown';
  const repeat = trial.repeat ?? metadata.repeatIndex ?? (suffix ? Number(suffix[1]) : metadata.repeat);
  return { host, repeat, pairId: metadata.pairId ?? `${trial.caseId}/${host}/${repeat ?? 'unknown'}` };
}

export function compareTrials(trials: ComparableTrial[], variants = ['installed', 'absent']) {
  if (!Array.isArray(trials) || !Array.isArray(variants) || variants.length !== 2 || variants[0] === variants[1]) {
    throw new Error('Comparison needs trials and two distinct variants');
  }
  const groups = new Map<string, ReturnType<typeof identity> & { caseId: string; variants: Map<string, ComparableTrial[]> }>();
  for (const trial of trials) {
    const { host, repeat, pairId } = identity(trial);
    const key = `${trial.caseId}/${pairId}`;
    const group = groups.get(key) ?? { pairId, caseId: trial.caseId, host, repeat, variants: new Map<string, ComparableTrial[]>() };
    const variant = trial.metadata?.variant;
    if (variant !== undefined && variants.includes(variant)) {
      const entries = group.variants.get(variant) ?? [];
      entries.push(trial);
      group.variants.set(variant, entries);
    }
    groups.set(key, group);
  }

  const pairs = [];
  const incomplete = [];
  for (const group of groups.values()) {
    const side = (variant: string) => group.variants.get(variant) ?? [];
    const duplicate = variants.find(variant => side(variant).length > 1);
    const missing = variants.find(variant => !side(variant).length);
    const nonScorable = variants.find((variant) => side(variant).length === 1 && passValue(side(variant)[0]!) === null);
    const mismatch = !duplicate && !missing && !nonScorable ? matchedFields.filter((field) => {
      const [left, right] = variants.map((variant) => {
        const trial = side(variant)[0]!;
        return field === 'host' ? identity(trial).host : field === 'repeat' ? identity(trial).repeat : trial.metadata?.[field];
      });
      if (field === 'siblingHash' && left === undefined && right === undefined) {
        return variants.includes('baseline') && variants.includes('candidate');
      }
      if (field === 'startMode') {
        if (left === undefined && right === undefined) return false;
        return left !== right || (left !== 'cold' && left !== 'warm');
      }
      const invalidIdentity = field === 'host' && [left, right].includes('unknown') ||
        field === 'repeat' && [left, right].some((value) => typeof value !== 'number' || !Number.isInteger(value) || value < 1);
      return invalidIdentity || left !== right || (field !== 'repeat' &&
        (typeof left !== 'string' || !left.trim() || ['unknown', 'unavailable'].includes(left)));
    }) : [];
    if (duplicate || missing || nonScorable || mismatch.length) {
      const issueVariant = missing ?? nonScorable;
      const issueTrial = issueVariant ? side(issueVariant)[0] : null;
      incomplete.push({
        pairId: group.pairId, caseId: group.caseId, host: group.host, repeat: group.repeat,
        missingVariant: missing ?? null,
        ...(duplicate ? { duplicateVariant: duplicate } : {}),
        ...(mismatch.length ? { mismatchedFields: mismatch } : {}),
        cause: duplicate ? 'duplicate-variant' : mismatch.length ? 'unmatched-inputs' : missing
          ? variants.flatMap((variant) => side(variant)).find(({ error }) => error)?.error?.cause ?? 'not-run'
          : issueTrial?.error?.cause ?? issueTrial?.outcome ?? 'unmatched-inputs',
      });
      continue;
    }
    const [left, right] = variants.map((variant) => side(variant)[0]!);
    pairs.push({
      pairId: group.pairId, caseId: group.caseId, host: group.host, repeat: group.repeat,
      status: 'complete', variants: Object.fromEntries(variants.map((variant) => [variant, side(variant)[0]!.outcome])),
      behavior: Object.fromEntries(variants.map((variant) => [variant, passValue(side(variant)[0]!) ? 'pass' : 'fail'])),
      delta: passValue(left!)! - passValue(right!)!,
      effort: Object.fromEntries(variants.map(variant => [variant, effort(side(variant)[0]!.metadata)])),
      routing: Object.fromEntries(variants.map((variant) => [variant,
        side(variant)[0]!.metadata?.selectionEvidence?.router ?? 'unknown'])),
    });
  }
  return { schemaVersion: 1, variants, pairs, incomplete,
    estimates: { commandOutputWords: 'Visible command output only', repeatLoads: 'Repeated identical read commands and output' } };
}

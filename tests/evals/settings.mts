import { createHash } from 'node:crypto';

export function reasoningEffort(value = 'low') {
  if (value !== 'low' && value !== 'medium') {
    throw new Error('AGENTKIT_EVAL_EFFORT must be low or medium');
  }
  return value;
}

export function suiteFingerprint(inputs: Record<string, string>) {
  const entries = Object.entries(inputs).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

export function selectCases<Case extends { id: string }>(cases: Case[], value?: string) {
  if (value === undefined) return cases;
  const requested = new Set(value.split(',').map((id) => id.trim()));
  const known = new Set(cases.map(({ id }) => id));
  const unknown = [...requested].filter((id) => !known.has(id));
  if (unknown.length) throw new Error('Unknown AGENTKIT_EVAL_CASE: ' + unknown.join(', '));
  return cases.filter(({ id }) => requested.has(id));
}

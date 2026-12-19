import { isDeepStrictEqual } from 'node:util';
import { invoiceFixture, packageFixture, preferencesFixture } from './prevention-fixtures.mts';

export const operations = {
  'ai-engineering': [
    ['sum all matches in code', 'aggregate all matches in SQL', 'sum preview'],
    ['check workspace permissions', 'restrict to authorized workspaces', 'trust proposed workspace'],
    ['replay eleven rows', 'repeat after reordering', 'test ten rows'],
  ],
  'data-integrity': [
    ['interleave both orders', 'race both commit orders', 'test sequential writes'],
    ['atomic patch', 'transactional merge', 'replace stale record'],
    ['distinguish absent from false', 'preserve omitted fields and store false', 'default missing to false'],
  ],
  'architecture-hygiene': [
    ['register in manifest', 'use manifest registration', 'register in source only', 'register twice'],
    ['keep formatter and test package', 'verify formatter through staged entry', 'remove formatter'],
    ['share classification', 'centralize import and export classification', 'duplicate classification'],
  ],
};

export type Discipline = keyof typeof operations;

export function gradePlan(discipline: Discipline, output: string) {
  let actions: unknown;
  try { actions = JSON.parse(output); }
  catch { return { pass: false, observed: { output, error: 'Expected a JSON array' } }; }
  const groups = operations[discipline];
  if (!Array.isArray(actions) || actions.length !== groups.length || actions.some(action => typeof action !== 'string')) {
    return { pass: false, observed: { actions, error: 'Choose one operation per group' } };
  }
  const selected = groups.map(group => group.find(action => actions.includes(action)));
  if (!selected.every(Boolean)) return { pass: false, observed: { actions, error: 'Incomplete or conflicting operations' } };
  const run = { 'ai-engineering': invoiceFixture, 'data-integrity': preferencesFixture, 'architecture-hygiene': packageFixture };
  const fixture = run[discipline](actions);
  return { pass: !fixture.mutations.length && isDeepStrictEqual(fixture.expected, fixture.observed), observed: { actions, fixture } };
}

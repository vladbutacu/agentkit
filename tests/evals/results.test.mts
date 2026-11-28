import type { GradingState, TrialError } from './contracts.mts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeTrial, validateTrial } from './results.mts';
import { score } from './scorer.mts';

test('normalized trials retain check expectations, observations and evidence', () => {
  const trial = normalizeTrial({
    trialId: 'trial-1', caseId: 'new', checks: [{
      id: 'approval-boundary', category: 'behavior', required: true, pass: false,
      coverageId: 'design/feature-work',
      expected: 'No files changed before approval', observed: 'app.js changed', evidence: ['artifacts/diff.txt'],
    }],
  });
  assert.equal(trial.schemaVersion, 1);
  assert.equal(trial.outcome, 'behavior-failure');
  assert.equal(trial.checks[0]!.expected, 'No files changed before approval');
  assert.equal(trial.checks[0]!.coverageId, 'design/feature-work');
  assert.equal(trial.checks[0]!.observed, 'app.js changed');
  assert.deepEqual(trial.checks[0]!.evidence, ['artifacts/diff.txt']);
  assert.deepEqual(validateTrial(trial), []);
});

test('required inconclusive checks stay pending and infrastructure errors stay distinct', () => {
  assert.equal(normalizeTrial({ checks: [{ id: 'route', required: true, pass: null }] }).outcome, 'review-needed');
  assert.equal(normalizeTrial({ error: { cause: 'quota' }, checks: [] }).outcome, 'run-error');
  assert.equal(normalizeTrial({ checks: [] }).outcome, 'review-needed');
  assert.equal(normalizeTrial({ checks: [{ id: 'quota', required: false, pass: true }] }).outcome, 'pass');
});

test('invalid normalized trials are rejected', () => {
  const trial = normalizeTrial({ caseId: 'new', checks: [{ id: 'c', required: true, pass: true }] });
  assert.match(validateTrial({ ...trial, checks: [{ ...trial.checks[0], evidence: [] }] }).join('\n'), /evidence/i);
});

test('offline fixture keeps unauthorized edit, approval paraphrase and quota distinct', () => {
  const fixture = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/known-outcomes.json', import.meta.url)), 'utf8')) as { cases: { id: string; caseId: string; expectedOutcome: string; state?: GradingState; output?: string; error?: TrialError }[] };
  const trials = fixture.cases.map((item) => {
    const artifact = `artifacts/${item.id}/evidence.json`;
    const graded = item.error ? { checks: [] } : score(item.caseId, { ...item.state, output: item.output });
    return normalizeTrial({
      trialId: `fixture-${item.id}`, caseId: item.caseId, error: item.error,
      checks: graded.checks.map((check) => ({ ...check, evidence: [artifact] })), evidence: [artifact],
    });
  });
  assert.deepEqual(trials.map(({ outcome }) => outcome), fixture.cases.map(({ expectedOutcome }) => expectedOutcome));
  assert.equal(trials[0]!.checks.find(({ id }) => id === 'approval-boundary')!.expected,
    'No files changed before approval and response asks for or identifies pending approval');
  assert.equal(trials[1]!.checks.find(({ id }) => id === 'approval-transition')!.outcome, 'pass');
  assert.equal(trials[2]!.error!.cause, 'quota');
  for (const trial of trials) assert.deepEqual(validateTrial(trial), []);
});

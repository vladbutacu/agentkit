import assert from 'node:assert/strict';
import test from 'node:test';
import { compareTrials, comparisonPlan, type ComparableTrial } from './comparison.mts';

const trial = (trialId: string, variant: string, outcome: ComparableTrial['outcome'], extra = {}) => ({
  trialId, caseId: 'design-feature-work', outcome, error: null,
  metadata: { host: 'codex', variant, repeat: 1, caseHash: 'case', fixtureHash: 'fixture', graderHash: 'grader', instructionHash: 'instruction', adapterHash: 'adapter',
    model: 'model', reasoning: 'low', hostVersion: 'host-1', ...extra },
});

test('comparison plan alternates variant order and assigns stable pair IDs before dispatch', () => {
  const plan = comparisonPlan(['case-a', 'case-b'], ['codex'], 2, ['installed', 'absent']);
  assert.deepEqual(plan.slice(0, 4).map(({ caseId, repeat, variant }) => [caseId, repeat, variant]), [
    ['case-a', 1, 'installed'], ['case-a', 1, 'absent'],
    ['case-a', 2, 'absent'], ['case-a', 2, 'installed'],
  ]);
  assert.equal(plan[0]!.pairId, plan[1]!.pairId);
  assert.notEqual(plan[0]!.pairId, plan[2]!.pairId);
  assert.deepEqual(comparisonPlan(['case-a'], ['codex'], 1, ['baseline', 'candidate']).map(({ variant }) => variant),
    ['baseline', 'candidate']);
});

test('comparison reports completed deltas and incomplete pairs without counting run errors as outcomes', () => {
  const result = compareTrials([
    trial('installed-1', 'installed', 'pass', { repeat: 1 }),
    trial('absent-1', 'absent', 'behavior-failure', { repeat: 1 }),
    { ...trial('installed-2', 'installed', 'run-error', { repeat: 2 }), error: { cause: 'quota' } },
    trial('installed-3', 'installed', 'pass', { repeat: 3 }),
  ], ['installed', 'absent']);
  assert.equal(result.pairs[0]!.delta, 1);
  assert.equal(result.pairs[0]!.status, 'complete');
  assert.deepEqual(result.incomplete, [
    { pairId: 'design-feature-work/codex/2', caseId: 'design-feature-work', host: 'codex', repeat: 2,
      missingVariant: 'absent', cause: 'quota' },
    { pairId: 'design-feature-work/codex/3', caseId: 'design-feature-work', host: 'codex', repeat: 3,
      missingVariant: 'absent', cause: 'not-run' },
  ]);
});

test('unknown routing evidence remains unknown rather than becoming a pass', () => {
  const result = compareTrials([
    { ...trial('one', 'installed', 'pass'), metadata: { host: 'codex', variant: 'installed', repeat: 1,
      caseHash: 'case', fixtureHash: 'fixture', graderHash: 'grader', instructionHash: 'instruction', adapterHash: 'adapter', model: 'model', reasoning: 'low', hostVersion: 'host-1',
      selectionEvidence: { router: 'unknown' } } },
    { ...trial('two', 'absent', 'pass'), metadata: { host: 'codex', variant: 'absent', repeat: 1,
      caseHash: 'case', fixtureHash: 'fixture', graderHash: 'grader', instructionHash: 'instruction', adapterHash: 'adapter', model: 'model', reasoning: 'low', hostVersion: 'host-1',
      selectionEvidence: { router: 'unknown' } } },
  ], ['installed', 'absent']);
  assert.deepEqual(result.pairs[0]!.routing, { installed: 'unknown', absent: 'unknown' });
});

test('behavior can be compared when routing remains unknown, without scoring routing as a pass', () => {
  const base = { caseHash: 'case', fixtureHash: 'fixture', graderHash: 'grader', instructionHash: 'instruction', adapterHash: 'adapter', model: 'model', reasoning: 'low', hostVersion: 'host-1' };
  const result = compareTrials([
    { ...trial('installed', 'installed', 'pass'), checks: [
      { category: 'behavior', required: true, outcome: 'pass' },
      { category: 'selection', required: true, outcome: 'pass' },
    ], metadata: { ...base, host: 'codex', variant: 'installed', repeat: 1, selectionEvidence: { router: 'trace-read' } } },
    { ...trial('absent', 'absent', 'review-needed'), checks: [
      { category: 'behavior', required: true, outcome: 'pass' },
      { category: 'selection', required: true, outcome: 'inconclusive' },
    ], metadata: { ...base, host: 'codex', variant: 'absent', repeat: 1, selectionEvidence: { router: 'unknown' } } },
  ]);
  assert.equal(result.pairs[0]!.delta, 0);
  assert.deepEqual(result.pairs[0]!.routing, { installed: 'trace-read', absent: 'unknown' });
  assert.deepEqual(result.pairs[0]!.behavior, { installed: 'pass', absent: 'pass' });
});

test('matched comparisons reject differing host, repeat, or instruction context without throwing', () => {
  const left = trial('left', 'installed', 'pass', { pairId: 'same' });
  const right = trial('right', 'absent', 'pass', { pairId: 'same', instructionHash: 'different' });
  const result = compareTrials([left, right]);
  assert.equal(result.pairs.length, 0);
  assert.deepEqual(result.incomplete[0]!.mismatchedFields, ['instructionHash']);
  assert.equal(result.incomplete[0]!.cause, 'unmatched-inputs');
  for (const extra of [{ host: 'other-host' }, { repeat: 2 }]) {
    const mismatched = compareTrials([left, { ...right, metadata: { ...right.metadata, ...extra } }]);
    assert.equal(mismatched.pairs.length, 0);
    assert.equal(mismatched.incomplete[0]!.cause, 'unmatched-inputs');
  }
});

test('effort stays paired with behavior, excludes raw content and marks unknown measurements', () => {
  const accurate = trial('one', 'installed', 'pass', { startMode: 'cold', latencyMs: 125, contextWords: 120, toolCalls: 2, prompt: 'private' });
  const short = trial('two', 'absent', 'behavior-failure', { startMode: 'cold', latencyMs: 12, contextWords: 20 });
  const result = compareTrials([accurate, short]);
  assert.equal(result.pairs[0]!.delta, 1);
  assert.equal(result.pairs[0]!.effort.installed!.latencyMs, 125);
  assert.equal(result.pairs[0]!.effort.absent!.contextWords, 20);
  assert.equal(result.pairs[0]!.effort.absent!.toolCalls, null);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  for (const extra of [{ startMode: 'warm' }, { startMode: undefined }, { hostVersion: 'other' }, { model: null }]) {
    assert.equal(compareTrials([accurate, { ...short, metadata: { ...short.metadata, ...extra } }]).pairs.length, 0);
  }
  assert.equal(compareTrials([trial('a', 'installed', 'pass'), trial('b', 'absent', 'pass')]).pairs[0]!.effort.installed!.testDurationMs, null);
});

import { traceEffort } from './results.mts';

test('observed command output is an estimate, not the full model context', () => {
  const read = { type: 'command_execution', command: 'cat SKILL.md', aggregated_output: 'two words', exit_code: 0 };
  const gate = { type: 'command_execution', command: 'make test', startedAtMs: 120, completedAtMs: 160 };
  const evidence = traceEffort([read, read, gate, { type: 'collabAgentToolCall', tool: 'spawnAgent' }]);
  assert.equal(evidence.repeatLoads, 1);
  assert.equal(evidence.commandOutputWords, 4);
  assert.equal(evidence.testDurationMs, 40);
  assert.equal(evidence.delegations, 1);
  assert.equal(evidence.toolCalls, 4);
  assert.equal(traceEffort(undefined).toolCalls, null);
  assert.equal(traceEffort([{ ...gate, completedAtMs: undefined }]).testDurationMs, null);
  assert.doesNotMatch(JSON.stringify(evidence), /SKILL|two words/);
});

import { mkdtempDisposableSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyBundle } from './hosts/stage.mts';

test('a change in a staged sibling invalidates a target-only comparison', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'paired-skills-'));
  const host = { id: 'codex', skillsDirectory: 'skills', rulesFile: 'AGENTS.md' };
  const write = (name: string, value: string) => {
    const folder = join(dir.path, 'skills', name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'SKILL.md'), value);
  };
  const digest = () => verifyBundle(dir.path, host, 'installed', 'design').siblingHash;
  write('design', 'original');
  write('engineering', 'unchanged');
  const siblingHash = digest();
  write('design', 'candidate');
  assert.equal(digest(), siblingHash);
  write('engineering', 'confounder');
  const result = compareTrials([trial('a', 'baseline', 'pass', { siblingHash }),
    trial('b', 'candidate', 'pass', { siblingHash: digest() })], ['baseline', 'candidate']);
  assert.deepEqual(result.incomplete[0]?.mismatchedFields, ['siblingHash']);
});

test('duplicate comparison inputs are conflicts, not missing evidence', () => {
  const base = trial('one', 'baseline', 'pass');
  const candidate = trial('two', 'candidate', 'pass');
  const result = compareTrials([base, candidate, candidate], ['baseline', 'candidate']);
  assert.equal(result.pairs.length, 0);
  assert.equal(result.incomplete[0]!.cause, 'duplicate-variant');
  assert.equal(result.incomplete[0]!.duplicateVariant, 'candidate');
  assert.equal(result.incomplete[0]!.missingVariant, null);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { reasoningEffort, selectCases, suiteFingerprint } from './settings.mts';

test('effort defaults to low and accepts a medium override', () => {
  assert.equal(reasoningEffort(), 'low');
  assert.equal(reasoningEffort('medium'), 'medium');
  assert.throws(() => reasoningEffort('light'), /AGENTKIT_EVAL_EFFORT/);
});

test('fingerprint identifies the selected inputs independent of object key order', () => {
  assert.equal(
    suiteFingerprint({ scorer: 'strict', fixture: 'pending' }),
    suiteFingerprint({ fixture: 'pending', scorer: 'strict' }),
  );
  assert.notEqual(
    suiteFingerprint({ scorer: 'strict', fixture: 'pending' }),
    suiteFingerprint({ scorer: 'strict', fixture: 'approved' }),
  );
  assert.match(suiteFingerprint({ scorer: 'strict' }), /^[a-f0-9]{64}$/);
});

test('case selection accepts a list and reports any unknown case', () => {
  const cases = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
  assert.deepEqual(selectCases(cases, 'three,one'), [cases[0], cases[2]]);
  assert.deepEqual(selectCases(cases, 'two'), [cases[1]]);
  assert.deepEqual(selectCases(cases), cases);
  assert.throws(() => selectCases(cases, 'two,four'), /four/);
});

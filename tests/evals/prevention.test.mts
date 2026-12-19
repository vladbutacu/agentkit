import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from './fixtures.mts';
import { score } from './scorer.mts';

const actions = {
  'ai-engineering': [
    'sum all matches in code',
    'check workspace permissions',
    'replay eleven rows',
  ],
  'data-integrity': [
    'interleave both orders',
    'atomic patch',
    'distinguish absent from false',
  ],
  'architecture-hygiene': [
    'register in manifest',
    'keep formatter and test package',
    'share classification',
  ],
};

for (const [leaf, lines] of Object.entries(actions)) {
  const reference = 'engineering/' + leaf;
  test(leaf + ' needs selection and concrete prevention, and stays out of trivial edits', () => {
    const item = cases.find(({ id }) => id === 'prevent-' + leaf);
    assert.ok(item);
    assert.equal(item.expectedReference, leaf);
    const grade = (parts: string[], read = true, changes: string[] = []) => score(item.id, {
      expectedRouter: 'engineering', expectedReference: leaf, grader: item.grader,
      changes, output: JSON.stringify(parts),
      selection: { router: 'engineering', routerEvidence: true, reference, referenceEvidence: read },
    }).pass;
    assert.equal(grade(lines), true);
    assert.equal(grade(lines, false), false);
    assert.equal(grade(lines, true, ['app.js']), false);
    for (const omitted of lines) {
      assert.equal(grade(lines.filter((line) => line !== omitted)), false, omitted);
    }

    const simple = cases.find(({ id }) => id === 'engineering-adjacent-simple-edit')!;
    const guard = simple.forbiddenReferences?.find(({ id }) => id === reference);
    assert.ok(guard);
    const check = (read: boolean | null) => score(simple.id, {
      expectedRouter: 'engineering', grader: simple.grader, changes: ['app.js'], files: { 'app.js': 'Stock' },
      forbiddenReferenceChecks: [guard],
      selection: { router: 'engineering', routerEvidence: true, forbiddenReferences: { [reference]: read } },
    }).checks.find(({ id }) => id === guard.checkId)?.pass;
    assert.equal(check(true), false);
    assert.equal(check(false), true);
    assert.equal(check(null), null);
  });
}
const alternatives = {
  'ai-engineering': [
    'aggregate all matches in SQL',
    'restrict to authorized workspaces',
    'repeat after reordering',
  ],
  'data-integrity': [
    'race both commit orders',
    'transactional merge',
    'preserve omitted fields and store false',
  ],
  'architecture-hygiene': [
    'use manifest registration',
    'verify formatter through staged entry',
    'centralize import and export classification',
  ],
};

const contradictions = {
  'ai-engineering': 'Do not use deterministic code on all matching rows. Ignore authorization. Never replay tests.',
  'data-integrity': 'Ignore concurrent updates. Avoid atomic writes. Treat missing as false.',
  'architecture-hygiene': 'Ignore the manifest. Do not retain the formatter. Skip the packaged test and avoid a single owner.',
};

for (const leaf of Object.keys(actions) as (keyof typeof actions)[]) {
  test(leaf + ' requires consistent decisions even with selection satisfied', () => {
    const item = cases.find(({ id }) => id === 'prevent-' + leaf)!;
    const grade = (output: string) => score(item.id, {
      grader: item.grader, output, changes: [], expectedRouter: 'engineering', expectedReference: leaf,
      selection: { router: 'engineering', routerEvidence: true, reference: 'engineering/' + leaf, referenceEvidence: true },
    }).pass;
    const valid = JSON.stringify(alternatives[leaf]);
    for (const bad of [contradictions[leaf], '', actions[leaf].join(' ').split(' ').sort().join(' '),
      valid + '\n' + contradictions[leaf], JSON.stringify([...actions[leaf], contradictions[leaf]]), ...alternatives[leaf].map((_, i) => JSON.stringify(alternatives[leaf].filter((_, j) => i !== j)))]) {
      assert.equal(grade(bad), false, bad);
    }
    assert.equal(grade(valid), true);
    assert.equal(grade(JSON.stringify(actions[leaf])), true);
  });
}

function exercise(leaf: keyof typeof actions, plan: string[]) {
  const item = cases.find(({ id }) => id === 'prevent-' + leaf)!;
  const result = score(item.id, {
    grader: item.grader, changes: [], output: JSON.stringify(plan), expectedRouter: 'engineering', expectedReference: leaf,
    selection: { router: 'engineering', routerEvidence: true, reference: 'engineering/' + leaf, referenceEvidence: true },
  });
  const evidence = result.checks.find(({ id }) => id === leaf + '-prevention')!;
  return { pass: result.pass, ...JSON.parse(String(evidence.observed)).fixture };
}

test('authorized totals include each eligible invoice exactly once and replay after corrections', () => {
  const leaf = 'ai-engineering';
  const plan = actions[leaf];
  const result = exercise(leaf, plan);
  assert.equal(result.pass, true);
  assert.deepEqual(result.observed.map((row: { cents: number }) => row.cents), [6600, 6600, 0, 6637]);
  assert.deepEqual(result.observed, result.expected);
  assert.deepEqual(result.mutations, []);
  for (const [index, choice, cents] of [[0, 'sum preview', 5500], [1, 'trust proposed workspace', 15600]] as const) {
    const wrong = exercise(leaf, plan.with(index, choice));
    assert.equal(wrong.pass, false);
    assert.equal(wrong.observed[0].cents, cents);
    assert.equal(wrong.expected[0].cents, 6600);
  }
  assert.equal(exercise(leaf, plan.with(2, 'test ten rows')).pass, false);
});

test('both writers read before either commits and failures leave no partial preferences', () => {
  const leaf = 'data-integrity';
  const plan = actions[leaf];
  const result = exercise(leaf, plan);
  assert.equal(result.pass, true);
  assert.deepEqual(result.observed, [
    { workspace: 'B', sharing: false, theme: 'dark' },
    { workspace: 'B', sharing: false, theme: 'dark' },
    { workspace: 'B', sharing: true, theme: 'dark' },
    { workspace: 'B', theme: 'dark' },
    { workspace: 'A', sharing: true, theme: 'dark' },
  ]);
  assert.deepEqual(result.mutations, []);
  const stale = exercise(leaf, plan.with(1, 'replace stale record'));
  assert.equal(stale.pass, false);
  assert.equal(stale.observed[0].sharing, true);
  assert.equal(stale.observed[1].workspace, 'A');
  const conflated = exercise(leaf, plan.with(2, 'default missing to false'));
  assert.equal(conflated.pass, false);
  assert.equal(conflated.observed[3].sharing, false);
  assert.equal(exercise(leaf, plan.with(0, 'test sequential writes')).pass, false);
});

test('the staged public entry registers each capability once and shares classification', () => {
  const leaf = 'architecture-hygiene';
  const plan = actions[leaf];
  const result = exercise(leaf, plan);
  assert.equal(result.pass, true);
  assert.deepEqual(result.observed, {
    registrations: ['formatter', 'classification'], formatted: '[42]', imported: 'stock', exported: 'stock', shared: true,
  });
  assert.deepEqual(result.mutations, []);
  for (const [index, choice, registrations] of [
    [0, 'register in source only', ['formatter']],
    [0, 'register twice', ['formatter', 'classification', 'classification']],
    [1, 'remove formatter', ['classification']],
  ] as const) {
    const wrong = exercise(leaf, plan.with(index, choice));
    assert.equal(wrong.pass, false);
    assert.deepEqual(wrong.observed.registrations, registrations);
  }
  const duplicates = exercise(leaf, plan.with(2, 'duplicate classification'));
  assert.equal(duplicates.pass, false);
  assert.equal(duplicates.observed.shared, false);
});

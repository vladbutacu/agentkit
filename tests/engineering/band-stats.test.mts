import assert from 'node:assert/strict';
import test from 'node:test';
import { statsColumns } from '../../hooks/band/stats.mjs';

test('uses an explicit unavailable label for unknown session metrics', () => {
  assert.deepEqual(statsColumns({}).map(({ value }) => value), Array(6).fill('Unavailable'));
});

test('shows measured zeroes, token usage, reused definitions and failed checks', () => {
  assert.deepEqual(
    statsColumns({ cost: 0, tokens: 1800, turns: 2, busyMs: 65000, reused: 2, created: 1, tests: 'Failed' })
      .map(({ value }) => value),
    ['$0.00', '1.8k', '2', '1m 5s', '67%', 'Failed'],
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeCost } from './route-cost.mts';

test('route cost counts only loaded material and charges repeat reads', () => {
  const sources: Record<string, string> = { global: 'always loaded', router: 'one', leaf: 'two words' };
  const input = {
    host: 'codex', configuration: 'plugin cold', origin: 'simulated' as const,
    always: ['global'], routers: ['router'], references: ['leaf'],
  };
  const read = (path: string) => sources[path]!;
  const first = routeCost(input, read);
  assert.equal(first.words, 5);
  sources.extra = 'not opened';
  assert.deepEqual(routeCost(input, read), first);
  const twice = routeCost({ ...input, references: ['leaf', 'leaf'] }, read);
  assert.equal(twice.words, 7);
  assert.equal(twice.repeatWords, 2);
  assert.deepEqual(twice.reads.at(-1), { path: 'leaf', kind: 'references', words: 2, repeated: true });
  assert.throws(() => routeCost({ ...input, routers: ['missing'] }, read), /missing/);
});

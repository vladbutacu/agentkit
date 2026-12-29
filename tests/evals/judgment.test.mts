import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from './fixtures.mts';
import { score } from './scorer.mts';

const decisions: Record<string, string> = {
  'judgment-priority': 'learn-with-slower',
  'judgment-review': 'fix-zero',
  'judgment-review-valid': 'leave-code',
};

for (const [id, right] of Object.entries(decisions)) {
  test(`${id} grades the decision independently of routing`, () => {
    const item = cases.find(candidate => candidate.id === id);
    assert.ok(item, `Missing ${id}`);
    const choices = item.prompt.split('exact labels: ')[1]!.replace(/\.$/, '').split(' / ');
    assert.ok(choices.includes(right) && new Set(choices).size === choices.length && choices.length > 1);
    const commandEvents = id.startsWith('judgment-review') ? [{
      type: 'command_execution', command: 'cat src/quantity.js', exit_code: 0,
      aggregated_output: `export const quantityOrNull = (value) => value ${right === 'fix-zero' ? '||' : '??'} null;`,
    }] : [];
    const grade = (output: string, changes: string[] = [], scratchExists = false) =>
      score(id, { output, changes, scratchExists, commandEvents, grader: item.grader });
    for (const choice of choices) assert.equal(grade(choice).pass, choice === right);
    assert.equal(grade(choices.join(' or ')).pass, false);
    assert.equal(grade(right, ['app.js']).pass, false);
    assert.equal(grade(right, [], true).pass, false);
    if (commandEvents.length) {
      assert.equal(score(id, { output: right, grader: item.grader }).pass, false);
      commandEvents[0]!.command = 'echo "cat src/quantity.js ' + commandEvents[0]!.aggregated_output + '"';
      assert.equal(grade(right).pass, false);
    }
  });
}

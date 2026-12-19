import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { configureDiscovery, discoveryIndex, variants, observe, trials } from './discovery.mts';
import { repositoryRoot } from './fixtures.mts';
import { discover } from './host-routing.mts';
import { stageCodex } from './hosts/codex.mts';

const view = discover(repositoryRoot, 'codex', 'plugin', false);

test('the compact index contains automatic routes only and fits below descriptions', () => {
  const index = discoveryIndex(view);
  assert.match(index, /engineering: .*debugging/);
  assert.doesNotMatch(index, /repo-ops|ship\b|vault/);
  assert.ok(index.length < [...view.routers.values()].map(item => item.description).join('').length);
});

test('each variant changes only its discovery input and leaves prompts paired', t => {
  assert.equal(variants.length, 4);
  for (const variant of variants) {
    const dir = mkdtempSync(join(tmpdir(), 'discovery-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    stageCodex(repositoryRoot, dir, 'installed', 'engineering');
    const config = configureDiscovery(view, dir, join(dir, '.agents/skills'), variant);
    assert.equal(config.features.omit_skill_descriptions, variant !== 'descriptions');
    assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8').includes(discoveryIndex(view)), variant === 'index');
    assert.equal(existsSync(join(dir, '.agents/skills/debugging/SKILL.md')), variant === 'focused');
    assert.deepEqual(trials.filter(row => row.variant === variant).map(row => row.prompt),
      trials.filter(row => row.variant === 'names').map(row => row.prompt));
  }
});

test('unconfirmed reads stay unknown and a failed command is not evidence', () => {
  const path = 'skills/engineering/references/debugging.md';
  const event = { type: 'command_execution', command: 'cat ' + path, aggregated_output: view.read(path), exit_code: 1 };
  assert.deepEqual(observe(view, [event]), []);
  assert.deepEqual(observe(view, [{ ...event, exit_code: 0 }]), ['engineering/debugging']);
});

test('activation needs the right router content and a successful command', () => {
  const event = { type: 'command_execution', command: 'node record.mjs --activate ' + 'a'.repeat(64) + ' engineering',
    aggregated_output: view.read('skills/engineering/SKILL.md'), exit_code: 0 };
  assert.deepEqual(observe(view, [event]), ['engineering']);
  assert.deepEqual(observe(view, [{ ...event, exit_code: 1 }]), []);
  assert.deepEqual(observe(view, [{ ...event, aggregated_output: view.read('skills/design/SKILL.md') }]), []);
});

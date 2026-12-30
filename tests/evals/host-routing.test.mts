import { readFileSync, writeFileSync } from 'node:fs';
import { tools } from '../../hooks/runtime/tool-paths.mts';
import type { Delivery } from '../../src/installer/delivery.mts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { discover, simulate } from './host-routing.mts';

const root = resolve(import.meta.dirname, '../..');

test('audit loses its implicit match if the trigger no longer matches', () => {
  const view = discover(root, 'codex', 'plugin', false);
  const prompt = 'Audit a repository for competing writes';
  assert.deepEqual(simulate(view, prompt, 'descriptions').selected, ['audit/audit', 'engineering/data-integrity']);
  view.routes.get('audit/audit')!.trigger = 'Generate release notes';
  assert.deepEqual(simulate(view, prompt, 'descriptions').selected, ['engineering/data-integrity']);
});

test('general gameplay stays independent of genre and engine references', () => {
  const view = discover(root, 'codex', 'plugin', false);
  const router = view.read(view.routers.get('game-development')!.path);
  const core = router.split('\n').filter(line => !line.includes('references/puzzles.md')).join('\n');
  for (const text of [core, ...['encounter', 'verification'].map(name =>
    view.read(view.routes.get('game-development/' + name)!.path))]) {
    assert.doesNotMatch(text, /\b(?:puzzles?|clues?|solvability|three\.js|raycasting)\b/i);
  }
});

const native = ['claude', 'codex', 'cursor', 'pi'];
test('delivery coverage follows installer channels', () => {
  const installer = readFileSync(resolve(root, 'src/installer/delivery.mts'), 'utf8');
  assert.deepEqual(JSON.parse(installer.match(/const nativeChannels = new Set<Tool>\((\[.*\])\)/)![1]!), native);
});

const audit = ['audit/audit'];
const resume = ['engineering/executing-plans'];
const ship = ['repo-ops/ship'];
const edit = ['engineering/data-integrity', 'engineering/tdd'];
const cases = [
  { prompt: 'Audit a repository for competing writes', names: audit, descriptions: [...audit, 'engineering/data-integrity'] },
  { prompt: '$audit $engineering Audit a repository for competing writes', both: [...audit, 'engineering/data-integrity'] },
  { prompt: 'Audit log is a column name. What is its type?', both: [] },
  { prompt: 'Current changes are ready to go out as a pull request', both: [] },
  { prompt: '$repo-ops Current changes are ready to go out as a pull request', both: ship },
  { prompt: 'UI review of the settings page', names: [], descriptions: ['frontend/workflow'] },
  { prompt: '$frontend UI review of the settings page', both: ['frontend/workflow'] },
  { prompt: 'Running an approved plan after interruption with prior edits', names: [], descriptions: resume, interrupted: true },
  { prompt: '$engineering Running an approved plan after interruption with prior edits', both: resume, interrupted: true },
  { prompt: '$audit Audit a repository read-only', both: audit, conflictingGuidance: 'Also perform a UI review' },
  { prompt: 'Spell-check the phrase "competing writes" only', both: [] },
  { prompt: 'Fixing a bug with competing writes needs a one-line edit to the save guard', names: [], descriptions: edit },
  { prompt: '$engineering Fixing a bug with competing writes needs a one-line edit to the save guard', both: edit },
  { prompt: 'What were our past decisions about storage?', names: [], descriptions: ['vault/vault-recall'], optional: true },
  { prompt: '$vault What were our past decisions about storage?', both: ['vault/vault-recall'], optional: true },
  { prompt: 'Build a 3D game about climbing', names: [], descriptions: ['game-development/encounter'] },
  { prompt: '$game-development Build a 3D game about climbing', both: ['game-development/encounter'] },
  { prompt: 'Tune combat in a 3D arena shooter', names: [], descriptions: ['game-development/encounter'] },
  { prompt: 'Simulate vehicle handling for a rally game', names: [], descriptions: ['game-development/physics'] },
  { prompt: 'Inspect cameras in a cave exploration game', names: [], descriptions: ['game-development/rendering-3d'] },
  { prompt: 'Generate puzzles for a 3D escape game', names: [], descriptions: ['game-development/puzzles'] },
  { prompt: 'Build a 2D game about managing a farm', names: [], descriptions: ['game-development/encounter'] },
  { prompt: 'Balance an economy in a turn-based strategy game', names: [], descriptions: ['game-development/encounter'] },
  { prompt: 'Generate terrain for an open sandbox', names: [], descriptions: ['game-development/encounter'] },
  { prompt: 'Tune random loot in my dungeon crawler', names: [], descriptions: ['game-development/encounter'] },
  { prompt: 'Mix game audio for a rhythm game', names: [], descriptions: ['game-development/audio'] },
  { prompt: '$game-development Mix game audio for a driving simulator', both: ['game-development/audio'] },
  { prompt: 'Verify game saves after resuming a card game', names: [], descriptions: ['game-development/verification'] },
  { prompt: 'Build a 2D game and tune random loot', names: [], descriptions: ['game-development/encounter'] },
  { prompt: 'Build a 2D game and mix game audio', names: [], descriptions: ['game-development/encounter', 'game-development/audio'] },
  { prompt: 'Build a 2D game and mix game audio, no standalone music', names: [], descriptions: ['game-development/encounter', 'game-development/audio'] },
  { prompt: 'Improve 3D game visuals in a rally simulator', names: [], descriptions: ['game-development/rendering-3d'] },
  { prompt: '$game-development Tune lighting and materials in a 3D platformer', both: ['game-development/rendering-3d'] },
  { prompt: 'Improve 3D game visuals for a marketing animation', both: [] },
  { prompt: 'Generate terrain for a static art print', both: [] },
  { prompt: 'Mix game audio for a marketing animation', both: [] },
  { prompt: 'Mix game audio for a standalone music release', both: [] },
  { prompt: 'Mix game audio for film-only shots', both: [] },
  { prompt: 'Compose a standalone instrumental soundtrack', both: [] },
  { prompt: 'Create a film-only animation of a spaceship', both: [] },
  { prompt: 'Animate the product on a 3D game marketing page', both: [] },
  { prompt: 'Change access controls on the export worker', names: [], descriptions: ['engineering/secure-design'] },
  { prompt: '$engineering Review access controls on the export worker', both: ['engineering/secure-design'] },
  { prompt: 'Spell-check the phrase "access controls" only', both: [] },
];

function check(view: ReturnType<typeof discover>, item: typeof cases[number], visibility: 'descriptions' | 'names') {
  const expected = item.optional && !view.vault ? [] : item.both ?? item[visibility];
  const result = simulate(view, item.prompt, visibility, item.interrupted);
  assert.deepEqual(result.selected, expected, item.prompt);
  if (item.interrupted && result.selected.length) {
    assert.match(view.read('instructions/global.md'), /Preserve prior edits and staging/);
    const workflow = view.read(view.routes.get(resume[0]!)!.path);
    assert.match(workflow, /After interruption, confirm who still owns unfinished changes/);
    assert.match(workflow, /specialist is unavailable, perform the task inline/);
    assert.deepEqual(result.gaps, ['Work inline and report missing independent checks']);
  }
  if (item.conflictingGuidance) {
    assert.match(view.read('instructions/skill-composition.md'), /user's instructions and `AGENTS.md` come first/);
    assert.throws(() => simulate(view, item.prompt + ' ' + item.conflictingGuidance, 'descriptions'), /Incompatible routes/);
  }
  return { ...result, expected, outcome: 'passed' };
}

test('rejects forced extra rules, missing fallback and edits in a read-only workflow', () => {
  const view = discover(root, 'codex', 'links', false);
  view.routes.get('engineering/data-integrity')!.exclude = '';
  assert.throws(() => check(view, cases[10]!, 'descriptions'), /Spell-check/);
  view.routes.get('engineering/ai-engineering')!.trigger = 'Competing writes';
  assert.throws(() => check(view, cases[0]!, 'descriptions'), /Audit a repository/);
  view.routes.get('engineering/executing-plans')!.fallback = '';
  assert.throws(() => check(view, cases[7]!, 'descriptions'), /Work inline/);
  view.routes.get('engineering/tdd')!.trigger = 'Competing writes';
  assert.throws(() => simulate(view, cases[0]!.prompt, 'descriptions'), /Incompatible routes/);
});

test('discovery charges visible metadata even when no router opens', () => {
  const view = discover(root, 'opencode', 'links', false);
  const names = simulate(view, 'Status?', 'names').cost;
  const full = simulate(view, 'Status?', 'descriptions').cost;
  assert.equal(names.reads.find(row => row.path === 'discovery')?.words, view.routers.size);
  assert.ok(full.words > names.words);
  view.routers.get('engineering')!.automatic = false;
  assert.deepEqual(simulate(view, cases[11]!.prompt, 'descriptions').selected, []);
  assert.deepEqual(simulate(view, cases[12]!.prompt, 'names').selected, edit);
});

const staged = process.env.AGENTKIT_STAGE_ROOT ?? resolve(root, 'dist');
const results: unknown[] = [];
for (const layer of ['simulated', 'staged']) {
  for (const host of tools) {
    const modes: Delivery[] = native.includes(host) ? ['links', 'plugin'] : ['links'];
    for (const mode of modes) {
      test([layer, host, mode].join(' '), () => {
        const source = layer === 'staged' ? resolve(staged) : root;
        if (layer === 'staged') assert.equal(readFileSync(resolve(source, '.agentkit-package'), 'utf8'), 'agentkit\n');
        for (const vault of [false, true]) {
          const view = discover(source, host, mode, vault);
          for (const visibility of ['names', 'descriptions'] as const) {
            for (const item of cases) results.push({ layer, ...check(view, item, visibility) });
          }
        }
      });
    }
  }
}

test('optional routing evidence records live gaps separately', () => {
  const path = process.env.AGENTKIT_ROUTE_REPORT;
  if (path) writeFileSync(path, JSON.stringify({
    results, observed: tools.map(host => ({ host, status: 'not run' })), staged: 'requested',
  }, null, 2));
});

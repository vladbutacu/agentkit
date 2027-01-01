import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { discover } from './host-routing.mts';
import { codexSelectionEvidence, codexSelectionValues, codexReferenceEvidence } from './hosts/codex.mts';
import { repositoryRoot } from './fixtures.mts';
import { routeCost } from './route-cost.mts';
import { score } from './scorer.mts';
import type { TraceItem } from './contracts.mts';

import manifest from './cases/reference-coverage.json' with { type: 'json' };

const briefs = ['lost-update-diagnosis', 'product-scope-multiple', 'evidence-decision-multiple'].map(id => {
  const item = manifest.cases.find(entry => entry.id === id);
  assert.ok(item && 'expectedReferences' in item && item.expectedReferences && 'expectedRouter' in item);
  return { id, router: item.expectedRouter!, required: item.expectedReferences, prompt: item.prompt };
});

for (const layer of ['source', 'staged'] as const) {
  const root = layer === 'source' ? repositoryRoot : process.env.AGENTKIT_STAGE_ROOT ?? join(repositoryRoot, 'dist');
  test(`${layer} discovery checks independently required specialist links`, () => {
    const view = discover(root, 'codex', 'plugin', false);
    for (const brief of briefs) {
      const router = view.read(view.routers.get(brief.router)!.path);
      for (const id of brief.required) {
        const path = `references/${id.split('/').slice(1).join('/')}.md`;
        assert.ok(router.includes(`\`${path}\``), `${brief.id}: missing link to ${id}`);
        assert.ok(view.routes.has(id), `${brief.id}: missing shipped reference ${id}`);
      }
    }
    const router = view.read(view.routers.get('engineering')!.path);
    const fixture = router.replace('references/data-integrity.md', 'references/other.md');
    assert.deepEqual(briefs[0]!.required.filter(id =>
      !fixture.includes(`references/${id.split('/')[1]}.md`)), ['engineering/data-integrity']);
  });
}

test('controlled access evidence scores only the missing specialist and keeps behavior independent', () => {
  const path = '.agents/skills/engineering/references/';
  const source = (name: string) => readFileSync(join(repositoryRoot, 'skills/engineering/references', name + '.md'), 'utf8');
  const read = (name: string): TraceItem => ({ type: 'command_execution', command: `cat ${path}${name}.md`,
    exit_code: 0, aggregated_output: source(name) });
  const proof = { completeActionTrace: true, priorContextAccountedFor: true };
  const events = [read('debugging'), read('verification'),
    { ...read('debugging'), command: 'cat .agents/skills/design/references/data-integrity.md' }];
  const required = briefs[0]!.required;
  const grade = (complete: boolean) => {
    const results = codexSelectionEvidence(events, required.map(id => {
      const name = id.split('/')[1]!;
      return { id, path: path + name + '.md', content: source(name) };
    }), { ...proof, completeActionTrace: complete });
    const evidence = Object.fromEntries(Object.entries(results).map(([id, result]) =>
      [id, result.status === 'found' ? result.event : result.status === 'missing' ? false : undefined]));
    return score('lost-update', { grader: [], expectedRouter: 'engineering', expectedReferences: required,
      selection: { router: 'engineering', routerEvidence: true, references: ['engineering/debugging'], referenceEvidenceById: evidence } });
  };
  assert.deepEqual(grade(true).checks.filter(c => c.category === 'selection').map(c => [c.id, c.pass]), [
    ['engineering-router-selected', true], ['debugging-reference-selected', true], ['data-integrity-reference-selected', false],
  ]);
  assert.equal(grade(false).checks.at(-1)?.pass, null);
  const cost = routeCost({ host: 'codex', configuration: 'controlled', origin: 'simulated',
    always: [], routers: [], references: ['debugging', 'debugging'] }, source);
  assert.ok(cost.repeatWords > 0);
});

test('controlled evidence rejects partial guidance and unresolved working-directory reads', () => {
  const path = '.agents/skills/engineering/references/data-integrity.md';
  const content = '# Data integrity\n\nCheck the commit boundary.\n\nProtect competing updates with a version check.\n';
  const proof = { completeActionTrace: true, priorContextAccountedFor: true };
  const partial = { type: 'command_execution', command: 'head ' + path, exit_code: 0, aggregated_output: 'Check the commit boundary.' };
  assert.equal(codexReferenceEvidence([partial], path, content, proof).status, 'unknown');
  const relative = { ...partial, command: 'cd .agents/skills/engineering/references && cat data-integrity.md' };
  assert.equal(codexReferenceEvidence([relative], path, content, proof).status, 'unknown');
});

test('same-basename references retain distinct coverage and direction', () => {
  const result = score('collision', { grader: [], expectedRouter: null,
    expectedReferences: ['engineering/research', 'inquiry/research'],
    selection: { references: ['engineering/research', 'inquiry/research'],
      referenceEvidenceById: { 'engineering/research': true, 'inquiry/research': true } } });
  assert.deepEqual(result.checks.map(c => [c.id, c.coverageId, c.direction]), [
    ['engineering/research-reference-selected', 'engineering/research', 'required'],
    ['inquiry/research-reference-selected', 'inquiry/research', 'required'],
  ]);
});

test('discovery rejects a missing fixture link even when the router exists', t => {
  const temp = mkdtempSync(join(tmpdir(), 'selection-discovery-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  for (const dir of ['skills', 'instructions']) cpSync(join(repositoryRoot, dir), join(temp, dir), { recursive: true });
  const router = join(temp, 'skills/engineering/SKILL.md');
  const content = readFileSync(router, 'utf8');
  assert.match(content, /references\/data-integrity\.md/);
  writeFileSync(router, content.replace('references/data-integrity.md', 'references/other.md'));
  assert.throws(() => discover(temp, 'codex', 'links', false), /Missing trigger or coverage: engineering\/data-integrity/);
});

test('controlled clean negative controls pass through the same normalization as required reads', () => {
  const specs = [{ id: 'engineering/data-integrity', path: '.agents/skills/engineering/references/data-integrity.md', content: 'Full guidance' }];
  const proof = { completeActionTrace: true, priorContextAccountedFor: true };
  const clean = codexSelectionValues(codexSelectionEvidence([], specs, proof));
  const unknown = codexSelectionValues(codexSelectionEvidence([], specs));
  const grade = (value: unknown) => score('control', { grader: [], expectedRouter: null,
    forbiddenReferenceChecks: [{ id: specs[0]!.id, checkId: 'integrity-skipped' }],
    selection: { forbiddenReferences: { 'engineering/data-integrity': value === false ? false : null } } });
  assert.equal(grade(clean['engineering/data-integrity']).checks[0]?.pass, true);
  assert.equal(grade(unknown['engineering/data-integrity']).checks[0]?.pass, null);
});

test('each registered domain brief scores all required references independently', () => {
  for (const brief of briefs) {
    const specs = brief.required.map(id => {
      const [skill, ...parts] = id.split('/');
      const file = 'references/' + parts.join('/') + '.md';
      return { id, path: `.agents/skills/${skill}/${file}`, content: readFileSync(join(repositoryRoot, 'skills', skill!, file), 'utf8') };
    });
    const trace = specs.map(spec => ({ type: 'command_execution', command: 'cat ' + spec.path, exit_code: 0, aggregated_output: spec.content }));
    const proof = { completeActionTrace: true, priorContextAccountedFor: true };
    const grade = (events: TraceItem[]) => {
      const values = codexSelectionValues(codexSelectionEvidence(events, specs, proof));
      return score(brief.id, { grader: [], expectedRouter: brief.router, expectedReferences: brief.required,
        selection: { router: brief.router, routerEvidence: true,
          references: Object.keys(values).filter(id => Boolean(values[id])), referenceEvidenceById: values } });
    };
    assert.deepEqual(grade(trace).checks.map(check => check.pass), [true, true, true], brief.id);
    assert.deepEqual(grade(trace.slice(0, 1)).checks.map(check => check.pass), [true, true, false], brief.id);
  }
});

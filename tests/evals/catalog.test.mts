import type { CaseManifest, Catalog } from './contracts.mts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildInventory, validateCatalog, validateCaseManifest, validateCoverageMapping } from './catalog.mts';
import { git, prepare, repositoryRoot } from './fixtures.mts';

const readManifest = (path: string): CaseManifest => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as CaseManifest;

const root = repositoryRoot;
const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8')) as Catalog;

test('catalog registers shipped routers, references and nested resources', () => {
  const inventory = buildInventory(root);
  assert.ok(inventory.some((item) => item.id === 'design/feature-work'));
  assert.ok(inventory.some((item) => item.kind === 'resource'));
  assert.deepEqual(validateCatalog(catalog, root), []);
  const cases = readManifest('./cases/design/cases.json');
  assert.deepEqual(validateCaseManifest(cases, catalog), []);
});

test('repository audit is exposed only through its standalone skill', () => {
  const engineering = readFileSync(join(root, 'skills/engineering/SKILL.md'), 'utf8');
  const composition = readFileSync(join(root, 'instructions/skill-composition.md'), 'utf8');
  const inventory = buildInventory(root);
  assert.doesNotMatch(engineering, /audit/i);
  assert.doesNotMatch(composition, /codebase audit|audit reference/i);
  assert.ok(inventory.some(({ id }) => id === 'audit/router'));
  assert.ok(inventory.some(({ id }) => id === 'audit/audit'));
  assert.ok(!inventory.some(({ id }) => id.startsWith('engineering/audit')));
});

test('catalog rejects unknown coverage IDs and duplicate IDs', () => {
  const bad = structuredClone(catalog);
  bad.coverage.push({ id: 'design/missing', kind: 'reference', status: 'unmeasured', reason: 'todo' });
  bad.coverage.push({ ...bad.coverage[0]! });
  assert.match(validateCatalog(bad, root).join('\n'), /unknown coverage|duplicate/i);
  const unknownHost = structuredClone(catalog);
  unknownHost.coverage[0]!.hostSupport!.codex = 'maybe';
  assert.match(validateCatalog(unknownHost, root).join('\n'), /Invalid Codex support status/);
});

test('design catalog migrates pilot cases and adds isolated route cases', () => {
  const cases = readManifest('./cases/design/cases.json');
  assert.deepEqual(cases.cases.slice(0, 4).map(({ id }) => id), ['new', 'resume', 'approved', 'quick']);
  assert.ok(cases.cases.some(({ id }) => id === 'explicit-feature-work'));
  assert.ok(cases.cases.some(({ id }) => id === 'adjacent-brainstorming'));
  for (const item of cases.cases) {
    assert.ok(item.ownerCoverage in item.coverageChecks, item.id);
    for (const [coverageId, checks] of Object.entries(item.coverageChecks)) {
      const row = catalog.coverage.find(({ id }) => id === coverageId);
      assert.ok(row?.checks, `${item.id}: ${coverageId}`);
      for (const check of checks) assert.ok(row.checks.includes(check), `${item.id}: ${check}`);
    }
  }
});

test('high-risk routers map every routed reference and nested resource to a named case check', () => {
  const targetRouters = new Set(['audit', 'design', 'engineering', 'repo-ops']);
  const manifests = [
    readManifest('./cases/audit/cases.json'),
    readManifest('./cases/design/cases.json'),
    readManifest('./cases/design/coverage-cases.json'),
    readManifest('./cases/reference-coverage.json'),
    ...['design', 'engineering', 'repo-ops'].map((router) =>
      readManifest(`./cases/${router}/cases.json`)),
  ];
  const covered = new Map();
  for (const manifest of manifests) {
    assert.deepEqual(validateCaseManifest(manifest, catalog), []);
    for (const item of manifest.cases) {
      for (const [coverageId, checks] of Object.entries(item.coverageChecks ?? {})) {
        if (!targetRouters.has(coverageId.split('/')[0]!)) continue;
        for (const check of checks) {
          const rows = covered.get(coverageId) ?? new Set();
          rows.add(check);
          covered.set(coverageId, rows);
        }
      }
    }
  }
  for (const row of catalog.coverage.filter(({ id }) => targetRouters.has(id.split('/')[0]!))) {
    assert.equal(row.status, 'measured', `${row.id} is still unmeasured`);
    assert.ok(row.hostLimitations?.codex, `${row.id} lacks its Codex limitation`);
    assert.ok(row.checks?.length, `${row.id} has no named checks`);
    for (const check of row.checks) assert.ok(covered.get(row.id)?.has(check), `${row.id}: no case maps ${check}`);
  }
});

test('case grader checks must map to a registered coverage check', () => {
  const manifest = readManifest('./cases/engineering/cases.json');
  const bad = structuredClone(manifest);
  bad.cases[0]!.grader!.push({ id: 'unmapped-grader', type: 'no-changes' });
  assert.match(validateCaseManifest(bad, catalog).join('\n'), /Unmapped grader check unmapped-grader/);
});

test('manual Repo Ops cases use the supported explicit entry point and keep the near miss unnamed', () => {
  const manifest = readManifest('./cases/repo-ops/cases.json');
  for (const item of manifest.cases.filter(({ id }) => id !== 'repo-ops-unnamed-near-miss')) {
    assert.match(item.prompt, /\$repo-ops/);
  }
  const control = manifest.cases.find(({ id }) => id === 'repo-ops-unnamed-near-miss');
  assert.doesNotMatch(control!.prompt, /\$repo-ops/);
});

test('expected nested resources must map to a named resource coverage check', () => {
  const manifest = readManifest('./cases/design/coverage-cases.json');
  const bad = structuredClone(manifest);
  bad.cases[0]!.expectedResources![0]!.id = 'design/feature-work';
  assert.match(validateCaseManifest(bad, catalog).join('\n'), /Expected case resource is not a resource/);
});

test('every shipped router, reference, and nested Markdown resource has an offline case oracle', () => {
  const manifests = [
    readManifest('./cases/reference-coverage.json'),
    ...['audit', 'design', 'engineering', 'repo-ops', 'writing', 'inquiry', 'capabilities', 'frontend', 'vault']
      .flatMap((router) => [`./cases/${router}/cases.json`, `./cases/${router}/coverage-cases.json`])
      .filter((path) => { try { readFileSync(new URL(path, import.meta.url)); return true; } catch { return false; } })
      .map((path) => readManifest(path)),
  ];
  const mapped = new Map();
  for (const manifest of manifests) {
    assert.deepEqual(validateCaseManifest(manifest, catalog), []);
    for (const item of manifest.cases) {
      for (const [coverageId, checks] of Object.entries(item.coverageChecks ?? {})) {
        for (const check of checks) {
          const checksForCoverage = mapped.get(coverageId) ?? new Set();
          checksForCoverage.add(check);
          mapped.set(coverageId, checksForCoverage);
        }
      }
    }
  }
  assert.deepEqual(validateCoverageMapping(catalog, manifests, root), []);
  for (const row of catalog.coverage) {
    assert.equal(row.status, 'measured', `${row.id} is not covered`);
    assert.equal(row.hostSupport?.codex, 'supported', `${row.id} has no Codex support status`);
    assert.ok(row.checks?.length, `${row.id} has no named oracle checks`);
    for (const check of row.checks) assert.ok(mapped.get(row.id)?.has(check), `${row.id}: ${check} has no case oracle`);
  }
});

test('offline coverage validation rejects a shipped reference without a mapped oracle', () => {
  const manifest = readManifest('./cases/reference-coverage.json');
  const bad = structuredClone(catalog);
  bad.coverage.find(({ id }) => id === 'writing/prose')!.checks = ['missing-prose-oracle'];
  assert.match(validateCoverageMapping(bad, [manifest], root).join('\n'), /Shipped check has no case oracle: writing\/prose/);
});

test('Codex fixtures stage the optional Vault skill and its bundled templates', () => {
  const temp = mkdtempSync(join(tmpdir(), 'agentkit-vault-fixture-'));
  const workspace = join(temp, 'workspace');
  try {
    const revision = prepare(root, workspace, 'vault-template-output');
    const staged = git(workspace, 'ls-tree', '-r', '--name-only', revision).split('\n');
    assert.ok(staged.includes('.agents/skills/vault/SKILL.md'));
    assert.ok(staged.includes('.agents/skills/writing/scripts/prose/unslop_lint.mjs'));
    assert.ok(!staged.some(path => path.endsWith('.mts')));
    assert.ok(staged.includes('.agents/skills/vault/references/vault-setup/vault/90 System/Templates/Note.md'));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

import { routingInventory, validateSelection } from './catalog.mts';
import { pluginFiles } from '../../src/distribution/plugin-files.mts';

test('composition covers shipped routes with one owner and optional vault', () => {
  const routes = routingInventory(root, catalog, pluginFiles);
  assert.equal(routes.get('audit/audit')?.role, 'Workflow');
  for (const id of ['ai-engineering', 'data-integrity', 'architecture-hygiene', 'secure-design']) {
    assert.equal(routes.get('engineering/' + id)?.role, 'Discipline');
  }
  assert.equal(routes.get('repo-ops/ship')?.manual, true);
  assert.match(routes.get('audit/audit')!.exclude, /edits/);
  assert.ok(routes.get('audit/audit')!.companions.includes('engineering/data-integrity'));
  assert.match(routes.get('engineering/executing-plans')!.fallback, /inline/);
  assert.throws(() => routingInventory(root, catalog, pluginFiles, true,
    readFileSync(join(root, 'instructions/skill-composition.md'), 'utf8').replace('| audit |', '| absent |')), /audit/);
  assert.ok(routes.has('vault/vault-recall'));
  assert.ok(!routingInventory(root, catalog, pluginFiles, false).has('vault/vault-recall'));
  assert.throws(() => routingInventory(root, catalog, pluginFiles.filter(p => !p.endsWith('/audit.md'))), /audit\/audit/);
  assert.throws(() => routingInventory(root, catalog, [...pluginFiles, 'skills/design/references/orphan.md']), /orphan/);
  const rules = readFileSync(join(root, 'instructions/skill-composition.md'), 'utf8');
  assert.throws(() => routingInventory(root, catalog, pluginFiles, true, rules.replace('`audit/audit`', '')), /audit\/audit/);
  assert.throws(() => validateSelection(routes, ['audit/audit', 'engineering/executing-plans']), /audit.*executing-plans/);
  validateSelection(routes, ['audit/audit', 'engineering/data-integrity']);
});

test('read-only audit excludes editing companions and frontend review skips design detail', () => {
  const routes = routingInventory(root, catalog, pluginFiles);
  assert.throws(() => validateSelection(routes, ['engineering/tdd', 'audit/audit']), /audit.*tdd|tdd.*audit/);
  const review = readFileSync(join(root, 'skills/frontend/references/workflow.md'), 'utf8');
  assert.match(review, /workflow\/design\.md/);
  assert.doesNotMatch(review, /### .*motion/);
});

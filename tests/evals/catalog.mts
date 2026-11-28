import type { CaseManifest, Catalog, CoverageRow } from './contracts.mts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

function routerRoots(root: string): [string, string][] {
  const skills = join(root, 'skills');
  const routers = readdirSync(skills, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(skills, entry.name, 'SKILL.md')))
    .map((entry) => [entry.name, join(skills, entry.name)] as [string, string]);
  const vault = join(root, 'features', 'obsidian', 'vault');
  if (existsSync(join(vault, 'SKILL.md'))) routers.push(['vault', vault]);
  return routers;
}

function markdownTargets(text: string) {
  return [...text.matchAll(/\]\(([^\s)]+\.md)(?:#[^)]*)?\)/g)].map((match) => match[1]!);
}

function markdownFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? markdownFiles(path) : entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
  });
}

export function buildInventory(root: string) {
  const inventory = [];
  for (const [name, directory] of routerRoots(root).sort(([a], [b]) => a.localeCompare(b))) {
    const id = `${name}/router`;
    inventory.push({ id, kind: 'router' });
    const skill = readFileSync(join(directory, 'SKILL.md'), 'utf8');
    const routed = new Set([...skill.matchAll(/references\/([^`\s)]+\.md)/g)].map((match) => match[1]!));
    const visited = new Set();
    const queue = markdownFiles(join(directory, 'references'));
    for (const file of queue) {
      const resolved = resolve(file);
      const key = relative(directory, resolved).split(sep).join('/');
      if (visited.has(key) || !key.startsWith('references/') || !existsSync(resolved)) continue;
      visited.add(key);
      const direct = routed.has(key.slice('references/'.length));
      inventory.push({ id: `${name}/${key.slice('references/'.length, -3)}`, kind: direct ? 'reference' : 'resource' });
      for (const target of markdownTargets(readFileSync(resolved, 'utf8'))) {
        queue.push(join(dirname(resolved), target));
      }
    }
  }
  return inventory.sort((a, b) => a.id.localeCompare(b.id));
}

export function validateCatalog(catalog: Catalog, root: string) {
  const errors = [];
  if (catalog?.schemaVersion !== 1 || !Array.isArray(catalog.coverage)) return ['Unsupported catalog schema'];
  const rows = new Map<string, CoverageRow>();
  for (const row of catalog.coverage) {
    if (!row || typeof row.id !== 'string') { errors.push('Coverage row has no ID'); continue; }
    if (rows.has(row.id)) errors.push(`Duplicate coverage ID: ${row.id}`);
    rows.set(row.id, row);
    if (!['router', 'reference', 'resource'].includes(row.kind)) errors.push(`Invalid kind for ${row.id}`);
    if (!['measured', 'unmeasured', 'unsupported'].includes(row.status)) errors.push(`Invalid status for ${row.id}`);
    if (!['supported', 'unsupported', 'unknown'].includes(row.hostSupport?.codex ?? '')) {
      errors.push(`Invalid Codex support status for ${row.id}`);
    }
    if (row.status !== 'measured' && (!row.reason || typeof row.reason !== 'string')) errors.push(`Unmeasured coverage needs a reason: ${row.id}`);
    if (row.status === 'measured' && (!Array.isArray(row.checks) || row.checks.length === 0)) errors.push(`Measured coverage needs named checks: ${row.id}`);
  }
  const expected = new Map(buildInventory(root).map((row) => [row.id, row.kind]));
  for (const [id, kind] of expected) {
    if (!rows.has(id)) errors.push(`Missing coverage ID: ${id}`);
    else if (rows.get(id)?.kind !== kind) errors.push(`Wrong coverage kind for ${id}`);
  }
  for (const id of rows.keys()) if (!expected.has(id)) errors.push(`Unknown coverage ID: ${id}`);
  return errors;
}

export function validateCaseManifest(manifest: CaseManifest, catalog: Catalog) {
  const errors = [];
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.cases)) return ['Unsupported case manifest schema'];
  const ids = new Set();
  for (const item of manifest.cases) {
    if (!item.id || ids.has(item.id)) errors.push(`Missing or duplicate case ID: ${item.id ?? ''}`);
    ids.add(item.id);
    if (!item.prompt || !item.fixtureId) errors.push(`Case needs a prompt and fixture: ${item.id}`);
    if (!item.ownerCoverage || !item.coverageChecks?.[item.ownerCoverage]) errors.push(`Case needs one owning coverage ID: ${item.id}`);
    for (const [coverageId, checks] of Object.entries(item.coverageChecks ?? {})) {
      const row = catalog.coverage.find((entry) => entry.id === coverageId);
      if (!row) errors.push(`Unknown case coverage ID ${coverageId}: ${item.id}`);
      if (!Array.isArray(checks) || !checks.length) errors.push(`Coverage needs named checks ${coverageId}: ${item.id}`);
      for (const check of checks ?? []) {
        if (!row?.checks?.includes(check)) errors.push(`Unregistered check ${check} for ${coverageId}: ${item.id}`);
      }
    }
    for (const expected of item.expectedResources ?? []) {
      const row = catalog.coverage.find((entry) => entry.id === expected.id);
      if (row?.kind !== 'resource') errors.push(`Expected case resource is not a resource: ${expected.id}: ${item.id}`);
      else if (!item.coverageChecks?.[expected.id]?.includes(expected.checkId) || !row.checks?.includes(expected.checkId)) {
        errors.push(`Expected case resource needs its registered named check ${expected.checkId}: ${item.id}`);
      }
    }
    const mapped = new Set(Object.values(item.coverageChecks ?? {}).flat());
    for (const grader of item.grader ?? []) {
      if (!mapped.has(grader.id)) errors.push(`Unmapped grader check ${grader.id}: ${item.id}`);
    }
  }
  return errors;
}

export function validateCoverageMapping(catalog: Catalog, manifests: CaseManifest[], root: string) {
  const errors = [];
  const mapped = new Map<string, Set<string>>();
  for (const manifest of manifests) {
    errors.push(...validateCaseManifest(manifest, catalog));
    for (const item of manifest.cases ?? []) {
      for (const [coverageId, checks] of Object.entries(item.coverageChecks ?? {})) {
        const found = mapped.get(coverageId) ?? new Set();
        for (const check of checks ?? []) found.add(check);
        mapped.set(coverageId, found);
      }
    }
  }
  for (const item of buildInventory(root)) {
    const row = catalog.coverage.find(({ id }) => id === item.id);
    if (!row?.checks?.length) {
      errors.push(`Shipped coverage has no case oracle: ${item.id}`);
      continue;
    }
    for (const check of row.checks) {
      if (!mapped.get(item.id)?.has(check)) errors.push(`Shipped check has no case oracle: ${item.id}: ${check}`);
    }
  }
  return errors;
}

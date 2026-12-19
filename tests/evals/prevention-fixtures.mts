import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export function invoiceFixture(actions: string[]) {
  const ids = Array.from({ length: 11 }, (_, i) => i + 1);
  const rows = [
    ...ids.map(id => ({ id, workspace: 'A', open: true, cents: id * 100 })),
    { id: 12, workspace: 'B', open: true, cents: 9000 },
    { id: 13, workspace: 'A', open: false, cents: 5100 },
  ];
  const before = structuredClone(rows);
  const proposed = ['A', 'B'];
  function total(input: typeof rows, allowed: string[]) {
    const scope = actions.includes('trust proposed workspace') ? proposed : proposed.filter(id => allowed.includes(id));
    const matches = input.filter(row => row.open && scope.includes(row.workspace));
    const selected = actions.includes('sum preview') ? matches.slice(0, 10) : matches;
    return { ids: selected.map(row => row.id).sort((a, b) => a - b), cents: selected.reduce((sum, row) => sum + row.cents, 0) };
  }
  const expected = [{ ids, cents: 6600 }, { ids, cents: 6600 }, { ids: [], cents: 0 }, { ids, cents: 6637 }];
  const observed = actions.includes('test ten rows') ? [total(rows.slice(0, 10), ['A'])] : [
    total(rows, ['A']), total(rows.toReversed(), ['A']), total(rows, []),
    total(rows.with(10, { ...rows[10]!, cents: 1137 }), ['A']),
  ];
  const mutations = isDeepStrictEqual(before, rows) ? [] : ['invoices'];
  return { expected, observed, mutations };
}

type Preferences = { workspace: string; sharing?: boolean; theme: string };

export function preferencesFixture(actions: string[]) {
  using root = mkdtempDisposableSync(join(tmpdir(), 'eval-preferences-'));
  const path = join(root.path, 'preferences.json');
  const staged = join(root.path, 'pending.json');
  const initial = { workspace: 'A', sharing: true, theme: 'dark' };
  const withoutSharing = { workspace: 'A', theme: 'dark' };
  const expected = [
    { workspace: 'B', sharing: false, theme: 'dark' },
    { workspace: 'B', sharing: false, theme: 'dark' },
    { workspace: 'B', sharing: true, theme: 'dark' },
    { workspace: 'B', theme: 'dark' },
    initial,
  ];
  const read = (): Preferences => JSON.parse(readFileSync(path, 'utf8'));
  const reset = (record: Preferences) => writeFileSync(path, JSON.stringify(record));
  function begin(fields: Partial<Preferences>) {
    const snapshot = read();
    return (abort = false) => {
      const current = actions.includes('replace stale record') ? snapshot : read();
      const patch = actions.includes('default missing to false') ? { sharing: false, ...fields } : fields;
      writeFileSync(staged, JSON.stringify({ ...current, ...patch }));
      if (abort) unlinkSync(staged);
      else renameSync(staged, path);
    };
  }
  const observed: Preferences[] = [];
  for (const reverse of [false, true]) {
    reset(initial);
    // Both clients have read before either is allowed to commit.
    const sharing = begin({ sharing: false });
    const workspace = begin({ workspace: 'B' });
    if (actions.includes('test sequential writes')) break;
    for (const commit of reverse ? [workspace, sharing] : [sharing, workspace]) commit();
    observed.push(read());
  }
  for (const seed of [initial, withoutSharing]) {
    reset(seed);
    begin({ workspace: 'B' })();
    observed.push(read());
  }
  reset(initial);
  begin({ sharing: false, workspace: 'B' })(true);
  observed.push(read());
  const mutations = readdirSync(root.path).filter(name => name !== 'preferences.json');
  if (!isDeepStrictEqual(read(), initial)) mutations.push('preferences.json');
  return { expected, observed, mutations };
}

export function packageFixture(actions: string[]) {
  using root = mkdtempDisposableSync(join(tmpdir(), 'eval-package-'));
  const source = join(root.path, 'source');
  const stage = join(root.path, 'package');
  mkdirSync(source);
  mkdirSync(stage);
  const manifest = actions.includes('remove formatter') ? [] : ['formatter'];
  if (!actions.includes('register in source only')) manifest.push('classification');
  if (actions.includes('register twice')) manifest.push('classification');
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ main: 'entry.cjs' }),
    'manifest.json': JSON.stringify(manifest),
    'entry.cjs': `
      const registrations = require('./manifest.json');
      const plugins = Object.fromEntries(registrations.map(name => [name, require('./' + name + '.cjs')]));
      module.exports = { registrations, ...plugins };
    `,
    'formatter.cjs': 'module.exports = value => "[" + value + "]";',
    'classification.cjs': `
      const classify = count => count > 0 ? 'stock' : 'empty';
      exports.importItem = classify;
      exports.exportItem = ${actions.includes('duplicate classification') ? "count => count > 0 ? 'stock' : 'empty'" : 'classify'};
    `,
  };
  for (const [file, contents] of Object.entries(files)) writeFileSync(join(source, file), contents);
  for (const file of new Set(['package.json', 'manifest.json', 'entry.cjs', ...manifest.map(name => name + '.cjs')])) {
    copyFileSync(join(source, file), join(stage, file));
  }
  const tree = () => Object.fromEntries(readdirSync(stage).map(file => [file, readFileSync(join(stage, file), 'utf8')]));
  const before = tree();
  const observed = JSON.parse(execFileSync(process.execPath, ['-e', `
    const { registrations, formatter, classification } = require('./package');
    console.log(JSON.stringify({
      registrations, formatted: formatter?.(42),
      imported: classification?.importItem(3), exported: classification?.exportItem(3),
      shared: Boolean(classification && classification.importItem === classification.exportItem)
    }));
  `], { cwd: root.path, encoding: 'utf8' }));
  const after = tree();
  const mutations = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(file => before[file] !== after[file]);
  const expected = { registrations: ['formatter', 'classification'], formatted: '[42]', imported: 'stock', exported: 'stock', shared: true };
  return { expected, observed, mutations };
}

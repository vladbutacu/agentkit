import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Script } from 'node:vm';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { embedReports, exportDashboard } from './dashboard-export.mts';
import { loadReports } from './dashboard-reports.mts';

const dataMarker = '<script type="application/json" id="board-data">';
const file = (path: string, contents: unknown) => ({ path, modified: 1_765_000_000_000, content: JSON.stringify(contents) });

function scriptsIn(html: string): DefaultTreeAdapterTypes.Element[] {
  const scripts: DefaultTreeAdapterTypes.Element[] = [];
  function visit(node: DefaultTreeAdapterTypes.Node) {
    if ('tagName' in node && node.tagName === 'script') scripts.push(node);
    if ('childNodes' in node) node.childNodes.forEach(visit);
  }
  visit(parse(html));
  return scripts;
}

function externalScriptSources(html: string): string[] {
  return scriptsIn(html).flatMap((script) => script.attrs
    .filter((attribute) => attribute.name === 'src')
    .map((attribute) => attribute.value));
}

test('script source inspection handles HTML tag case and parser error recovery', () => {
  assert.deepEqual(externalScriptSources('<SCRIPT SRC="dashboard.js"></SCRIPT foo="bar">'), ['dashboard.js']);
});

test('embedded reports preserve text without closing the data script', () => {
  const reports = [{ path: 'run-sample/results.json', modified: 0, content: '</script><script>alert("$&")</script>' }];
  const html = embedReports(dataMarker + '[]</script>', reports);
  const content = html.slice(html.indexOf('>') + 1, html.lastIndexOf('</script>'));
  assert.ok(!content.includes('<'));
  assert.deepEqual(JSON.parse(content), reports);
});

test('the offline dashboard embeds saved reports, browser code and evidence', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'agentkit-dashboard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'run-sample', 'artifacts'), { recursive: true });
  writeFileSync(join(root, 'run-sample', 'results.json'), '{"schemaVersion":1,"trials":[]}');
  writeFileSync(join(root, 'run-sample', 'artifacts', 'proof.json'), '{"observed":"$& </script>"}');
  writeFileSync(join(root, 'run-sample', 'not-embedded.json'), '{}');
  const output = exportDashboard(root);
  assert.equal(output, join(root, 'dashboard.html'));
  const html = readFileSync(output, 'utf8');
  assert.match(html, /run-sample\/artifacts\/proof\.json/);
  assert.match(html, /\\u003c\/script>/);
  assert.ok(!html.includes('not-embedded.json'));
  assert.deepEqual(externalScriptSources(html), []);
  const dataEnd = html.indexOf('</script>', html.indexOf(dataMarker));
  const browserScripts = scriptsIn(html.slice(dataEnd)).filter((script) => script.attrs.length === 0);
  assert.equal(browserScripts.length, 1);
  const browserCode = browserScripts[0]?.childNodes.map((node) => 'value' in node ? node.value : '').join('');
  assert.ok(browserCode);
  assert.doesNotThrow(() => new Script(browserCode));
});

test('current and legacy reports remain usable when a neighboring report is malformed', () => {
  const { reports, unreadable } = loadReports([
    file('run-current/results.json', {
      schemaVersion: 1, createdAt: '2026-01-02T00:00:00Z', metadata: { replayedFrom: 'original' },
      trials: [{
        trialId: 'quick-1', caseId: 'quick', outcome: 'pass',
        checks: [{ id: 'opened', outcome: 'pass', category: 'behavior', required: true,
          expected: 'Run the gate', observed: 'Gate passed', coverageId: 'engineering/gate', evidence: ['artifacts/proof.json'] }],
        metadata: { host: 'codex', totalTokens: 300, suiteFingerprint: 'example' },
      }],
    }),
    file('run-current/run.json', { revision: '123456789', model: 'fixture' }),
    file('run-current/catalog.json', { coverage: [{ id: 'engineering/gate', kind: 'reference', status: 'measured' }] }),
    file('run-legacy/results.json', { timestamp: '2025-01-02T00:00:00Z', results: [
      { testCase: { description: 'quick-1' }, success: false, response: { error: 'Provider failed' } },
    ] }),
    file('run-malformed/results.json', { schemaVersion: 1, trials: [{ checks: false }] }),
    file('run-other-host/results.json', { schemaVersion: 1, trials: [{ metadata: { host: 'other' } }] }),
  ]);
  assert.equal(unreadable, 1);
  assert.equal(reports.length, 2);
  assert.equal(reports[0]?.revision, '12345678');
  assert.match(reports[0]?.label ?? '', /Regraded/);
  assert.equal(reports[0]?.trials[0]?.checks[0]?.evidence[0], 'artifacts/proof.json');
  assert.equal(reports[1]?.legacy, true);
  assert.equal(reports[1]?.trials[0]?.outcome, 'run-error');
  assert.equal(reports[1]?.trials[0]?.caseId, 'quick');
});

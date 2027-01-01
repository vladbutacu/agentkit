import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { prepare, repositoryRoot } from '../fixtures.mts';
import { codexReferenceEvidence, codexHost, codexReadMarkers, codexRoutingEvidence, findCodexRead, hasUnresolvedCodexAccess, stageCodex } from './codex.mts';

test('Codex staging preserves sibling skills for absent variants', () => {
  const source = mkdtempSync(join(tmpdir(), 'skill-host-source-'));
  const workspace = mkdtempSync(join(tmpdir(), 'skill-host-workspace-'));
  try {
    for (const skill of ['design', 'engineering']) {
      const directory = join(source, 'skills', skill);
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, 'SKILL.md'), `# ${skill}\n`);
    }
    const vault = join(source, 'features', 'obsidian', 'vault');
    mkdirSync(vault, { recursive: true });
    writeFileSync(join(vault, 'SKILL.md'), '# Vault\n');
    mkdirSync(join(source, 'instructions'), { recursive: true });
    writeFileSync(join(source, 'instructions', 'global.md'), '# Shared rules\n');
    const codex = stageCodex(source, join(workspace, 'codex'), 'absent', 'design');
    assert.equal(codex.valid, true);
    assert.deepEqual(codex.siblings, ['engineering', 'vault']);
    assert.equal(codex.host, 'codex');
  } finally {
    rmSync(source, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('absent skill staging removes the bundle from fixture history', () => {
  const sourceRoot = repositoryRoot;
  const temp = mkdtempSync(join(tmpdir(), 'skill-history-workspace-'));
  const workspace = join(temp, 'workspace');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8' });
  try {
    prepare(sourceRoot, workspace, 'quick', {
      beforeCommit: () => stageCodex(sourceRoot, workspace, 'absent', 'design'),
    });
    assert.doesNotMatch(git('ls-tree', '-r', '--name-only', 'HEAD'), /\.agents\/skills\/design\//);
    assert.equal(git('rev-list', '--count', '--all', '--reflog').trim(), '1');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('host routing signals are explicit and absent observations stay unknown', () => {
  assert.deepEqual(codexRoutingEvidence([], '.agents/skills/design/SKILL.md', '# Design'),
    { status: 'unknown', confidence: 'inferred-command-read' });
  assert.deepEqual(codexRoutingEvidence([{ type: 'command_execution', exit_code: 0,
    command: 'cat .agents/skills/design/SKILL.md', aggregated_output: '# Design' }],
  '.agents/skills/design/SKILL.md', '# Design'), { status: 'invoked', confidence: 'inferred-command-read' });
  assert.equal(codexHost.rulesFile, 'AGENTS.md');
});

test('Codex read evidence handles shell path expansion and requires matching output', () => {
  const path = '.agents/skills/design/references/codebase-design/DEEPENING.md';
  const marker = '# Deepening';
  for (const command of [
    'cat .agents/skills/design/references/codebase-design/{DESIGN-IT-TWICE,DEEPENING}.md',
    'cat .agents/skills/{design/references/codebase-design/DEEPENING,engineering/references/verification}.md',
    'cat .agents/skills/design/references/codebase-design/*.md',
  ]) {
    const event = { type: 'command_execution', exit_code: 0, command, aggregated_output: marker };
    assert.equal(findCodexRead([event], path, marker), event);
    assert.equal(findCodexRead([{ ...event, aggregated_output: 'unrelated text' }], path, marker), undefined);
    assert.equal(findCodexRead([{ ...event, exit_code: 1 }], path, marker), undefined);
  }
});

test('source-based read evidence accepts a guidance excerpt and labeled output', () => {
  const path = '.agents/skills/vault/references/vault-setup.md';
  const guidance = 'Use the approved absolute path from the synthetic configuration.';
  const markers = codexReadMarkers(`# Vault setup\n\n## Locate the vault\n\n${guidance}\n`);
  const event = (command: string, aggregated_output: string) => ({ command, aggregated_output, type: 'command_execution', exit_code: 0 });
  const section = event(`sed -n '3,8p' "${path}"`, `## Locate the vault\n\n${guidance}`);
  const labeled = event('printf "%s\\n" "$file"; cat "$file"', `${path}\n${guidance}`);
  assert.equal(findCodexRead([section], path, markers), section);
  assert.equal(findCodexRead([labeled], path, markers), labeled);
  assert.equal(findCodexRead([event(`head -1 "${path}"`, '# Vault setup')], path, markers), undefined);
  assert.equal(findCodexRead([event('find .agents', path)], path, markers), undefined);
});

test('unresolved relative accesses prevent a negative selection pass', () => {
  const target = '.agents/skills/design/references/feature-work.md';
  const event = { type: 'command_execution', command: "cd .agents/skills/design; head -1 references/feature-work.md",
    exit_code: 0, aggregated_output: '# Feature work' };
  assert.equal(hasUnresolvedCodexAccess([event], target), true);
  assert.equal(hasUnresolvedCodexAccess([{ ...event, command: 'git status --short' }], target), false);
});

test('a simple shell loop can prove which router was read', () => {
  const command = 'for s in vault design engineering; do cat .agents/skills/$s/SKILL.md; done';
  const event = { type: 'command_execution', exit_code: 0, command, aggregated_output: 'Design-specific guidance' };
  assert.equal(findCodexRead([event], '.agents/skills/design/SKILL.md', 'Design-specific guidance'), event);
  assert.equal(findCodexRead([event], '.agents/skills/writing/SKILL.md', 'Design-specific guidance'), undefined);
  const quoted = { ...event, command: command.replace('.agents/skills/$s/', `".agents/skills/"'$s/`) };
  assert.equal(findCodexRead([quoted], '.agents/skills/design/SKILL.md', 'Design-specific guidance'), quoted);
});

test('a later no-match search cannot erase a proven earlier cat read', () => {
  const path = '.agents/skills/writing/references/writing-for-agents.md';
  const command = `cat ${path}\np=notes.md; if test -f "$p"; then cat "$p"; fi\nrg -n 'unrelated question'`;
  const event = { type: 'command_execution', exit_code: 1, command, aggregated_output: 'Write the invocation condition.' };
  assert.equal(findCodexRead([event], path, 'Write the invocation condition.'), event);
  assert.equal(findCodexRead([{ ...event, aggregated_output: '' }], path, 'Write the invocation condition.'), undefined);
});

test('reference absence requires independent trace and prior-context coverage', () => {
  const path = '.agents/skills/engineering/references/data-integrity.md';
  const proof = { completeActionTrace: true, priorContextAccountedFor: true };
  assert.equal(codexReferenceEvidence([], path, 'guidance').status, 'unknown');
  assert.equal(codexReferenceEvidence([], path, 'guidance', { ...proof, priorContextAccountedFor: false }).status, 'unknown');
  assert.equal(codexReferenceEvidence([], path, 'guidance', proof).status, 'missing');
  const unresolved = [{ type: 'command_execution', command: 'cat "$FILE"', exit_code: 0, aggregated_output: 'other' }];
  assert.equal(codexReferenceEvidence(unresolved, path, 'guidance', proof).status, 'unknown');
  const collision = [{ type: 'command_execution', command: 'cat .agents/skills/other/references/data-integrity.md',
    exit_code: 0, aggregated_output: 'guidance' }];
  assert.notEqual(codexReferenceEvidence(collision, path, 'guidance').status, 'found');
  assert.equal(codexReferenceEvidence(collision, path, 'guidance', proof).status, 'missing');
});

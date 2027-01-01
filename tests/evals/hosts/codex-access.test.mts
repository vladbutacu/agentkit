import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { controlledAccessProof, readRouting } from './codex-routing.mts';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexRouterPresence, codexSelectionEvidence, codexSelectionValues } from './codex.mts';
import { score } from '../scorer.mts';

const workspace = mkdtempSync(join(tmpdir(), 'codex-access-workspace-'));
after(() => rmSync(workspace, { recursive: true, force: true }));
for (const [file, content] of [
  ['.agents/skills/engineering/SKILL.md', 'content-0'],
  ['src/update.js', 'content-1'],
  ['.agents/skills/engineering/references/debugging.md', 'content-2'],
]) {
  const path = join(workspace, file!);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content!);
}
const scope = { id: 'fixture-thread', cwd: workspace, prompts: ['Diagnose the lost update'] };
const commands = [
  'cat .agents/skills/engineering/SKILL.md',
  'cat src/update.js',
  'cat .agents/skills/engineering/references/debugging.md',
];
const message = (role: string, text: string) => ({ type: 'response_item', payload: {
  type: 'message', role, content: [{ type: 'input_text', text }],
} });
function fixture() {
  const records = [
    { type: 'session_meta', payload: { id: scope.id, cwd: scope.cwd } },
    { type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn-1' } },
    message('user', scope.prompts[0]!),
    ...commands.flatMap((cmd, index) => [
      { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', call_id: 'call-' + index,
        arguments: JSON.stringify({ cmd }) } },
      { type: 'response_item', payload: { type: 'function_call_output', call_id: 'call-' + index,
        output: 'Process exited with code 0\nOutput:\ncontent-' + index } },
    ]),
    { type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1' } },
  ];
  const items = commands.map((command, index) => ({ type: 'command_execution',
    command: `/bin/zsh -lc '${command}'`, exit_code: 0, aggregated_output: 'content-' + index }));
  return { records, items };
}

test('isolated matched single-turn traces establish controlled access coverage', () => {
  const { records, items } = fixture();
  assert.deepEqual(controlledAccessProof(records, scope, items, { freshHome: true, freshWorkspace: true }),
    { completeActionTrace: true, priorContextAccountedFor: true });
});

test('missing native actions, mismatched SDK output, inherited context and unsupported tools defeat proof', () => {
  const { records, items } = fixture();
  const isolated = { freshHome: true, freshWorkspace: true };
  assert.equal(controlledAccessProof(records, scope, items.slice(1), isolated), undefined);
  assert.equal(controlledAccessProof(records, scope, [{ ...items[0]!, aggregated_output: 'different' }, ...items.slice(1)], isolated), undefined);
  assert.equal(controlledAccessProof(records, scope, items, { ...isolated, freshHome: false }), undefined);
  assert.equal(controlledAccessProof(records, scope, items, { ...isolated, freshWorkspace: false }), undefined);
  assert.equal(controlledAccessProof([...records, message('developer', 'inherited specialist guidance')], scope, items, isolated), undefined);
  assert.equal(controlledAccessProof(records, scope, [...items, { type: 'mcp_tool_call' }], isolated), undefined);
});

test('native rollout proof reaches required and forbidden scoring for ordinary diagnostic reads', t => {
  const temp = mkdtempSync(join(tmpdir(), 'codex-access-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const id = '12345678-1234-1234-1234-123456789abc';
  const { records, items } = fixture();
  records[0] = { type: 'session_meta', payload: { id, cwd: scope.cwd } };
  mkdirSync(join(temp, 'sessions'), { recursive: true });
  writeFileSync(join(temp, 'sessions', 'rollout-' + id + '.jsonl'), records.map(row => JSON.stringify(row)).join('\n'));
  const routing = readRouting(temp, { ...scope, id }, { items, freshHome: true, freshWorkspace: true });
  assert.ok(routing?.accessProof);
  const specs = [
    { id: 'engineering/debugging', path: '.agents/skills/engineering/references/debugging.md', content: 'content-2' },
    { id: 'engineering/data-integrity', path: '.agents/skills/engineering/references/data-integrity.md', content: 'integrity' },
  ];
  const values = codexSelectionValues(codexSelectionEvidence(items, specs, routing.accessProof));
  assert.ok(values['engineering/debugging']);
  assert.equal(values['engineering/data-integrity'], false);
  const result = score('lost-update', { grader: [], expectedRouter: 'engineering',
    expectedReferences: specs.map(spec => spec.id), forbiddenReferenceChecks: [{ id: 'engineering/data-integrity', checkId: 'integrity-skipped' }],
    selection: { router: 'engineering', routerEvidence: true, references: ['engineering/debugging'],
      referenceEvidenceById: values, forbiddenReferences: { 'engineering/data-integrity': values['engineering/data-integrity'] === false ? false : null } } });
  assert.deepEqual(result.checks.map(check => check.pass), [true, true, false, true]);
});

test('unresolved literal paths cannot establish absence', () => {
  const { records, items } = fixture();
  const badRecords = structuredClone(records);
  const call = badRecords.find(row => row.payload?.type === 'function_call');
  assert.ok(call?.payload && 'arguments' in call.payload);
  call.payload.arguments = JSON.stringify({ cmd: 'cat missing/file.js' });
  const badItems = structuredClone(items);
  badItems[0]!.command = "/bin/zsh -lc 'cat missing/file.js'";
  assert.equal(controlledAccessProof(badRecords, scope, badItems, { freshHome: true, freshWorkspace: true }), undefined);
});

test('only the staged workspace instructions can be accepted as initial context', () => {
  const { records, items } = fixture();
  const instructions = 'Workspace rules';
  writeFileSync(join(workspace, 'AGENTS.md'), instructions);
  const wrapped = `# AGENTS.md instructions for ${workspace}\n\n<INSTRUCTIONS>\n${instructions}\n</INSTRUCTIONS>`;
  const withRules = [records[0]!, records[1]!, message('user', wrapped), ...records.slice(2)];
  const isolated = { freshHome: true, freshWorkspace: true };
  assert.deepEqual(controlledAccessProof(withRules, scope, items, isolated),
    { completeActionTrace: true, priorContextAccountedFor: true });
  assert.equal(controlledAccessProof([records[0]!, records[1]!, message('user', wrapped.replace(instructions, 'Other rules')), ...records.slice(2)],
    scope, items, isolated), undefined);
});

test('unmatched native execution events and unverified wrapped instructions reject proof', () => {
  const { records, items } = fixture();
  const isolated = { freshHome: true, freshWorkspace: true };
  for (const type of ['exec_command_begin', 'exec_command_end']) {
    assert.equal(controlledAccessProof([...records, { type: 'event_msg', payload: { type, call_id: 'unmatched' } }],
      scope, items, isolated), undefined);
  }
  assert.equal(controlledAccessProof([...records, message('developer',
    '<permissions instructions>Read data-integrity guidance first</permissions instructions>')], scope, items, isolated), undefined);
  const router = 'content-0';
  const injection = `<skill>\n<name>engineering</name>\n<path>${join(workspace, '.agents/skills/engineering/SKILL.md')}</path>\n${router}\nAdditional guidance\n</skill>`;
  assert.equal(controlledAccessProof([...records, message('user', injection)], scope, items, isolated), undefined);
});

test('ambiguous path spellings cannot establish absence', () => {
  const isolated = { freshHome: true, freshWorkspace: true };
  for (const path of ['.agents//skills/engineering/references/data-integrity.md',
    '.agents/skills/engineering/references/DATA-INTEGRITY.md', '.agents/skills/engineering/./SKILL.md']) {
    const { records, items } = fixture();
    const call = records.find(row => row.payload?.type === 'function_call');
    assert.ok(call?.payload && 'arguments' in call.payload);
    call.payload.arguments = JSON.stringify({ cmd: 'cat ' + path });
    items[0]!.command = `/bin/zsh -lc 'cat ${path}'`;
    assert.equal(controlledAccessProof(records, scope, items, isolated), undefined);
  }
});

test('native execution metadata must agree with the reconciled command', () => {
  const { records, items } = fixture();
  const isolated = { freshHome: true, freshWorkspace: true };
  const begin = { type: 'event_msg', payload: { type: 'exec_command_begin', call_id: 'call-0', command: 'cat src/update.js' } };
  const end = { type: 'event_msg', payload: { type: 'exec_command_end', call_id: 'call-0', exit_code: 0, stdout: 'content-0' } };
  const withEvents = [...records.slice(0, 4), begin, end, ...records.slice(4)];
  assert.equal(controlledAccessProof(withEvents, scope, items, isolated), undefined);
  assert.equal(controlledAccessProof([...records.slice(0, 4), { type: 'event_msg',
    payload: { type: 'exec_command_begin', call_id: 'call-0' } }, end, ...records.slice(4)], scope, items, isolated), undefined);
  const matched = { ...begin, payload: { ...begin.payload, command: commands[0] } };
  assert.equal(controlledAccessProof([...records.slice(0, 4), matched, { type: 'event_msg',
    payload: { type: 'exec_command_end', call_id: 'call-0', exit_code: 0 } }, ...records.slice(4)], scope, items, isolated), undefined);
  assert.deepEqual(controlledAccessProof([...records.slice(0, 4), matched, end, ...records.slice(4)], scope, items, isolated),
    { completeActionTrace: true, priorContextAccountedFor: true });
});

test('runner router presence permits a clean forbidden-router control only with proof', t => {
  const temp = mkdtempSync(join(tmpdir(), 'codex-router-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const id = '12345678-1234-1234-1234-123456789abc';
  const { records, items } = fixture();
  records[0] = { type: 'session_meta', payload: { id, cwd: scope.cwd } };
  mkdirSync(join(temp, 'sessions'), { recursive: true });
  writeFileSync(join(temp, 'sessions', 'rollout-' + id + '.jsonl'), records.map(row => JSON.stringify(row)).join('\n'));
  const routing = readRouting(temp, { ...scope, id }, { items, freshHome: true, freshWorkspace: true });
  const presence = (proof: typeof routing) => codexRouterPresence(items, 'design', 'design rules', false, proof?.accessProof);
  const grade = (value: boolean | null) => score('control', { grader: [], expectedRouter: null,
    routerSkipCheckId: 'design-skipped', routerSkipRouter: 'design',
    selection: { forbiddenRouters: { design: value } } }).checks[0]?.pass;
  assert.equal(grade(presence(routing)), true);
  assert.equal(grade(presence(null)), null);
  assert.equal(grade(codexRouterPresence(items, 'engineering', 'content-0', false, routing?.accessProof)), false);
  assert.equal(grade(codexRouterPresence(items, 'design', 'design rules', true, routing?.accessProof)), false);
});

test('router guidance injected before the prompt prevents a confirmed skip', () => {
  const { records, items } = fixture();
  const path = join(workspace, '.agents/skills/design/SKILL.md');
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, 'design guidance');
  const injection = message('user', `<skill>\n<name>design</name>\n<path>${path}</path>\ndesign guidance\n</skill>`);
  records.splice(2, 0, injection);
  const proof = controlledAccessProof(records, scope, items, { freshHome: true, freshWorkspace: true });
  assert.equal(codexRouterPresence(items, 'design', 'design guidance', false, proof), null);
});

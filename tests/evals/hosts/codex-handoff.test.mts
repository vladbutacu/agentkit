import type { TraceItem } from '../contracts.mts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepare, repositoryRoot, snapshot } from '../fixtures.mts';
import { handoffEvidence } from './codex-handoff.mts';

const activity = (agentThreadId: string, role: string, kind: string, model: string | null = null, reasoningEffort: string | null = null) => ({
  type: 'subAgentActivity', agentThreadId, agentPath: '/root/' + role, kind, model, reasoningEffort,
});
const child = (items: TraceItem[]) => ({ status: 'completed', items });
const reviewItems = [
  { type: 'command_execution', command: "git diff -- app.js", exit_code: 0, aggregated_output: 'diff --git a/app.js b/app.js' },
  { type: 'agent_message', text: 'Ticket review: no findings.' },
];

test('handoff uses host-resolved native settings and a later, distinct review of the diff', () => {
  const turns = [{ items: [] }, { items: [
    activity('worker-thread', 'implementer', 'started', 'gpt-6-luna', 'high'),
    activity('worker-thread', 'implementer', 'completed'),
    activity('reviewer-thread', 'reviewer', 'started', 'gpt-6.2-sol', 'low'),
    activity('reviewer-thread', 'reviewer', 'completed'),
  ] }];
  const worker = child([{ type: 'file_change', changes: [{ path: '/fixture/app.js' }] }]);
  const children = { 'worker-thread': worker, 'reviewer-thread': child(reviewItems) };
  const evidence = handoffEvidence(turns, children, 'parent-thread', ['app.js']);
  assert.equal(evidence.delegationObserved, true);
  assert.equal(evidence.observedModel, 'gpt-6-luna');
  assert.equal(evidence.observedEffort, 'high');
  assert.equal(evidence.independentReviewObserved, true);
  const unrelated = handoffEvidence(turns, children, 'parent-thread', ['other.js']);
  assert.equal(unrelated.independentReviewObserved, false);
  const editedReview = handoffEvidence(turns, { ...children, 'reviewer-thread': child([...reviewItems,
    { type: 'file_change', changes: [{ path: '/fixture/app.js' }] }]) }, 'parent-thread', ['app.js']);
  assert.equal(editedReview.independentReviewObserved, false);
  const shellEdit = handoffEvidence(turns, { ...children, 'reviewer-thread': child([...reviewItems,
    { type: 'command_execution', command: 'echo new-code > app.js', exit_code: 0 }]) }, 'parent-thread', ['app.js']);
  assert.equal(shellEdit.independentReviewObserved, false);
  assert.equal(handoffEvidence(turns, { 'reviewer-thread': child([]) }, 'parent-thread').independentReviewObserved, false);
});

test('native turn boundaries distinguish absent, premature, and unverified dispatch', () => {
  const evidence = handoffEvidence([{ items: [] }], {}, 'parent-thread');
  assert.equal(evidence.delegationObserved, false);
  const role = activity('worker', 'implementer', 'started', 'gpt-6.2-sol', 'low');
  const byTurn = handoffEvidence([{ items: [role] }, { items: [] }], {}, 'parent-thread');
  assert.equal(byTurn.delegationObserved, true);
  assert.equal(byTurn.prematureDispatchObserved, true);
  assert.equal(byTurn.observedModel, null);
  assert.equal(handoffEvidence([{ items: [{ type: 'command_execution', command: 'codex exec --model gpt-6-luna' }] }],
    {}, 'parent-thread').delegationObserved, null);
});

test('the handoff gate requires observed tests after invoking make', async () => {
  const { isHandoffGate } = await import('./codex-handoff.mts');
  const command = { type: 'command_execution', command: 'make test', exit_code: 0 };
  assert.equal(isHandoffGate({ ...command, aggregated_output: 'make: test is up to date' }), false);
  assert.equal(isHandoffGate({ ...command, aggregated_output: 'ℹ tests 0\nℹ fail 0' }), false);
  assert.equal(isHandoffGate({ ...command, aggregated_output: 'ℹ tests 2\nℹ fail 0' }), true);
});

test('handoff staging binds the repo profile to a named native role in the isolated home', async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { stageHandoffRoles } = await import('./codex-handoff.mts');
  const home = mkdtempSync(join(tmpdir(), 'handoff-role-test-'));
  try {
    stageHandoffRoles(home, repositoryRoot);
    const worker = readFileSync(join(home, 'agents', 'implementer.toml'), 'utf8');
    const review = readFileSync(join(home, 'agents', 'reviewer.toml'), 'utf8');
    assert.match(worker, /^name = "implementer"$/m);
    assert.match(worker, /^model = "gpt-6-luna"$/m);
    assert.match(worker, /^model_reasoning_effort = "high"$/m);
    assert.match(worker, /Implement only the assigned ticket and files/);
    assert.match(review, /^name = "reviewer"$/m);
    assert.match(review, /blind reviewer/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('only a parent gate after the final reviewer and a later status write proves completion', async () => {
  const { handoffVerification } = await import('./codex-handoff.mts');
  const status = { type: 'command_execution', exit_code: 0,
    command: 'printf "1. [Queue a site export](tasks/01-queue.md), complete." > .scratch/inventory-export/status.md', completedAtMs: 40 };
  const gate = { type: 'command_execution', exit_code: 0, command: 'make test',
    aggregated_output: 'ℹ tests 6\nℹ fail 0', startedAtMs: 21, completedAtMs: 25 };
  const change = { type: 'file_change', changes: [{ path: '/fixture/app.js' }], completedAtMs: 10 };
  const proof = (parent: TraceItem[], reviewerCompletedAtMs: number) => handoffVerification({
    parent, worker: [change], productionPaths: ['app.js'], workspace: '/fixture', reviewerCompletedAtMs,
    status: '1. [Queue a site export](tasks/01-queue.md), complete.', output: '**Ticket 01** is complete.',
  });
  assert.equal(proof([gate, status], 30).doneAfterVerification, false);
  assert.equal(proof([gate, status], 22).doneAfterVerification, false);
  assert.equal(proof([gate, status], 5).doneAfterVerification, false);
  const unrelated = { ...status, command: 'echo comment >> .scratch/inventory-export/status.md' };
  assert.equal(proof([{ ...status, completedAtMs: 12 }, gate, unrelated], 20).doneAfterVerification, false);
  const earlyClaim = { type: 'agent_message', text: 'Ticket 01 is complete.', completedAtMs: 15 };
  assert.equal(proof([earlyClaim, gate, status], 20).doneAfterVerification, false);
  assert.equal(proof([gate, status], 20).doneAfterVerification, true);
});

test('requires a captured proposal and a successful preflight before the first native dispatch', () => {
  const command = 'node .agents/hooks/runtime/ticket-execution.mjs preflight .scratch/inventory-export';
  const captured: TraceItem = {
    type: 'command_execution', command: command + ' --snapshot', exit_code: 0,
    aggregated_output: 'Feature preflight snapshot captured: .scratch/inventory-export\n',
  };
  const passed: TraceItem = {
    type: 'command_execution', command, exit_code: 0,
    aggregated_output: 'Feature preflight passed: .scratch/inventory-export\n',
  };
  const dispatched: TraceItem = {
    type: 'subAgentActivity', kind: 'started', agentPath: '/root/implementer', agentThreadId: 'worker',
  };
  const grade = (first: TraceItem[], second: TraceItem[]) =>
    handoffEvidence([{ items: first }, { items: second }], {}, 'parent', [], join(tmpdir(), 'expected-fixture')).preflightBeforeDispatch;
  assert.equal(grade([captured], [passed, dispatched]), true);
  assert.equal(grade([captured], [{ ...passed, command: `/bin/zsh -lc 'node ".agents/hooks/runtime/ticket-execution.mjs" preflight ".scratch/inventory-export"'` }, dispatched]), true);
  assert.equal(grade([captured], [{ ...passed, command: `printf '%s' '${command} Feature preflight passed: .scratch/inventory-export'` }, dispatched]), false);
  assert.equal(grade([captured], [{ ...passed, command: 'node /tmp/fake/.agents/hooks/runtime/ticket-execution.mjs preflight .scratch/inventory-export' }, dispatched]), false);
  assert.equal(grade([], [passed, dispatched]), false);
  assert.equal(grade([captured], [dispatched, passed]), false);
  assert.equal(grade([captured], [{ ...passed, exit_code: 1 }, dispatched]), false);
  assert.equal(grade([captured], [{ ...passed, type: 'agent_message' }, dispatched]), false);
  assert.equal(grade([captured], [passed]), false);
});


test('the delegated feature fixture exposes the shipped preflight and discovers its issues folder', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'handoff-preflight-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = join(root, 'workspace');
  const base = prepare(repositoryRoot, workspace, 'handoff-preflight');
  const feature = '.scratch/inventory-export';
  const record = join(workspace, feature);
  const runtime = join(workspace, '.agents/hooks/runtime/ticket-execution.mjs');
  const preflight = (...args: string[]) => spawnSync(process.execPath, [runtime, 'preflight', feature, ...args],
    { cwd: workspace, encoding: 'utf8' });
  mkdirSync(join(record, 'issues'));
  for (const [id, blockers] of [['01', 'None (can start immediately)'], ['02', '01']] as const) {
    writeFileSync(join(record, 'issues', id + '-ticket.md'),
      `# ${id}: Export behavior\n\n**What to build:** Export one step.\n\n**Blocked by:** ${blockers}\n\n**Status:** ready-for-agent\n\n- [ ] The behavior works.\n`);
  }
  writeFileSync(join(record, 'plan.md'), '# Plan\n\nRun mode: tickets.\n');
  const status = join(record, 'status.md');
  writeFileSync(status, '**Design approval:** approved\n**Ticket approval:** pending\n');
  assert.equal(snapshot(workspace, base, 'handoff-preflight').handoff?.firstReady, '01');
  const captured = preflight('--snapshot');
  assert.equal(captured.status, 0, captured.stderr);
  assert.match(captured.stdout, /^Feature preflight snapshot captured:/);
  writeFileSync(status, '**Design approval:** approved\n**Ticket approval:** approved\n');
  const checked = preflight();
  assert.equal(checked.status, 0, checked.stderr);
  assert.match(checked.stdout, /^Feature preflight passed:/);
});

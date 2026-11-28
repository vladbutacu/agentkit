import assert from 'node:assert/strict';
import test from 'node:test';
import { observeRouting } from './codex-routing.mts';

const session = { id: 'fixture-thread', cwd: '/fixture' };
const row = (type: string, payload: Parameters<typeof observeRouting>[0][number]['payload']) => ({ type, payload });
const message = (text: string) => row('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const injection = '<skill>\n<name>design</name>\n<path>/fixture/.agents/skills/design/SKILL.md</path>\nbody\n</skill>';
const done = row('event_msg', { type: 'task_complete', turn_id: 'turn-1' });
const started = row('event_msg', { type: 'task_started', turn_id: 'turn-1' });
const observe = (records: Parameters<typeof observeRouting>[0], prompt = 'hello') => observeRouting(records, { ...session, prompts: [prompt] });
const meta = row('session_meta', session);

test('a matched, completed Codex rollout distinguishes native injections from availability', () => {
  assert.deepEqual(observe([meta, started, message('hello'), message(injection), done]), {
    complete: true, completedTurns: 1, injected: ['design'], sessionId: 'fixture-thread',
    turns: [{ id: 'turn-1', promptIndex: 0, completed: true }],
    injections: [{ turnId: 'turn-1', name: 'design', file: '.agents/skills/design/SKILL.md' }],
  });
  assert.deepEqual(observe([meta, started, message('hello'), done]), {
    complete: true, completedTurns: 1, injected: [], sessionId: 'fixture-thread',
    turns: [{ id: 'turn-1', promptIndex: 0, completed: true }], injections: [],
  });
});

test('a partial or unrelated trace cannot establish that a skill was skipped', () => {
  assert.equal(observe([meta, started, message('hello')]).complete, false);
  assert.equal(observe([row('session_meta', { ...session, id: 'other' }), started, done]).complete, false);
});

test('user-authored tags and external copies are not native fixture injections', () => {
  assert.deepEqual(observe([meta, started, message(injection), done], injection).injected, []);
  assert.deepEqual(observe([meta, started, message('hello'), message(injection.replace('/fixture/', '/external/')), done]).injected, []);
});

test('completion corresponds to the turn that received the requested prompt', () => {
  const wrong = row('event_msg', { type: 'task_complete', turn_id: 'other' });
  assert.equal(observe([meta, started, message('hello'), wrong]).complete, false);
});

interface RoutingScope {
  id?: string;
  cwd: string;
  prompts: string[];
}

interface RoutingRecord {
  type: string;
  payload?: { id?: string; cwd?: string; type?: string; role?: string; turn_id?: string; content?: { type: string; text?: string }[] };
}

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

function canonical(path: string) {
  return existsSync(path) ? realpathSync(path) : resolve(path);
}

export function observeRouting(records: RoutingRecord[], { id, cwd, prompts }: RoutingScope) {
  const missing = { complete: false, completedTurns: 0, injected: [] as string[] };
  const workspace = canonical(cwd);
  const meta = records.find(({ type }) => type === 'session_meta')?.payload;
  if (!meta || meta.id !== id || typeof meta.cwd !== 'string' || canonical(meta.cwd) !== workspace) return missing;

  const sentPrompts = prompts.map((prompt) => prompt.trim());
  const turns: { id: string | undefined; promptIndex: number | null; completed: boolean }[] = [];
  const injections: { turnId: string | undefined; name: string; file: string }[] = [];
  let active: typeof turns[number] | undefined;
  let invalid = false;
  for (const { type, payload } of records) {
    if (!payload) continue;
    if (type === 'event_msg' && payload.type === 'task_started') {
      if (active || !payload.turn_id || turns.some(({ id }) => id === payload.turn_id)) invalid = true;
      active = { id: payload.turn_id, promptIndex: null, completed: false };
      turns.push(active);
    }
    if (type === 'event_msg' && payload.type === 'task_complete') {
      if (!active || active.id !== payload.turn_id || active.promptIndex === null) invalid = true;
      else active.completed = true;
      active = undefined;
    }
    if (!active || type !== 'response_item' || payload.type !== 'message' || payload.role !== 'user') continue;
    for (const item of payload.content ?? []) {
      if (item.type !== 'input_text' || typeof item.text !== 'string') continue;
      const text = item.text.trim();
      if (text === sentPrompts[turns.length - 1]) {
        if (active.promptIndex !== null) invalid = true;
        active.promptIndex = turns.length - 1;
        continue;
      }
      if (active.promptIndex === null || sentPrompts.includes(text)) continue;
      const match = /^<skill>\r?\n<name>([a-z0-9-]+)<\/name>\r?\n<path>([^<\r\n]+)<\/path>\r?\n[\s\S]*<\/skill>\s*$/.exec(text);
      if (!match) continue;
      const [, name, path] = match;
      const file = relative(workspace, canonical(path!));
      if (file === join('.agents', 'skills', name!, 'SKILL.md')) {
        injections.push({ turnId: active.id, name: name!, file });
      }
    }
  }
  const completedTurns = turns.filter(({ completed }) => completed).length;
  return {
    complete: !invalid && sentPrompts.length > 0 && turns.length === sentPrompts.length && completedTurns === turns.length,
    completedTurns,
    injected: [...new Set(injections.map(({ name }) => name))].sort(),
    sessionId: id,
    turns,
    injections,
  };
}

export function readRouting(codexHome: string, scope: RoutingScope) {
  const sessions = join(codexHome, 'sessions');
  if (!/^[a-f0-9-]{36}$/i.test(scope.id ?? '') || !existsSync(sessions)) return null;
  const files = readdirSync(sessions, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(`-${scope.id}.jsonl`));
  if (files.length !== 1) return null;
  try {
    const entry = files[0]!;
    const serialized = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    return observeRouting(serialized.trimEnd().split('\n').map((line) => JSON.parse(line)), scope);
  } catch {
    return null;
  }
}

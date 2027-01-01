interface RoutingScope {
  id?: string;
  cwd: string;
  prompts: string[];
}

interface RoutingRecord {
  type: string;
  payload?: { id?: string; cwd?: string; type?: string; role?: string; turn_id?: string; content?: { type: string; text?: string }[]; [key: string]: unknown };
}

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { TraceItem } from '../contracts.mts';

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

// The SDK and native rollout must independently account for the same actions.
export function controlledAccessProof(records: RoutingRecord[], scope: RoutingScope, items: TraceItem[],
  isolation: { freshHome: boolean; freshWorkspace: boolean }) {
  const routing = observeRouting(records, scope);
  if (!isolation.freshHome || !isolation.freshWorkspace || !routing.complete || scope.prompts.length !== 1) return undefined;
  const meta = records.find(row => row.type === 'session_meta')?.payload as Record<string, unknown> | undefined;
  if (records.filter(row => row.type === 'session_meta').length !== 1) return undefined;
  if (!meta || meta.parent_thread_id || meta.forked_from_id || meta.parent_session_id ||
      (meta.source !== undefined && !['cli', 'exec', 'vscode'].includes(String(meta.source)))) return undefined;

  const calls: { id: string; command: string }[] = [];
  const outputs = new Map<string, string>();
  const executions: { type: string; id: string; data: Record<string, unknown> }[] = [];
  let prompts = 0;
  let starts = 0;
  let ends = 0;
  for (const { type, payload } of records) {
    if (!payload) return undefined;
    const data = payload as Record<string, unknown>;
    if (type === 'session_meta') continue;
    if (type === 'turn_context') {
      if (data.parent_thread_id || data.forked_from_id || data.developer_instructions || data.user_instructions) return undefined;
      continue;
    }
    if (type === 'event_msg') {
      if (data.type === 'task_started') starts++;
      else if (data.type === 'task_complete') ends++;
      else if (!['token_count', 'agent_message', 'agent_reasoning', 'user_message', 'exec_command_begin', 'exec_command_end'].includes(String(data.type))) return undefined;
      if (data.type === 'user_message' && data.message !== scope.prompts[0]) return undefined;
      if (data.type === 'exec_command_begin' || data.type === 'exec_command_end') {
        if (typeof data.call_id !== 'string') return undefined;
        if (data.type === 'exec_command_begin' && typeof data.command !== 'string') return undefined;
        if (data.type === 'exec_command_end' && (typeof data.exit_code !== 'number' ||
            (typeof data.stdout !== 'string' && typeof data.aggregated_output !== 'string'))) return undefined;
        executions.push({ type: data.type, id: data.call_id, data });
      }
      continue;
    }
    if (type !== 'response_item') return undefined;
    if (data.type === 'reasoning') continue;
    if (data.type === 'message') {
      const content = payload.content ?? [];
      if (payload.role === 'assistant') continue;
      if (payload.role === 'developer') return undefined;
      if (payload.role !== 'user' || ends) return undefined;
      for (const item of content) {
        const text = item.text?.trim();
        if (item.type !== 'input_text' || !text) return undefined;
        if (text === scope.prompts[0]!.trim()) { prompts++; continue; }
        const agents = join(scope.cwd, 'AGENTS.md');
        if (existsSync(agents)) {
          const rules = readFileSync(agents, 'utf8').trim();
          const headings = [scope.cwd, canonical(scope.cwd)];
          if (headings.some(cwd => text === `# AGENTS.md instructions for ${cwd}\n\n<INSTRUCTIONS>\n${rules}\n</INSTRUCTIONS>`)) continue;
        }
        // Native router injection is accounted for only when it matches the staged router.
        const match = /^<skill>\r?\n<name>([a-z0-9-]+)<\/name>\r?\n<path>([^<\r\n]+)<\/path>\r?\n([\s\S]*)<\/skill>$/.exec(text);
        if (!match || prompts !== 1) return undefined;
        const path = resolve(match[2]!);
        if (relative(canonical(scope.cwd), canonical(path)) !== join('.agents', 'skills', match[1]!, 'SKILL.md') ||
            !existsSync(path)) return undefined;
        const content = readFileSync(path, 'utf8').trim();
        const body = content.replace(/^---[\s\S]*?---\s*/, '').trim();
        if (!body || match[3]!.trim() !== body) return undefined;
      }
      continue;
    }
    if (data.type === 'function_call') {
      if (data.name !== 'exec_command' || typeof data.call_id !== 'string' || typeof data.arguments !== 'string') return undefined;
      let args: Record<string, unknown>;
      try { args = JSON.parse(data.arguments); } catch { return undefined; }
      if (!args || typeof args.cmd !== 'string' || Object.keys(args).some(key => !['cmd', 'yield_time_ms', 'max_output_tokens'].includes(key))) return undefined;
      if (!literalCat(args.cmd)) return undefined;
      const file = args.cmd.trim().split(/\s+/)[1]!;
      const absolute = resolve(canonical(scope.cwd), file);
      try {
        let directory = canonical(scope.cwd);
        for (const segment of file.split('/')) {
          if (!readdirSync(directory).includes(segment)) return undefined;
          directory = join(directory, segment);
        }
        if (realpathSync(absolute) !== absolute || !statSync(absolute).isFile()) return undefined;
      } catch { return undefined; }
      if (calls.some(call => call.id === data.call_id)) return undefined;
      calls.push({ id: data.call_id, command: args.cmd });
    } else if (data.type === 'function_call_output') {
      if (typeof data.call_id !== 'string' || typeof data.output !== 'string' ||
          !calls.some(call => call.id === data.call_id) || outputs.has(data.call_id)) return undefined;
      outputs.set(data.call_id, data.output);
    } else return undefined;
  }
  if (prompts !== 1 || starts !== 1 || ends !== 1 || calls.length !== outputs.size) return undefined;
  for (const id of new Set(executions.map(event => event.id))) {
    const pair = executions.filter(event => event.id === id);
    if (!calls.some(call => call.id === id) || pair.length !== 2 ||
        pair[0]?.type !== 'exec_command_begin' || pair[1]?.type !== 'exec_command_end') return undefined;
  }
  const sdk = items.filter(item => item.type === 'command_execution');
  if (items.some(item => !['command_execution', 'agent_message', 'reasoning'].includes(item.type)) || sdk.length !== calls.length) return undefined;
  for (const [index, call] of calls.entries()) {
    const item = sdk[index]!;
    const command = unwrapCodexCommand(item.command ?? '');
    const output = outputs.get(call.id)!;
    for (const { data } of executions.filter(event => event.id === call.id)) {
      if (data.command !== undefined && (typeof data.command !== 'string' || unwrapCodexCommand(data.command) !== call.command)) return undefined;
      if (data.exit_code !== undefined && data.exit_code !== item.exit_code) return undefined;
      for (const key of ['stdout', 'aggregated_output']) {
        if (data[key] !== undefined && data[key] !== item.aggregated_output) return undefined;
      }
    }
    if (command !== call.command || item.exit_code !== 0 || !item.aggregated_output ||
        !/Process exited with code 0\b/.test(output) || !output.includes(item.aggregated_output)) return undefined;
  }
  return { completeActionTrace: true, priorContextAccountedFor: true };
}

export function unwrapCodexCommand(command: string) {
  return command.replace(/^\/(?:bin\/|usr\/bin\/)(?:zsh|bash|sh) -lc '([^']*)'$/, '$1');
}

export function literalCat(command: string) {
  const match = /^cat\s+([a-zA-Z0-9_./-]+)\s*$/.exec(command);
  return Boolean(match && !match[1]!.includes('//') && !match[1]!.startsWith('/') && !match[1]!.split('/').includes('..') &&
    !match[1]!.split('/').includes('.'));
}

export function readRouting(codexHome: string, scope: RoutingScope, access?: { items: TraceItem[]; freshHome: boolean; freshWorkspace: boolean }) {
  const sessions = join(codexHome, 'sessions');
  if (!/^[a-f0-9-]{36}$/i.test(scope.id ?? '') || !existsSync(sessions)) return null;
  const files = readdirSync(sessions, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(`-${scope.id}.jsonl`));
  if (files.length !== 1) return null;
  try {
    const entry = files[0]!;
    const serialized = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    const records: RoutingRecord[] = serialized.trimEnd().split('\n').map((line) => JSON.parse(line));
    const routing = observeRouting(records, scope);
    return { ...routing, accessProof: access ? controlledAccessProof(records, scope, access.items, access) : undefined };
  } catch {
    return null;
  }
}

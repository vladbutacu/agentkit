import { readFile } from 'node:fs/promises';
import { isEngineeringMode, modeContext } from '../engineering/mode-policy.mts';
import { errorText } from '../runtime/value.mts';

const keyFor = (sessionID: string) => `engineering-mode/${sessionID}`;

type Pending<T> = T | Promise<T>;
type SystemEvent = { sessionID: string; system: { type: "text"; text: string }[] };
type Command = {
  name: string;
  description: string;
  execute(input: { sessionID: string; prompt: { text?: string } }): Promise<void>;
};

interface OpenCodeContext {
  storage: { get(key: string): Pending<unknown>; set(key: string, value: string): Pending<void> };
  session: {
    get(input: { sessionID: string }): Pending<{ parentID?: string | null } | undefined>;
    hook(name: "context" | "compaction", apply: (event: SystemEvent) => Promise<void>): Pending<void>;
  };
  command: { transform(edit: (editor: { add(command: Command): Pending<void> }) => Pending<void>): Pending<void> };
  event?: { subscribe(options: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<unknown> };
}

type Payload = Record<string, unknown>;
type Record_ = (host: 'opencode', payload: Payload) => void;
type Session = { knownRoot?: boolean; parentID?: string; cwd?: string; turn?: string; inferred?: boolean; ended?: boolean };

const eventTypes = [
  'session.created', 'session.deleted', 'session.archived', 'session.skill.activated',
  'session.execution.started', 'session.execution.succeeded', 'session.execution.failed', 'session.execution.interrupted',
  'session.tool.input.started', 'session.tool.called', 'session.tool.success', 'session.tool.failed',
] as const;

const object = (value: unknown): Payload | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Payload : undefined;
const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;

/**
 * Turns OpenCode's event stream into the hook payloads Agentkit's Analytics recorder reads.
 * Only ids, tool names, tool input paths and timings are passed on: never prompts or tool output.
 * Analytics is observational, so every failure here is swallowed.
 */
function analytics(subscribe: ((signal: AbortSignal) => AsyncIterable<unknown>) | undefined) {
  // Loaded on demand so a partial install without the recorder still leaves OpenCode working.
  let recordHook: Record_ | undefined;
  // A missing recorder cannot be simulated in-process: the import resolves relative to this file.
  /* node:coverage ignore next */
  const ready = import('../telemetry/record.mts').then(module => { recordHook = module.recordHook as Record_; }, () => undefined);
  const sessions = new Map<string, Session>();
  const tools = new Map<string, { name?: string; input?: unknown; at?: number }>();
  const rootOf = (id: string) => {
    for (let current = id, hops = 0; hops < 16; hops++) {
      const parent = sessions.get(current)?.parentID;
      if (!parent) return current;
      current = parent;
    }
    return id;
  };
  const send = (id: string, payload: Payload) => {
    try {
      const root = rootOf(id);
      const info = sessions.get(root);
      recordHook?.('opencode', { session_id: root, ...(info?.cwd ? { cwd: info.cwd } : {}), ...(root === id ? (info?.knownRoot ? { actor_role: "parent" } : {}) : { agent_id: id }),
        turn_id: info?.turn, inferred_turn: info?.inferred, ...payload });
    } catch {
      // OpenCode keeps control when recording fails.
    }
  };
  const open = (id: string, parentID?: string, cwd?: string, created = false) => {
    if (sessions.has(id)) return sessions.get(id)!;
    if (sessions.size > 1000) sessions.clear();
    const info: Session = { ...(created && !parentID ? { knownRoot: true } : {}), ...(parentID ? { parentID } : {}), ...(cwd ? { cwd } : {}) };
    sessions.set(id, info);
    send(id, parentID ? { hook_event_name: 'SubagentStart' } : { hook_event_name: 'SessionStart' });
    return info;
  };
  const close = (id: string, status?: string) => {
    const info = sessions.get(id);
    if (!info || info.ended) return;
    info.ended = true;
    send(id, info.parentID ? { hook_event_name: 'SubagentStop', ...(status ? { status } : { status: 'completed' }) } : { hook_event_name: 'SessionEnd' });
  };

  function handle(value: unknown) {
    const event = object(value);
    const data = object(event?.data);
    const id = text(data?.sessionID);
    const type = text(event?.type);
    if (!event || !data || !id || !type) return;
    const created = typeof event.created === 'number' ? event.created : undefined;
    const call = text(data.id);
    const toolKey = `${id}:${call}`;
    switch (type) {
      case 'session.created':
        open(id, text(data.parentID), text(object(data.location)?.directory) ?? text(object(event.location)?.directory), true);
        break;
      case 'session.deleted':
      case 'session.archived':
        close(id);
        break;
      case 'session.execution.started': {
        // A session that began before the plugin subscribed has no `session.created`, so it opens here.
        const info = open(id, undefined, text(object(event.location)?.directory));
        const execution = text(event.id);
        info.turn = execution ?? `turn-${created}`;
        info.inferred = !execution;
        if (!info.parentID) send(id, { hook_event_name: 'UserPromptSubmit' });
        break;
      }
      case 'session.execution.succeeded':
      case 'session.execution.failed':
      case 'session.execution.interrupted': {
        const info = sessions.get(id);
        const failed = type === 'session.execution.failed';
        if (info?.parentID) close(id, failed ? 'error' : 'completed');
        else send(id, { hook_event_name: type === 'session.execution.interrupted' ? 'Interrupt' : 'Stop', ...(failed ? { status: 'error' } : {}) });
        break;
      }
      case 'session.skill.activated':
        send(id, { hook_event_name: 'SkillActivated', skill: text(data.name) });
        break;
      case 'session.tool.input.started':
        if (call) {
          if (tools.size > 1000) tools.clear();
          tools.set(toolKey, { name: text(data.name), at: created });
        }
        break;
      case 'session.tool.called': {
        const tool = tools.get(toolKey) ?? {};
        tool.input = object(data.input);
        tools.set(toolKey, tool);
        send(id, { hook_event_name: 'PreToolUse', tool_name: tool.name, tool_use_id: call, tool_input: tool.input });
        break;
      }
      case 'session.tool.success':
      case 'session.tool.failed': {
        const tool = tools.get(toolKey);
        tools.delete(toolKey);
        send(id, { hook_event_name: type === 'session.tool.failed' ? 'PostToolUseFailure' : 'PostToolUse', tool_name: tool?.name,
          tool_use_id: call, tool_input: tool?.input, tool_response: { truncated: data.truncated, metadata: data.metadata },
          ...(created !== undefined && tool?.at !== undefined && created >= tool.at ? { duration_ms: created - tool.at } : {}) });
        break;
      }
    }
  }

  const controller = new AbortController();
  const done = (async () => {
    try {
      if (!subscribe) return;
      await ready;
      for await (const event of subscribe(controller.signal)) {
        try { handle(event); } catch { /* One malformed event must not end the stream. */ }
      }
    } catch {
      // A dropped stream stops recording, never OpenCode.
    }
  })();
  return {
    async stop() {
      controller.abort();
      await Promise.race([done, new Promise(resolve => setTimeout(resolve, 2000).unref())]);
      for (const id of [...sessions.keys()]) close(id);
    },
  };
}

export default {
  id: 'agentkit',
  async setup({ session, storage, command, event }: OpenCodeContext) {
    let rules: string | undefined;

    async function activeLevel(sessionID: string) {
      const seen = new Set<string>();
      for (let current: string | undefined | null = sessionID; current;) {
        if (seen.has(current)) break;
        seen.add(current);
        const level = await storage.get(keyFor(current));
        if (isEngineeringMode(level)) return level;
        try {
          current = (await session.get({ sessionID: current }))?.parentID;
        } catch {
          break;
        }
      }
      return 'full';
    }

    async function applyMode(event: SystemEvent) {
      let level: string;
      try {
        level = await activeLevel(event.sessionID);
        if (level === 'off') {
          event.system.push({ type: 'text', text: modeContext(level, '') });
          return;
        }
        rules ??= (await readFile(new URL('../../skills/engineering/references/engineering-mode.md', import.meta.url), 'utf8')).trim();
        event.system.push({ type: 'text', text: modeContext(level, rules) });
      } catch (error) {
        console.error(`OpenCode could not prepare Agentkit engineering context: ${errorText(error)}`);
        return;
      }
    }

    await session.hook('context', applyMode);
    await session.hook('compaction', applyMode);
    await command.transform(editor => editor.add({
      name: 'engineering-mode',
      description: 'Set the engineering mode for this session',
      async execute({ sessionID, prompt }) {
        const level = prompt.text?.trim();
        if (!isEngineeringMode(level)) throw new Error('Use /engineering-mode lite, full, ultra, or off.');
        await storage.set(keyFor(sessionID), level);
      },
    }));
    const recorder = analytics(event && (signal => event.subscribe({ types: eventTypes, signal })));
    return () => recorder.stop();
  },
};

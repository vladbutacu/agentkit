import { readFile } from 'node:fs/promises';
import { isEngineeringMode, modeContext } from '../engineering/mode-policy.mjs';
import { errorText } from '../runtime/value.mjs';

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
}

export default {
  id: 'agentkit',
  async setup({ session, storage, command }: OpenCodeContext) {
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
  },
};

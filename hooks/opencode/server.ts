import { readFile } from 'node:fs/promises';

const levels = new Map([
  ['lite', 'Call out a smaller option when there is a meaningful tradeoff.'],
  ['full', ''],
  ['ultra', 'Question unnecessary scope before implementing.'],
  ['off', ''],
]);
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
    const rules = (await readFile(new URL('../../skills/engineering/references/engineering-mode.md', import.meta.url), 'utf8')).trim();

    async function activeLevel(sessionID: string) {
      for (let current: string | undefined | null = sessionID; current;) {
        const level = await storage.get(keyFor(current));
        if (typeof level === "string" && levels.has(level)) return level;
        current = (await session.get({ sessionID: current }))?.parentID;
      }
      return 'full';
    }

    async function applyMode(event: SystemEvent) {
      const level = await activeLevel(event.sessionID);
      const text = level === 'off'
        ? 'Agentkit engineering mode: off. Stop applying the previously injected mode.'
        : [`Agentkit engineering mode: ${level}.`, rules, levels.get(level)].filter(Boolean).join('\n');
      event.system.push({ type: 'text', text });
    }

    await session.hook('context', applyMode);
    await session.hook('compaction', applyMode);
    await command.transform(editor => editor.add({
      name: 'engineering-mode',
      description: 'Set the engineering mode for this session',
      async execute({ sessionID, prompt }) {
        const level = prompt.text?.trim();
        if (!level || !levels.has(level)) throw new Error('Use /engineering-mode lite, full, ultra, or off.');
        await storage.set(keyFor(sessionID), level);
      },
    }));
  },
};

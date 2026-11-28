import { readFile } from 'node:fs/promises';
const levels = new Map([
    ['lite', 'Call out a smaller option when there is a meaningful tradeoff.'],
    ['full', ''],
    ['ultra', 'Question unnecessary scope before implementing.'],
    ['off', ''],
]);
const keyFor = (sessionID) => `engineering-mode/${sessionID}`;
export default {
    id: 'agentkit',
    async setup({ session, storage, command }) {
        const rules = (await readFile(new URL('../../skills/engineering/references/engineering-mode.md', import.meta.url), 'utf8')).trim();
        async function activeLevel(sessionID) {
            for (let current = sessionID; current;) {
                const level = await storage.get(keyFor(current));
                if (typeof level === "string" && levels.has(level))
                    return level;
                current = (await session.get({ sessionID: current }))?.parentID;
            }
            return 'full';
        }
        async function applyMode(event) {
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
                if (!level || !levels.has(level))
                    throw new Error('Use /engineering-mode lite, full, ultra, or off.');
                await storage.set(keyFor(sessionID), level);
            },
        }));
    },
};

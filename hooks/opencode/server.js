import { readFile } from 'node:fs/promises';
import { isEngineeringMode, modeContext } from '../engineering/mode-policy.mjs';
import { errorText } from '../runtime/value.mjs';
const keyFor = (sessionID) => `engineering-mode/${sessionID}`;
export default {
    id: 'agentkit',
    async setup({ session, storage, command }) {
        let rules;
        async function activeLevel(sessionID) {
            const seen = new Set();
            for (let current = sessionID; current;) {
                if (seen.has(current))
                    break;
                seen.add(current);
                const level = await storage.get(keyFor(current));
                if (isEngineeringMode(level))
                    return level;
                try {
                    current = (await session.get({ sessionID: current }))?.parentID;
                }
                catch {
                    break;
                }
            }
            return 'full';
        }
        async function applyMode(event) {
            let level;
            try {
                level = await activeLevel(event.sessionID);
                if (level === 'off') {
                    event.system.push({ type: 'text', text: modeContext(level, '') });
                    return;
                }
                rules ??= (await readFile(new URL('../../skills/engineering/references/engineering-mode.md', import.meta.url), 'utf8')).trim();
                event.system.push({ type: 'text', text: modeContext(level, rules) });
            }
            catch (error) {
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
                if (!isEngineeringMode(level))
                    throw new Error('Use /engineering-mode lite, full, ultra, or off.');
                await storage.set(keyFor(sessionID), level);
            },
        }));
    },
};

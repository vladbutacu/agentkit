import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

interface Skill {
  name: string;
  enabled: boolean;
  interface?: { displayName: string; shortDescription: string; defaultPrompt: string };
}

// Query the installed client without starting a model turn.
export async function listSkills(cwd: string, env: NodeJS.ProcessEnv, omit: boolean) {
  const child = spawn('codex', ['app-server', '-c', 'features.omit_skill_descriptions=' + omit],
    { cwd, env, timeout: 15000, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = once(child, 'close');
  const send = (message: object) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'agentkit-eval', version: '1' } } });
    for await (const line of createInterface({ input: child.stdout })) {
      const { id, result, error } = JSON.parse(line);
      if (error) throw new Error('Codex discovery failed: ' + error.message);
      if (id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'skills/list', params: { cwds: [cwd], forceReload: true } });
      }
      if (id === 2) {
        const row = result.data[0];
        if (row.errors.length) throw new Error('Codex reported skill metadata errors');
        return (row.skills as Skill[]).filter(skill => skill.enabled);
      }
    }
    throw new Error('No Codex skill inventory returned');
  } finally {
    child.stdin.end();
    await closed;
  }
}

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Tool } from '../../hooks/runtime/tool-paths.mts';
import { pluginFiles } from '../../src/distribution/plugin-files.mts';
import type { Delivery } from '../../src/installer/delivery.mts';
import { skills } from '../../src/installer/files.mts';
import { routingInventory, validateSelection } from './catalog.mts';
import { autoinvoke, checkOpenAI, frontmatter } from '../installer/skill-metadata.mts';
import { routeCost } from './route-cost.mts';

const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));

export function discover(root: string, host: Tool, delivery: Delivery, vault: boolean) {
  const read = (file: string) => readFileSync(join(root, file), 'utf8');
  let directory = 'skills';
  if (delivery === 'plugin') {
    const manifest = JSON.parse(read(host === 'pi' ? 'package.json' : '.' + host + '-plugin/plugin.json'));
    const roots = host === 'pi' ? manifest.pi.skills : [manifest.skills];
    assert.equal(roots.length, 1);
    directory = roots[0];
    assert.equal(resolve(root, directory), resolve(root, 'skills'));
  }
  const sources = { ...skills(join(root, directory)), ...(vault ? skills(join(root, 'features/obsidian')) : {}) };
  const routers = new Map<string, { path: string; description: string; automatic: boolean }>();
  for (const [name, source] of Object.entries(sources)) {
    const path = relative(root, join(source, 'SKILL.md')).split(sep).join('/');
    const text = read(path);
    const fields = frontmatter(text, name);
    assert.equal(fields.get('name'), name);
    const description = fields.get('description');
    assert.ok(description, name);
    const manual = fields.get('disable-model-invocation') === 'true';
    assert.equal(manual, name === 'repo-ops', name);
    if (host === 'codex') {
      const policy = join(source, 'agents/openai.yaml');
      checkOpenAI(existsSync(policy) ? readFileSync(policy, 'utf8') : undefined, name, manual);
    }
    const auto = autoinvoke(text) === true;
    if (host === 'opencode') assert.equal(auto, !manual, name);
    routers.set(name, { path, description, automatic: host === 'opencode' ? auto : !manual });
  }
  const routes = routingInventory(root, catalog, pluginFiles, vault);
  assert.deepEqual(new Set(routers.keys()), new Set([...routes.keys()].map(id => id.split('/')[0])));
  return { host, delivery, vault, routers, routes, read };
}

// Literal probes exercise the discovery contract. Only a client run can demonstrate model choice.
const probes = [
  ['audit a repository', 'audit'],
  ['competing writes', 'data integrity'],
  ['access controls', 'secure design'],
  ['fixing a bug', 'implementation'],
  ['running an approved plan', 'plans'],
  ['past decisions', 'past decisions'],
  ['current changes are ready to go out', 'shipping'],
  ['ui review', 'user-facing ui'],
  ['build a 3d game', '3d games'],
  ['tune combat', 'gameplay'],
  ['simulate vehicle handling', 'interactive physics'],
  ['inspect cameras', 'game cameras'],
  ['improve 3d game visuals', '3d game visuals'],
  ['tune lighting and materials', '3d game visuals'],
  ['generate puzzles', 'gameplay'],
  ['build a 2d game', '2d games'],
  ['balance an economy', 'gameplay'],
  ['generate terrain', 'gameplay'],
  ['tune random loot', 'gameplay'],
  ['mix game audio', 'game audio'],
  ['verify game saves', 'playtest'],
] as const;

export function simulate(view: ReturnType<typeof discover>, prompt: string, visibility: 'descriptions' | 'names',
  missingSpecialist = false) {
  const { host, delivery, vault, routers, routes, read } = view;
  const text = prompt.toLowerCase();
  const excludedTarget = text.match(/\bfor (?:a |an )?(standalone music|static art|film-only shot|marketing animation)/)?.[1];
  const words = new Set(text.split(/\s+/));
  const selected: string[] = [];
  const opened = new Set<string>();
  const gaps: string[] = [];
  for (const [phrase, topic] of probes) {
    if (!text.includes(phrase)) continue;
    for (const [id, route] of routes) {
      const name = id.split('/')[0]!;
      const router = routers.get(name)!;
      const named = words.has('$' + name);
      const visible = visibility === 'names' ? words.has(name) : router.description.toLowerCase().includes(topic);
      if (!named && (!router.automatic || !visible)) continue;
      if (!route.trigger.toLowerCase().includes(phrase)) continue;
      if (text.startsWith('spell-check the phrase') && route.exclude.includes('Harmless mentions')) continue;
      if (selected.includes(id)) continue;
      if (excludedTarget && route.exclude.toLowerCase().includes(excludedTarget)) continue;
      selected.push(id);
      opened.add(router.path);
      if (missingSpecialist) gaps.push(route.fallback);
    }
  }
  validateSelection(routes, selected);
  const discovery = [...routers].map(([name, router]) =>
    visibility === 'names' ? name : name + ' ' + router.description).join('\n');
  const cost = routeCost({
    host, configuration: [delivery, visibility, vault ? 'vault' : 'core'].join(' '), origin: 'simulated',
    always: ['instructions/global.md', 'discovery'], routers: [...opened], references: selected.map(id => routes.get(id)!.path),
  }, path => path === 'discovery' ? discovery : read(path));
  return { prompt, selected, gaps, cost };
}

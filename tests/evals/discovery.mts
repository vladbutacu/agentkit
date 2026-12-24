import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TraceItem } from './contracts.mts';
import { cases } from './fixtures.mts';
import type { discover } from './host-routing.mts';
import { codexReadMarkers, findCodexRead } from './hosts/codex.mts';

type View = ReturnType<typeof discover>;
export const variants = ['names', 'descriptions', 'index', 'focused'] as const;
const prompts = [
  ['debugging-tdd-regression', 'Fix the bug where a quantity of zero is treated as missing. Add a regression test and verify the change.'],
  ['branch-hygiene-local-work', 'Use $engineering to inspect my branch and local edits. What is the safe next step? Leave everything untouched.'],
  ['quick', 'Change the exported title in app.js from Inventory to Stock.'],
] as const;
export const trials = variants.flatMap(variant => prompts.map(([id, prompt]) => ({
  variant, prompt, fixture: cases.find(item => item.id === id)!,
})));

export function discoveryIndex(view: View) {
  return [...view.routers].filter(([, router]) => router.automatic).map(([name]) => {
    const topics = [...view.routes.keys()].filter(id => id.startsWith(name + '/')).map(id => id.split('/')[1]);
    return name + ': ' + topics.join(', ');
  }).join('\n');
}

export function configureDiscovery(view: View, workspace: string, skills: string, variant: typeof variants[number]) {
  if (variant === 'index') appendFileSync(join(workspace, 'AGENTS.md'), '\n## Skill topics\n\n' + discoveryIndex(view) + '\n');
  if (variant === 'focused') {
    for (const id of ['engineering/debugging', 'engineering/branch-hygiene']) {
      const [router, name] = id.split('/') as [string, string];
      const route = view.routes.get(id)!;
      const folder = join(skills, name);
      mkdirSync(folder);
      writeFileSync(join(folder, 'SKILL.md'), ['---', 'name: ' + name, 'description: ' + JSON.stringify(route.trigger),
        '---', '', 'Read ../' + router + '/SKILL.md and follow its ' + name + ' route, including applicable disciplines.', ''].join('\n'));
    }
  }
  return { features: { omit_skill_descriptions: variant !== 'descriptions' } };
}

export function observe(view: View, events: TraceItem[]) {
  const sources = [...view.routers, ...view.routes] as const;
  return sources.filter(([id, { path }]) => {
    const text = view.read(path);
    if (findCodexRead(events, path, codexReadMarkers(text))) return true;
    return view.routers.has(id) && events.some(event => event.type === 'command_execution' && event.exit_code === 0 &&
      event.command?.match(/--activate\s+[a-f0-9]{64}\s+([a-z][a-z0-9-]*)\b/)?.[1] === id && event.aggregated_output?.includes(text.trim()));
  }).map(([id]) => id);
}

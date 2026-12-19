import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configureDiscovery, observe, trials } from './discovery.mts';
import { prepare, repositoryRoot, snapshot } from './fixtures.mts';
import { discover } from './host-routing.mts';
import { codexEnvironment, runCodex } from './hosts/codex.mts';
import { listSkills } from './hosts/codex-discovery.mts';
import { traceEffort } from './results.mts';
import { score } from './scorer.mts';

const [mode, model, ...extra] = process.argv.slice(2);
const live = mode === '--live';
if (extra.length || !(live ? model : mode === '--offline' && !model)) {
  throw new Error('Expected --offline or --live <model> (24 model calls)');
}
const version = execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim();
const match = /^codex-cli (\d+)\.(\d+)\./.exec(version);
if (!match || (+match[1]! === 0 && +match[2]! < 176)) throw new Error('Use Codex CLI 0.176.0 or newer');

for (const delivery of ['links', 'plugin'] as const) {
  for (const { variant, prompt, fixture } of trials) {
    const temp = mkdtempSync(join(tmpdir(), 'agentkit-discovery-'));
    try {
      const workspace = join(temp, 'workspace');
      const pack = join(temp, 'package');
      execFileSync(process.execPath, ['src/distribution/stage-plugin.mts', pack], { cwd: repositoryRoot });
      const view = discover(pack, 'codex', delivery, false);
      const home = join(temp, 'home');
      const env = live ? codexEnvironment(temp) :
        { PATH: process.env.PATH ?? '', HOME: home, CODEX_HOME: join(home, '.codex') };
      mkdirSync(env.CODEX_HOME, { recursive: true });
      const skills = join(env.CODEX_HOME, 'skills');
      let discovery: ReturnType<typeof configureDiscovery> | undefined;
      const revision = prepare(repositoryRoot, workspace, fixture.fixtureId, { beforeCommit: () => {
        rmSync(join(workspace, '.agents/skills'), { recursive: true });
        const bundled = join(pack, 'skills');
        discovery = configureDiscovery(view, workspace, bundled, variant);
        if (delivery === 'links') {
          mkdirSync(skills, { recursive: true });
          for (const name of readdirSync(bundled)) symlinkSync(join(bundled, name), join(skills, name), 'junction');
        }
      } });
      if (!discovery) throw new Error('Missing discovery settings');
      if (delivery === 'plugin') {
        const plugin = (...args: string[]) => execFileSync('codex', ['plugin', ...args], { cwd: temp, env, encoding: 'utf8', timeout: 15000 });
        plugin('marketplace', 'add', pack);
        const installed = JSON.parse(plugin('add', 'agentkit@agentkit', '--json'));
        if (!existsSync(join(installed.installedPath, 'skills', 'engineering', 'SKILL.md'))) throw new Error('Plugin missing');
      }
      const inventory = await listSkills(workspace, env, discovery.features.omit_skill_descriptions);
      const prefix = inventory.some(skill => skill.name === 'agentkit:engineering') ? 'agentkit:' : '';
      const expectedSkills = [...view.routers.keys()];
      if (variant === 'focused') expectedSkills.push('debugging', 'branch-hygiene');
      for (const name of expectedSkills) {
        const entry = inventory.find(skill => skill.name === prefix + name);
        if (!entry || (view.routers.has(name) && !entry.interface?.defaultPrompt)) {
          throw new Error('Missing Codex skill or prompt: ' + prefix + name);
        }
      }
      const row = { version, delivery, variant, verifiedSkills: expectedSkills.length, ...discovery.features, id: fixture.id, model: model ?? null };
      if (!live) {
        console.log(JSON.stringify({ ...row, status: 'staged' }));
        continue;
      }
      const run = await runCodex(workspace, prompt.replace('$engineering', '$' + prefix + 'engineering'), { env, model, discovery });
      const reads = observe(view, run.events);
      const result = score(fixture.id, { ...snapshot(workspace, revision, fixture.fixtureId), fixtureId: fixture.fixtureId,
        grader: fixture.grader, commandEvents: run.events, output: run.output });
      const expected = fixture.expectedReferences ?? (fixture.expectedReference ? [fixture.expectedRouter + '/' + fixture.expectedReference] : []);
      console.log(JSON.stringify({ ...row, status: 'observed', reads, expectedRouter: fixture.expectedRouter,
        unconfirmed: [fixture.expectedRouter, ...expected].filter(id => id && !reads.includes(id)),
        taskPassed: result.pass, failed: result.checks.filter(item => !item.pass).map(item => item.id),
        usage: run.usage, latencyMs: run.latencyMs, ...traceEffort(run.events) }));
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
}

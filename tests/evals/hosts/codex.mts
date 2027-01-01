import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TraceItem } from '../contracts.mts';
import { stageBundle } from './stage.mts';
import { literalCat, unwrapCodexCommand } from './codex-routing.mts';
import { Codex, type ModelReasoningEffort } from '@openai/codex-sdk';

export const codexHost = Object.freeze({
  id: 'codex', skillsDirectory: '.agents/skills', rulesFile: 'AGENTS.md',
  invocationSurface: 'skill-file-read', evidence: 'inferred-command-read',
});

export const stageCodex = (source: string, workspace: string, variant: string, targetSkill: string) =>
  stageBundle(source, workspace, codexHost, variant, targetSkill);

export async function runCodex(workspace: string, prompt: string, options: { env?: Record<string, string>; model?: string; reasoning?: ModelReasoningEffort;
  discovery?: { features: { omit_skill_descriptions: boolean } } } = {}) {
  const codex = new Codex({ env: options.env, config: options.discovery,
    codexPathOverride: options.discovery ? 'codex' : undefined });
  const thread = codex.startThread({
    model: options.model ?? 'gpt-6.2-sol', modelReasoningEffort: options.reasoning ?? 'low',
    workingDirectory: workspace, sandboxMode: 'workspace-write', approvalPolicy: 'never',
    networkAccessEnabled: false, webSearchMode: 'disabled',
  });
  const startedAt = Date.now();
  const result = await thread.run(prompt, options.discovery ? { signal: AbortSignal.timeout(180_000) } : {});
  return { output: result.finalResponse, events: result.items, usage: result.usage,
    latencyMs: Date.now() - startedAt, model: options.model ?? 'gpt-6.2-sol' };
}

function mentionsPath(command: string, path: string) {
  if (command.includes(path)) return true;
  const directory = path.slice(0, path.lastIndexOf('/') + 1);
  if (command.includes(directory + '*.md') || command.includes(directory + '*')) return true;
  for (const group of command.matchAll(/\{([^{}]*,[^{}]*)\}/g)) {
    if (group[1]!.split(',').some((part) => command.replace(group[0], () => part).includes(path))) return true;
  }
  for (const [, variable, values, body] of command.matchAll(/\bfor ([a-zA-Z_]\w*) in ([a-zA-Z0-9 _-]+);\s*do\s+([^;\n]+)/g)) {
    const unquoted = body!.replace(/\\?["']/g, '');
    const token = new RegExp('\\$' + variable + '\\b');
    if (values!.trim().split(/\s+/).some((value) => unquoted.replace(token, value).includes(path))) return true;
  }
  return false;
}

export function hasUnresolvedCodexAccess(events: TraceItem[], path: string) {
  const parts = path.split('/');
  const isRouter = parts.at(-1) === 'SKILL.md';
  const relativePath = isRouter ? parts.slice(-2).join('/') : parts.slice(3).join('/');
  return events.some((event) => event.type === 'command_execution' && typeof event.command === 'string' &&
    (mentionsPath(event.command, path) || event.command.includes(relativePath)));
}

export function codexReadMarkers(content: string) {
  const lines = content.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('---') && !line.startsWith('```'));
  const guidance = lines.filter((line) => line.length >= 28);
  if (guidance.length) return guidance;
  return lines.length >= 2 ? [lines.slice(0, 2).join('\n')] : [content.trim()].filter(Boolean);
}

export function findCodexRead(events: TraceItem[], path: string, markers: string | string[]) {
  const expected = Array.isArray(markers) ? markers : [markers].filter(Boolean);
  return events.find((event) => {
    if (event.type !== 'command_execution' ||
        typeof event.command !== 'string' || typeof event.aggregated_output !== 'string') return false;
    const output = event.aggregated_output;
    const catBeforeSearch = /\bcat\s+([^;\n]+)[;\n][\s\S]*?\b(?:rg|grep)\s/.exec(event.command);
    if (event.exit_code !== 0 && !(event.exit_code === 1 && catBeforeSearch?.[1]?.includes(path))) return false;
    if (mentionsPath(event.command, path)) return expected.some((marker) => output.includes(marker));
    const label = '\n' + path + '\n';
    const offset = ('\n' + output).indexOf(label);
    if (offset < 0) return false;
    const excerpt = ('\n' + output).slice(offset + label.length).split(/\n(?:\.agents\/skills\/|knowledge\/)/, 1)[0];
    return expected.some((marker) => excerpt?.includes(marker));
  });
}

interface AccessProof {
  completeActionTrace: boolean;
  priorContextAccountedFor: boolean;
}

// Full content is deliberately required. A matching line can come from an unrelated section.
export function codexReferenceEvidence(events: TraceItem[], path: string, content: string, proof?: AccessProof) {
  const event = findCodexRead(events, path, [content.trim()]);
  if (content.trim() && event) return { status: 'found' as const, event };
  // Only literal reads of other files are safe to exclude from a controlled trace.
  const unresolved = events.some(item => {
    if (item.type !== 'command_execution') return !['agent_message', 'reasoning'].includes(item.type);
    const command = unwrapCodexCommand(item.command ?? '');
    const file = command.trim().split(/\s+/)[1];
    return !literalCat(command) || file?.toLowerCase() === path.toLowerCase() || item.exit_code !== 0;
  });
  return { status: proof?.completeActionTrace && proof.priorContextAccountedFor && !unresolved
    ? 'missing' as const : 'unknown' as const };
}

export function codexRouterPresence(events: TraceItem[], name: string, content: string, injected: boolean, proof?: AccessProof) {
  const path = `.agents/skills/${name}/SKILL.md`;
  if (injected || findCodexRead(events, path, codexReadMarkers(content))) return true;
  return codexReferenceEvidence(events, path, content, proof).status === 'missing' ? false : null;
}

export function codexSelectionEvidence(events: TraceItem[], references: { id: string; path: string; content: string }[], proof?: AccessProof) {
  return Object.fromEntries(references.map(({ id, path, content }) => [id, codexReferenceEvidence(events, path, content, proof)]));
}

export function codexSelectionValues(evidence: ReturnType<typeof codexSelectionEvidence>) {
  return Object.fromEntries(Object.entries(evidence).map(([id, result]) =>
    [id, result.status === 'found' ? result.event : result.status === 'missing' ? false : null]));
}

export function codexRoutingEvidence(events: TraceItem[], skillPath: string, heading: string | string[]) {
  return findCodexRead(events, skillPath, heading)
    ? { status: 'invoked', confidence: 'inferred-command-read' }
    : { status: 'unknown', confidence: 'inferred-command-read' };
}

export function codexEnvironment(directory: string) {
  const home = join(directory, 'codex-home');
  const codexHome = join(home, '.codex');
  mkdirSync(codexHome, { recursive: true });
  const apiKey = process.env.CODEX_API_KEY ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    const auth = join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'auth.json');
    if (!existsSync(auth)) throw Object.assign(new Error('Codex auth missing'), { cause: 'auth' });
    copyFileSync(auth, join(codexHome, 'auth.json'));
    chmodSync(join(codexHome, 'auth.json'), 0o600);
  }
  writeFileSync(join(codexHome, 'config.toml'), 'cli_auth_credentials_store = "file"\n');
  return { PATH: process.env.PATH ?? '', HOME: home, CODEX_HOME: codexHome,
    ...(apiKey ? { CODEX_API_KEY: apiKey } : {}) };
}

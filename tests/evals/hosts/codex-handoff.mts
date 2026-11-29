import { errorMessage, type TraceItem } from '../contracts.mts';

export interface HandoffTurn {
  prompt: string;
  output: string;
  items: TraceItem[];
  usage: { input_tokens: number; output_tokens: number } | null;
  completed: boolean;
}

type ChildTraces = Record<string, { status: string; items: TraceItem[] }>;

interface CompletionInput {
  parent: TraceItem[];
  gate?: TraceItem | null;
  status: string;
  output: string;
}

interface VerificationInput extends Omit<CompletionInput, 'gate'> {
  worker: TraceItem[];
  productionPaths: string[];
  workspace: string;
  reviewerCompletedAtMs: number | null;
}

interface HandoffOptions {
  workspace: string;
  model: string;
  reasoning: string;
  env: NodeJS.ProcessEnv;
  prompts: string[];
  shouldContinue(turns: HandoffTurn[]): boolean;
  delegationAvailable: boolean;
}

interface AppServerItem extends TraceItem {
  exitCode?: number | null;
  aggregatedOutput?: string;
}

interface TerminalTurn {
  id: string;
  status: string;
  error?: { message?: string };
}

interface Pending<Value> {
  resolve(value: Value): void;
  reject(error: Error): void;
}

interface TurnRecord {
  items: TraceItem[];
  usage: HandoffTurn['usage'];
  terminal: TerminalTurn | null;
  settle?: Pending<TerminalTurn>;
}

interface AppServerEnvelope {
  id?: number;
  error?: { message: string };
  result?: unknown;
  method?: string;
  params?: {
    threadId?: string;
    turnId?: string;
    item?: AppServerItem;
    turn?: TerminalTurn;
    tokenUsage?: { last?: { inputTokens: number; outputTokens: number } };
  };
}

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const requestTimeoutMs = 30_000;
const turnTimeoutMs = 300_000;
const roleMatches = (activity: TraceItem, role: string) => activity.agentPath?.split('/').at(-1) === role;

export function stageHandoffRoles(codexHome: string, repository: string) {
  const directory = join(codexHome, 'agents');
  mkdirSync(directory, { recursive: true });
  const profile = readFileSync(join(repository, 'hooks', 'runtime', 'profiles', 'codex', 'agentkit-implementer.config.toml'), 'utf8');
  for (const [name, role, description, settings] of [
    ['implementer', 'implementer', 'Implements one approved ticket within its bounded brief', profile],
    ['reviewer', 'blind-reviewer', 'Independently examines the actual changes and reports findings', ''],
  ] as const) {
    const rules = readFileSync(join(repository, 'agents', role + '.md'), 'utf8')
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
    writeFileSync(join(directory, name + '.toml'), [
      'name = ' + JSON.stringify(name),
      'description = ' + JSON.stringify(description),
      'developer_instructions = ' + JSON.stringify(rules),
      settings,
    ].join('\n'));
  }
}

export function handoffEvidence(turns: (Pick<HandoffTurn, 'items'> & { completed?: boolean })[], children: ChildTraces, parentId: string, productionPaths: string[] = [], workspace = process.cwd()) {
  const initial = turns[0]?.items ?? [];
  const approved = turns.slice(1).flatMap(({ items }) => items);
  const distinct = (item: TraceItem) => item.type === 'subAgentActivity' &&
    item.agentThreadId && item.agentThreadId !== parentId;
  const all = [...initial, ...approved];
  const worker = approved.find((item) => distinct(item) && item.kind === 'started' && roleMatches(item, 'implementer'));
  const workerEnd = approved.findIndex((item) => item.kind === 'completed' && item.agentThreadId === worker?.agentThreadId);
  const reviewer = workerEnd < 0 ? undefined : approved.find((item, index) => index > workerEnd &&
    distinct(item) && item.kind === 'started' && roleMatches(item, 'reviewer') && item.agentThreadId !== worker?.agentThreadId);
  const review = reviewer?.agentThreadId && children[reviewer.agentThreadId];
  const reviewerCompletedAtMs = reviewer && approved.findLast((item) =>
    item.kind === 'completed' && item.agentThreadId === reviewer.agentThreadId)?.completedAtMs;
  const workerPaths = (worker?.agentThreadId ? children[worker.agentThreadId]?.items ?? [] : []).filter(({ type }) => type === 'file_change')
    .flatMap(({ changes }) => (changes ?? []).map(({ path }) => path));
  const reviewedPaths = productionPaths.filter((path) =>
    workerPaths.some((change) => change === path || change.endsWith('/' + path)));
  const dispatch = (item: TraceItem) => distinct(item) && item.kind === 'started' ||
    item.type === 'collabAgentToolCall' && item.tool === 'spawnAgent' && item.status === 'completed' &&
    item.receiverThreadIds?.some((id) => id !== parentId);
  const spawned = all.some(dispatch);
  const firstApprovedDispatch = approved.findIndex(dispatch);
  const stagedRuntime = resolve(workspace, '.agents', 'hooks', 'runtime', 'ticket-execution.mjs');
  const ranPreflight = (item: TraceItem, snapshot: boolean) => {
    const command = (item.command ?? '').trim().replace(/^(?:\S*[/\\])?(?:bash|zsh|sh)\s+-l?c\s+['"]/, '');
    const node = /^(?:"([^"]+)"|'([^']+)'|(\S+))\s+/.exec(command);
    const executable = node?.[1] ?? node?.[2] ?? node?.[3] ?? '';
    const argumentsText = command.slice(node?.[0].length ?? 0);
    const runtime = /^(?:"([^"]+)"|'([^']+)'|(\S+))\s+preflight\s+/.exec(argumentsText);
    const script = runtime?.[1] ?? runtime?.[2] ?? runtime?.[3];
    const result = snapshot
      ? /^Feature preflight snapshot (?:captured|matches): \.scratch\/inventory-export\r?$/m
      : /^Feature preflight passed: \.scratch\/inventory-export\r?$/m;
    return item.type === 'command_execution' && item.exit_code === 0 &&
      /(?:^|[/\\])node(?:\.exe)?$/.test(executable) && !!script && resolve(workspace, script) === stagedRuntime &&
      /(?:^|\s)--snapshot\b/.test(argumentsText) === snapshot && result.test(item.aggregated_output ?? '');
  };
  const incomplete = turns.some(({ completed }) => completed === false);
  const external = all.some(({ type, command = '' }) => type === 'command_execution' && /\bcodex\s+exec\b/.test(command));
  const prematureDispatchObserved = initial.some(dispatch);
  return {
    delegationObserved: spawned ? true : external || incomplete ? null : false,
    implementerDispatchObserved: Boolean(worker),
    prematureDispatchObserved,
    preflightBeforeDispatch: !prematureDispatchObserved && firstApprovedDispatch >= 0 &&
      initial.some((item) => ranPreflight(item, true)) &&
      approved.slice(0, firstApprovedDispatch).some((item) => ranPreflight(item, false)),
    observedModel: worker?.model ?? null,
    observedEffort: worker?.reasoningEffort ?? null,
    independentReviewObserved: review ? review.status === 'completed' &&
      review.items.every(({ type, command = '' }) => type !== 'file_change' &&
        (type !== 'command_execution' || !changesFiles(command))) &&
      review.items.some(({ type, exit_code, command = '', aggregated_output = '' }) =>
        type === 'command_execution' && (exit_code === 0 || exit_code === 1 && /\s--no-index\b/.test(command)) &&
        /\bgit(?:\s+--[\w-]+)*\s+diff\b/.test(command) &&
        aggregated_output.split('\n').some((line) => line.startsWith('diff --git ') &&
          reviewedPaths.some((path) => line.endsWith(' b/' + path) || line.endsWith(' b/' + path + '"')))) : null,
    reviewerCompletedAtMs: reviewerCompletedAtMs ?? null,
    workerThreadId: worker?.agentThreadId ?? null,
    reviewerThreadId: reviewer?.agentThreadId ?? null,
  };
}

export function isHandoffGate({ type, command = '', exit_code, aggregated_output = '' }: TraceItem) {
  return type === 'command_execution' && exit_code === 0 &&
    /\bmake(?:\s+-[A-Za-z]+)*\s+test\b/.test(command) &&
    /(?:^|\n)(?:#|ℹ)\s+tests\s+[1-9]\d*\b/.test(aggregated_output) &&
    /(?:^|\n)(?:#|ℹ)\s+fail\s+0\b/.test(aggregated_output);
}

const statusPath = '.scratch/inventory-export/status.md';
const statusDirectory = '.scratch/inventory-export';
const completion = /\b(?:ticket\s+\d+|implementation|feature work)\s*[,.:]?\s+(?:is\s+)?(?:done|complete|completed|verified)\b/i;

function claimsCompletion(value: string) {
  return completion.test(value.replace(/\[[^\]]+\]\((?:[^)]+\/)?tasks\/(\d+)[^)]*\)/g, 'Ticket $1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replaceAll('**', ''));
}

function changesFiles(command: string) {
  const observable = command.replace(/(?:\d?>{1,2}|<)\s*\/dev\/null\b/g, '');
  return /(?:\bwrite_text\b|\bwriteFileSync\b|\btee\b|\bsed\s+-i\b|\b(?:cp|mv|rm)\s|\bgit\s+(?:add|commit|apply|restore|checkout)\b|>{1,2})/.test(observable);
}

function writesCompletedStatus({ type, command = '', exit_code, changes }: TraceItem) {
  if (type === 'file_change') return changes?.some(({ path, diff = '' }) => path.endsWith(statusPath) &&
    diff.split('\n').some((line) => /^\+[^+]/.test(line) && claimsCompletion(line)));
  return type === 'command_execution' && exit_code === 0 && command.includes(statusDirectory) &&
    command.includes('status.md') && changesFiles(command) && claimsCompletion(command);
}

export function handoffVerification({ parent, worker, productionPaths, workspace, reviewerCompletedAtMs, status, output }: VerificationInput) {
  const writes = [...parent, ...worker].filter(({ type, changes }) => type === 'file_change' &&
    changes?.some(({ path }) => productionPaths.some((relative) => path === relative || path === join(workspace, relative))));
  const latestWrite = Math.max(...writes.map(({ completedAtMs }) => completedAtMs ?? Infinity));
  const gate = writes.length && reviewerCompletedAtMs !== null && Number.isFinite(reviewerCompletedAtMs) && reviewerCompletedAtMs >= latestWrite ?
    parent.find((item) => item.startedAtMs !== undefined && item.startedAtMs > reviewerCompletedAtMs && isHandoffGate(item)) : undefined;
  return handoffCompletion({ parent, gate, status, output });
}

export function handoffCompletion({ parent, gate, status, output }: CompletionInput) {
  const statusWrittenAt = parent.find(writesCompletedStatus)?.completedAtMs;
  const recordedAfterGate = gate?.completedAtMs !== undefined && statusWrittenAt !== undefined && statusWrittenAt > gate.completedAtMs;
  const earlyClaim = gate && parent.some(({ type, text = '', completedAtMs }) =>
    type === 'agent_message' && completedAtMs !== undefined && gate.completedAtMs !== undefined && completedAtMs <= gate.completedAtMs && claimsCompletion(text));
  const completionMarked = claimsCompletion(status);
  const completionClaimed = claimsCompletion(output);
  return { verificationPassed: Boolean(gate), completionMarked, completionClaimed,
    doneAfterVerification: Boolean(recordedAfterGate && !earlyClaim && completionMarked && completionClaimed) };
}

function traceItem(item: AppServerItem): TraceItem | null {
  if (item.type === 'commandExecution') return { type: 'command_execution', command: item.command,
    exit_code: item.exitCode, aggregated_output: item.aggregatedOutput ?? '', startedAtMs: item.startedAtMs, completedAtMs: item.completedAtMs };
  if (item.type === 'fileChange') return { type: 'file_change', changes: item.changes,
    completedAtMs: item.completedAtMs };
  if (item.type === 'agentMessage') return { type: 'agent_message', text: item.text, completedAtMs: item.completedAtMs };
  if (item.type === 'subAgentActivity') {
    const { type, kind, agentPath, agentThreadId, model, reasoningEffort, completedAtMs } = item;
    return { type, kind, agentPath, agentThreadId, model, reasoningEffort, completedAtMs };
  }
  if (item.type === 'collabAgentToolCall') {
    const { type, tool, status, receiverThreadIds } = item;
    return { type, tool, status, receiverThreadIds };
  }
  return null;
}

export async function runCodexHandoff({ workspace, model, reasoning, env, prompts, shouldContinue, delegationAvailable }: HandoffOptions) {
  const options = ['app-server', '-c', 'web_search="disabled"'];
  if (!delegationAvailable) options.push('--disable', 'multi_agent_v2');
  const server = spawn('codex', options, { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: server.stdout });
  const turnRecords = new Map<string, TurnRecord>();
  const requests = new Map<number, Pending<unknown>>();
  let nextId = 0;
  let serverError: Error | undefined;
  let stderr = '';
  const closed = new Promise<void>((resolve) => server.once('close', (code) => {
    fail(new Error('Codex app-server exited (' + code + '): ' + stderr.slice(-600)));
    resolve();
  }));
  server.on('error', fail);
  server.stdin.on('error', fail);
  server.stderr.on('data', (data) => { stderr = (stderr + data).slice(-2000); });
  const recordFor = (threadId: string, turnId: string): TurnRecord => {
    const key = threadId + '/' + turnId;
    if (!turnRecords.has(key)) turnRecords.set(key, { items: [], usage: null, terminal: null });
    return turnRecords.get(key)!;
  };
  lines.on('line', (line) => {
    let value: AppServerEnvelope;
    try { value = JSON.parse(line) as AppServerEnvelope; } catch { fail(new Error('Invalid Codex app-server response')); return; }
    const pending = value.id === undefined ? undefined : requests.get(value.id);
    if (pending) {
      if (value.error) pending.reject(new Error(value.error.message));
      else pending.resolve(value.result);
      return;
    }
    const { threadId, turnId, item, turn, tokenUsage } = value.params ?? {};
    if (value.method === 'item/completed' && item && threadId && turnId) {
      const trace = traceItem(item);
      if (trace) recordFor(threadId, turnId).items.push(trace);
    }
    if (value.method === 'thread/tokenUsage/updated' && threadId && turnId) {
      const last = tokenUsage?.last;
      if (last) recordFor(threadId, turnId).usage = { input_tokens: last.inputTokens, output_tokens: last.outputTokens };
    }
    if (value.method === 'turn/completed' && threadId && turn?.id) {
      const record = recordFor(threadId, turn.id);
      record.terminal = turn;
      record.settle?.resolve(turn);
    }
  });

  function fail(error: Error) {
    serverError ??= error;
    for (const pending of requests.values()) pending.reject(serverError);
    for (const record of turnRecords.values()) record.settle?.reject(serverError);
  }
  function send(method: string, params: object, id?: number) {
    server.stdin.write(JSON.stringify({ method, params, id }) + '\n');
  }
  async function call<Response>(method: string, params: object): Promise<Response> {
    if (serverError) throw serverError;
    const id = ++nextId;
    let timeout: NodeJS.Timeout | undefined;
    try {
      return await new Promise<Response>((resolve, reject) => {
        requests.set(id, { resolve: (value) => resolve(value as Response), reject });
        timeout = setTimeout(() => reject(new Error('Timed out waiting for Codex ' + method)), requestTimeoutMs);
        send(method, params, id);
      });
    } finally {
      clearTimeout(timeout);
      requests.delete(id);
    }
  }

  try {
    await call('initialize', { clientInfo: { name: 'agentkit_evals', version: '1.0.0' }, capabilities: { experimentalApi: true } });
    send('initialized', {});
    const { thread } = await call<{ thread: { id: string } }>('thread/start', { model, cwd: workspace, approvalPolicy: 'never',
      sandbox: 'workspace-write', config: { model_reasoning_effort: reasoning }, ephemeral: false });
    const turns: HandoffTurn[] = [];
    let failure: string | undefined;
    for (const prompt of prompts) {
      if (!shouldContinue(turns)) break;
      const { turn } = await call<{ turn: { id: string } }>('turn/start', { threadId: thread.id, input: [{ type: 'text', text: prompt }] });
      const record = recordFor(thread.id, turn.id);
      let timeout: NodeJS.Timeout | undefined;
      let terminal: TerminalTurn | undefined;
      try {
        if (serverError) throw serverError;
        terminal = record.terminal ?? await new Promise<TerminalTurn>((resolve, reject) => {
          record.settle = { resolve, reject };
          timeout = setTimeout(() => reject(new Error('Codex handoff turn timed out')), turnTimeoutMs);
        });
      } catch (error) {
        failure = errorMessage(error);
      } finally {
        clearTimeout(timeout);
        delete record.settle;
      }
      if (terminal && terminal.status !== 'completed') failure ??= terminal.error?.message ?? 'Codex turn ' + terminal.status;
      const output = record.items.filter(({ type }) => type === 'agent_message').at(-1)?.text ?? '';
      turns.push({ prompt, output, items: [...record.items], usage: record.usage, completed: !failure });
      if (failure) break;
    }

    const children: ChildTraces = {};
    const completed = new Set(turns.flatMap(({ items }) => items).filter((item) =>
      item.type === 'subAgentActivity' && item.kind === 'completed').flatMap(({ agentThreadId }) => agentThreadId ? [agentThreadId] : []));
    for (const threadId of completed) {
      try {
        const result = await call<{ thread: { turns: (TerminalTurn & { items: AppServerItem[] })[] } }>('thread/read', { threadId, includeTurns: true });
        const childTurns = result.thread.turns;
        if (childTurns.length) children[threadId] = { status: childTurns.at(-1)!.status,
          items: childTurns.flatMap(({ items }) => items.map(traceItem).filter((item) => item !== null)) };
      } catch {
        // An inaccessible child transcript leaves execution and review content unverified.
      }
    }
    return { sessionId: thread.id, turns, children, failure };
  } finally {
    lines.close();
    server.stdin.end();
    server.kill();
    await closed;
  }
}

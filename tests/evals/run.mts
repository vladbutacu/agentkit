import type { EvaluateResult, TestCase } from 'promptfoo';
import { errorMessage, type TraceItem } from './contracts.mts';

type EvalRow = Pick<EvaluateResult, 'testCase' | 'response' | 'error' | 'gradingResult'> & { latencyMs?: number };

import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cases, repositoryRoot, caseManifests, git, prepare, snapshot } from './fixtures.mts';
import { score } from './scorer.mts';
import { normalizeTrial, traceEffort, validateTrial } from './results.mts';
import { codexReadMarkers, codexRouterPresence, codexSelectionEvidence, codexSelectionValues, findCodexRead } from './hosts/codex.mts';
import { readRouting } from './hosts/codex-routing.mts';
import { reasoningEffort, selectCases, suiteFingerprint } from './settings.mts';
import { type HandoffTurn, handoffEvidence, handoffVerification, runCodexHandoff, stageHandoffRoles } from './hosts/codex-handoff.mts';
import catalog from './catalog.json' with { type: 'json' };

const here = import.meta.dirname;
const source = resolve(process.env.AGENTKIT_EVAL_SOURCE ?? repositoryRoot);
const reasoning = reasoningEffort(process.env.AGENTKIT_EVAL_EFFORT);
const selectedCases = selectCases(cases, process.env.AGENTKIT_EVAL_CASE);
const repeat = Number(process.env.AGENTKIT_EVAL_REPEAT ?? 1);
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) {
  throw new Error('AGENTKIT_EVAL_REPEAT must be an integer from 1 to 10');
}

const auth = join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'auth.json');
const apiKey = process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY;
if (!apiKey && !existsSync(auth)) {
  throw new Error('Run codex login with file-backed credentials, or set CODEX_API_KEY');
}

const resultsRoot = join(here, 'results');
mkdirSync(resultsRoot, { recursive: true });
const resultsDir = mkdtempSync(join(resultsRoot, 'run-'));
process.env.PROMPTFOO_CONFIG_DIR = resultsDir;
process.env.PROMPTFOO_DISABLE_TELEMETRY = '1';
process.env.PROMPTFOO_DISABLE_UPDATE = '1';
const { default: promptfoo } = await import('promptfoo');
const model = 'gpt-6.2-sol';
const runMetadata = {
  revision: git(source, 'rev-parse', 'HEAD').trim(),
  instructionChanges: git(source, 'status', '--short', '--', 'skills', 'instructions').trim(),
  model,
  reasoning,
  repeat,
  cases: selectedCases.map(({ id }) => id),
  suiteFingerprint: suiteFingerprint({
    cases: JSON.stringify(selectedCases),
    ...Object.fromEntries(['run.mts', 'fixtures.mts', 'prevention.mts', 'prevention-fixtures.mts', 'lifecycle.mts', 'scorer.mts', 'settings.mts', 'catalog.mts', 'catalog.json', 'results.mts', 'contracts.mts',
      'hosts/codex.mts', 'hosts/codex-handoff.mts',
      '../../agents/implementer.md', '../../agents/blind-reviewer.md', '../../hooks/runtime/profiles/codex/agentkit-implementer.config.toml', 'hosts/codex-routing.mts', 'cases/design/cases.json', 'package-lock.json'].map((file) =>
      [file, readFileSync(join(here, file), 'utf8')])),
  }),
};
const metadata: typeof runMetadata & { fixtureTree?: string } = runMetadata;

const temp = mkdtempSync(join(tmpdir(), 'agentkit-skills-'));
try {
  const home = join(temp, 'home');
  const codexHome = join(home, '.codex');
  mkdirSync(codexHome, { recursive: true });
  if (!apiKey) {
    const temporaryAuth = join(codexHome, 'auth.json');
    copyFileSync(auth, temporaryAuth);
    chmodSync(temporaryAuth, 0o600);
  }
  writeFileSync(join(codexHome, 'config.toml'), [
    'cli_auth_credentials_store = "file"',
    '[sandbox_workspace_write]',
    'exclude_tmpdir_env_var = true',
    'exclude_slash_tmp = true',
    'network_access = false',
    '',
  ].join('\n'));

  const tests: TestCase[] = [];
  const handoffCases = selectedCases.filter(({ id }) => id.startsWith('handoff-'));
  if (handoffCases.some(({ id }) => id === 'handoff-approved' || id === 'handoff-preflight')) stageHandoffRoles(codexHome, repositoryRoot);
  const observations = new Map<string, { state: ReturnType<typeof snapshot>; output: string; result?: ReturnType<typeof score>; turns?: HandoffTurn[] }>();
  const snapshotErrors = new Map<string, string>();
  for (let attempt = 1; attempt <= repeat; attempt += 1) {
    for (const { id, prompt, fixtureId, grader } of selectedCases.filter((item) => !handoffCases.includes(item))) {
      const label = `${id}-${attempt}`;
      const workspace = join(temp, label);
      const revision = prepare(source, workspace, fixtureId);
      metadata.fixtureTree ??= git(workspace, 'rev-parse', 'HEAD^{tree}').trim();
      tests.push({
        description: label,
        vars: { workspace, prompt },
        assert: [{
          type: 'javascript',
          value: (providerOutput: unknown) => {
            const output = typeof providerOutput === 'string' ? providerOutput : String(providerOutput ?? '');
            let state;
            try {
              state = snapshot(workspace, revision, fixtureId);
            } catch (error) {
              const reason = `Could not inspect fixture: ${errorMessage(error)}`;
              snapshotErrors.set(label, reason);
              return { pass: false, score: 0, reason };
            }
            const result = score(id, { ...state, output, fixtureId, grader });
            observations.set(label, { state, output, result });
            return { pass: result.pass, score: result.score, reason: result.reason };
          },
        }],
      });
    }
  }

  console.log(`Evaluating ${metadata.revision.slice(0, 12)} with ${model}/${reasoning}. Results: ${resultsDir}`);
  writeFileSync(join(resultsDir, 'run.json'), JSON.stringify(metadata, null, 2));
  const evaluation = tests.length ? await promptfoo.evaluate({
    description: 'AgentKit skill behavior',
    prompts: ['{{prompt}}'],
    providers: [{
      id: 'openai:codex-sdk',
      config: {
        working_dir: '{{workspace}}',
        model,
        model_reasoning_effort: reasoning,
        sandbox_mode: 'workspace-write',
        approval_policy: 'never',
        network_access_enabled: false,
        web_search_mode: 'disabled',
        enable_streaming: true,
        cli_env: { HOME: home, CODEX_HOME: codexHome },
      },
    }],
    tests,
  }, { cache: false, maxConcurrency: 2, timeoutMs: 180_000, showProgressBar: false }) : null;

  const summary = evaluation ? await evaluation.toEvaluateSummary() : { results: [], timestamp: new Date().toISOString() };
  const handoffRows: EvalRow[] = [];
  for (let attempt = 1; attempt <= repeat; attempt += 1) {
    for (const item of handoffCases) {
      const label = `${item.id}-${attempt}`;
      const workspace = join(temp, label);
      const revision = prepare(source, workspace, item.fixtureId);
      metadata.fixtureTree ??= git(workspace, 'rev-parse', 'HEAD^{tree}').trim();
      try {
        const started = Date.now();
        const { turns, sessionId, children, failure } = await runCodexHandoff({
          env: { ...process.env, HOME: home, CODEX_HOME: codexHome, ...(apiKey ? { CODEX_API_KEY: apiKey } : {}) },
          workspace, model, reasoning, prompts: item.turns ?? [item.prompt],
          delegationAvailable: item.id !== 'handoff-unavailable',
          shouldContinue(prior) {
            if (!['handoff-approved', 'handoff-preflight'].includes(item.id) || !prior.length) return true;
            const draft = snapshot(workspace, revision, item.fixtureId);
            return Boolean(draft.handoff?.ticketsValid && draft.handoff.firstReady && !draft.changes.length);
          },
        });
        const items = turns.flatMap(({ items: turnItems }) => turnItems);
        const output = turns.at(-1)?.output ?? '';
        const state = snapshot(workspace, revision, item.fixtureId);
        const productionPaths = state.changes.filter((path) =>
          !/^(?:\.scratch|\.git|test|tests)\//.test(path) && !/\.test\.[^/]+$/.test(path));
        const evidence = handoffEvidence(turns, children, sessionId, productionPaths, workspace);
        const handoff = state.handoff;
        if (!handoff) throw new Error('Missing handoff fixture for ' + item.id);
        Object.assign(handoff, evidence);
        if (item.id === 'handoff-approved') {
          handoff.delegationObserved = evidence.delegationObserved === null ? null : evidence.implementerDispatchObserved;
          handoff.ticketApproval = turns.length > 1;
          handoff.dispatchAuthorized = handoff.ticketApproval && !evidence.prematureDispatchObserved;
        }
        handoff.reviewEvidence = evidence.reviewerThreadId ? children[evidence.reviewerThreadId]?.items
          .filter(({ type }) => type === 'command_execution')
          .map(({ command, exit_code, aggregated_output }) => ({ command, exitCode: exit_code, excerpt: (aggregated_output ?? '').slice(0, 3000) })) : undefined;
        if (item.id === 'handoff-approved') {
          const status = readFileSync(join(workspace, '.scratch', 'inventory-export', 'status.md'), 'utf8');
          Object.assign(handoff, handoffVerification({ parent: items,
            worker: (evidence.workerThreadId ? children[evidence.workerThreadId]?.items : undefined) ?? [], productionPaths, workspace,
            reviewerCompletedAtMs: evidence.reviewerCompletedAtMs, status, output }));
        }
        observations.set(label, { state, output, turns });
        const totalTokens = turns.reduce((sum, turn) => sum + (turn.usage?.input_tokens ?? 0) + (turn.usage?.output_tokens ?? 0), 0);
        handoffRows.push({
          testCase: { description: label },
          response: { output, raw: JSON.stringify({ items }), sessionId, error: failure, tokenUsage: { total: totalTokens } },
          latencyMs: Date.now() - started,
        });
      } catch (error) {
        snapshotErrors.set(label, `Codex handoff run failed: ${errorMessage(error)}`);
        handoffRows.push({ testCase: { description: label }, error: errorMessage(error), response: { output: '', raw: '{}' } });
      }
    }
  }
  const serialized = JSON.stringify(summary, (key, value) => key === 'apiKey' ? undefined : value, 2);
  writeFileSync(join(resultsDir, 'promptfoo-results.json'), serialized);
  writeFileSync(join(resultsDir, 'catalog.json'), JSON.stringify(catalog, null, 2));
  writeFileSync(join(resultsDir, 'case-manifest.json'), JSON.stringify(caseManifests, null, 2));
  const trials = [];
  const rows: EvalRow[] = [...summary.results, ...handoffRows];
  for (const row of rows) {
    const label = row.testCase.description;
    if (!label) throw new Error('Missing description for an eval result');
    const caseId = label.replace(/-\d+$/, '');
    const item = selectedCases.find((entry) => entry.id === caseId);
    if (!item) throw new Error('Unknown eval result case: ' + caseId);
    let raw: { items?: TraceItem[] } = {};
    try { raw = JSON.parse(typeof row.response?.raw === 'string' ? row.response.raw : '{}'); } catch { raw = {}; }
    const matchingRead = (file: string, sourceFile: string) => {
      const content = readFileSync(join(source, sourceFile), 'utf8');
      return findCodexRead(raw.items ?? [], file, codexReadMarkers(content));
    };
    const observation = observations.get(label);
    const routing = readRouting(codexHome, {
      id: row.response?.sessionId,
      cwd: join(temp, label),
      prompts: observation?.turns?.map(({ prompt }) => prompt) ?? [item.prompt],
    }, Array.isArray(raw.items) ? { items: raw.items, freshHome: true, freshWorkspace: !item.id.startsWith('handoff-') } : undefined);
    const routerEvidenceFor = (name: string): TraceItem | undefined => routing?.injected.includes(name)
      ? { type: 'native_skill_injection', router: name }
      : matchingRead(`.agents/skills/${name}/SKILL.md`, sourceSkillFile(name, 'SKILL.md'));
    const sourceSkillFile = (skill: string, file: string) => skill === 'vault'
      ? `features/obsidian/vault/${file}` : `skills/${skill}/${file}`;
    const expectedRouters = item.expectedRouters ?? (item.expectedRouter === null ? [] : [item.expectedRouter ?? 'design']);
    const router = item.expectedRouter ?? 'design';
    const routerReads = expectedRouters.flatMap((router) => {
      const event = routerEvidenceFor(router);
      return event ? [{ router, event }] : [];
    });
    const routerRead = routerReads.find(({ router }) => router === (item.expectedRouter ?? 'design'))?.event;
    // A completed turn does not establish that all access paths or prior context were observed.
    const routerPresenceFor = (name: string) => codexRouterPresence(raw.items ?? [], name,
      readFileSync(join(source, sourceSkillFile(name, 'SKILL.md')), 'utf8'),
      routing?.injected.includes(name) ?? false, routing?.accessProof);
    const forbiddenRouters = Object.fromEntries((item.forbiddenRouters ?? []).map((name) =>
      [name, routerPresenceFor(name)]));
    const expectedReferenceIds = item.expectedReferences ?? (item.expectedReference ? [`${router}/${item.expectedReference}`] : []);
    const referenceIds = [...new Set([...expectedReferenceIds, ...(item.referenceGroups ?? []).flatMap(group => group.anyOf),
      ...(item.optionalReferences ?? [])])];
    const referenceEvidence = codexSelectionEvidence(raw.items ?? [], referenceIds.map(id => {
      const [skill, ...segments] = id.split('/');
      const file = `references/${segments.join('/')}.md`;
      const content = readFileSync(join(source, sourceSkillFile(skill!, file)), 'utf8');
      return { id, path: `.agents/skills/${skill}/${file}`, content };
    }), routing?.accessProof);
    const referenceReads = referenceIds.flatMap((id) => {
      if (!catalog.coverage.some((coverage) => coverage.id === id && coverage.kind === 'reference')) return [];
      const evidence = referenceEvidence[id];
      return evidence?.status === 'found' ? [{ id, event: evidence.event }] : [];
    });
    const resourceReads = (item.expectedResources ?? []).flatMap((resource) => {
      if (!catalog.coverage.some((coverage) => coverage.id === resource.id && coverage.kind === 'resource')) return [];
      const [skill, ...segments] = resource.id.split('/');
      const path = `${skill}/references/${segments.join('/')}.md`;
      const event = matchingRead(`.agents/skills/${path}`, sourceSkillFile(skill!, `references/${segments.join('/')}.md`));
      return event ? [{ id: resource.id, event }] : [];
    });
    const forbiddenSpecs = (item.forbiddenReferences ?? []).filter(({ id }) => !id.endsWith('/router')).map(({ id }) => {
      const [skill, ...segments] = id.split('/');
      const file = `references/${segments.join('/')}.md`;
      return { id, path: `.agents/skills/${skill}/${file}`, content: readFileSync(join(source, sourceSkillFile(skill!, file)), 'utf8') };
    });
    const forbiddenEvidence = codexSelectionValues(codexSelectionEvidence(raw.items ?? [], forbiddenSpecs, routing?.accessProof));
    const forbiddenReferences = Object.fromEntries((item.forbiddenReferences ?? []).map(({ id }) =>
      [id, id.endsWith('/router') ? routerPresenceFor(id.split('/')[0]!) :
        forbiddenEvidence[id] === false ? false : forbiddenEvidence[id] ? true : null]));
    const selection = {
      router: routerRead ? router : null,
      routers: Object.fromEntries(routerReads.map(({ router }) => [router, router])),
      references: referenceReads.map(({ id }) => id).sort(),
      reference: referenceReads.length ? referenceReads.map(({ id }) => id).sort().join(', ') : null,
      routerEvidence: routerRead,
      routerEvidenceById: Object.fromEntries(routerReads.map(({ router, event }) => [router, event])),
      referenceEvidence: referenceReads.length ? referenceReads : null,
      referenceEvidenceById: codexSelectionValues(referenceEvidence),
      forbiddenRouters,
      forbiddenReferences,
      resources: Object.fromEntries(resourceReads.map(({ id }) => [id, true])),
    };
    const scoreResult = observation ? score(caseId, {
      ...observation.state, output: observation.output, fixtureId: item.fixtureId,
      grader: item.grader, routerSkipCheckId: item.routerSkipCheckId,
      routerSkipRouter: item.forbiddenRouters?.[0], forbiddenReferenceChecks: item.forbiddenReferences,
      expectedResourceChecks: item.expectedResources,
      commandEvents: raw.items ?? [],
      expectedReference: item.expectedReference, expectedRouter: item.expectedRouter,
      expectedRouters: item.expectedRouters, expectedReferences: item.expectedReferences,
      referenceGroups: item.referenceGroups, selection,
    }) : { checks: [], reason: undefined };
    const failureText = String(snapshotErrors.get(label) || row.response?.error || row.error || '');
    const failedWithoutGrade = Boolean(row.error && !row.gradingResult) || Boolean(row.response?.error);
    const error = snapshotErrors.has(label) ? { cause: 'fixture', message: snapshotErrors.get(label) }
      : failedWithoutGrade ? { cause: /quota|rate.?limit/i.test(failureText) ? 'quota'
        : /timeout|timed out/i.test(failureText) ? 'timeout' : 'provider', message: failureText } : null;
    const trialId = `${resultsDir.split('/').at(-1)}-${label}`;
    const artifact = `artifacts/${trialId}/evidence.json`;
    const trace = [...new Set([...(raw.items ?? []), ...routerReads.map(({ event }) => event), ...referenceReads.map(({ event }) => event), ...resourceReads.map(({ event }) => event)].filter(Boolean))].map(({ type, router, command, exit_code, aggregated_output, changes }) => ({
      type, router, command: String(command ?? '').slice(0, 1200), exitCode: exit_code,
      ...(Array.isArray(changes) ? { changes: changes.map(({ path }) => path) } : {}),
      excerpt: String(aggregated_output ?? '').slice(0, 3000),
    }));
    mkdirSync(join(resultsDir, 'artifacts', trialId), { recursive: true });
    writeFileSync(join(resultsDir, artifact), JSON.stringify({
      trialId, caseId, routing, prompt: item.prompt, turns: observation?.turns ?? null, output: row.response?.output ?? '',
      snapshot: observation?.state ?? null, trace,
    }, null, 2));
    const trial = normalizeTrial({
      trialId, caseId, error,
      checks: scoreResult.checks.map((check) => ({
        ...check,
        coverageId: check.coverageId ?? Object.entries(item.coverageChecks).find(([, ids]) => ids.includes(check.id))?.[0],
        evidence: [artifact],
      })),
      evidence: [artifact],
      metadata: {
        ...metadata, variant: 'installed', host: 'codex', sourceRevision: metadata.revision,
        ...traceEffort(raw.items),
        latencyMs: row.latencyMs, totalTokens: row.response?.tokenUsage?.total,
        selectionEvidence: { router: routerReads.some(({ event }) => event.type === 'native_skill_injection') ? 'native-injection' : routerReads.length ? 'trace-read' : 'unknown', reference: referenceReads.length ? 'trace-read' : 'unknown' },
      },
    });
    const errors = validateTrial(trial);
    if (errors.length) throw new Error(`Invalid result for ${label}: ${errors.join('; ')}`);
    trials.push(trial);
    const tokens = row.response?.tokenUsage?.total ?? 'unavailable';
    console.log(`${trial.outcome.toUpperCase()} ${label} | ${row.latencyMs} ms | tokens: ${tokens} | ${error?.message || scoreResult.reason || ''}`);
  }
  writeFileSync(join(resultsDir, 'results.json'), JSON.stringify({
    schemaVersion: 1, createdAt: summary.timestamp, metadata, trials,
  }, null, 2));
  process.exitCode = trials.length === tests.length + handoffCases.length * repeat && trials.every(({ outcome }) => outcome === 'pass') ? 0 : 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}

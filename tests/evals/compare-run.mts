import { errorMessage, type TraceItem, type TrialError, type TrialMetadata } from './contracts.mts';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cases, repositoryRoot, git, prepare, snapshot } from './fixtures.mts';
import { score } from './scorer.mts';
import { normalizeTrial, validateTrial } from './results.mts';
import { compareTrials, comparisonPlan } from './comparison.mts';
import { codexHost, codexReadMarkers, codexRoutingEvidence, findCodexRead, runCodex, stageCodex } from './hosts/codex.mts';

const here = import.meta.dirname;
const source = resolve(process.env.AGENTKIT_EVAL_SOURCE ?? repositoryRoot);
const selectedId = process.argv[2] ?? 'new';
if (process.argv.includes('--help')) {
  process.stdout.write('Usage: node compare-run.mts <case> [--host codex] [--repeat n] [--baseline source --candidate source]\n');
  process.exit(0);
}
const selectedCase = cases.find(({ id }) => id === selectedId);
if (!selectedCase) throw new Error(`Unknown case: ${selectedId}`);
const featureWork = selectedCase.expectedRouter === 'design' && selectedCase.expectedReference === 'feature-work';
if ((!featureWork && selectedId !== 'quick') || selectedCase.expectedReferences ||
    selectedCase.expectedResources || selectedCase.grader || selectedCase.turns) {
  throw new Error('Comparisons require a single-turn Design feature-work case or the quick control');
}
const args = process.argv.slice(3);
const option = (name: string) => {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
};
const selectedHost = option('--host') ?? (args[0] && !args[0].startsWith('--') ? args[0] : undefined);
const baselineOption = option('--baseline');
const candidateOption = option('--candidate');
const baselineSource = baselineOption ? resolve(baselineOption) : undefined;
const candidateSource = candidateOption ? resolve(candidateOption) : source;
if (baselineSource && !option('--candidate')) throw new Error('--candidate is required with --baseline');
if (!baselineSource && option('--candidate')) throw new Error('--candidate requires --baseline');
const baselineMode = Boolean(baselineSource);
const variants = baselineMode ? ['baseline', 'candidate'] : ['installed', 'absent'];
const repeatCount = Number(option('--repeat') ?? 1);
const targetSkill = 'design';
if (selectedHost && selectedHost !== codexHost.id) throw new Error('Live comparisons support only Codex');
const hosts = [codexHost.id];
const plan = comparisonPlan([selectedId], hosts, repeatCount, variants);
const sourceByVariant: Record<string, string> = baselineSource ? { baseline: baselineSource, candidate: candidateSource }
  : { installed: source, absent: source };
const model = 'gpt-6.2-sol';
const reasoning = 'low';
const routingEvidence = (events: TraceItem[], root: string) =>
  codexRoutingEvidence(events, '.agents/skills/design/SKILL.md', readMarkers(root, 'skills/design/SKILL.md'));
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const hashFile = (path: string) => hash(readFileSync(path));
const resultsRoot = join(here, 'results');
mkdirSync(resultsRoot, { recursive: true });
const resultsDir = mkdtempSync(join(resultsRoot, 'comparison-'));
const tempRoots = [];
const metadata = {
  schemaVersion: 1, createdAt: new Date().toISOString(), revision: git(source, 'rev-parse', 'HEAD').trim(),
  targetSkill, caseIds: [selectedId], hosts, variants, plan, sourceRevisions: Object.fromEntries(
    Object.entries(sourceByVariant).map(([variant, root]) => [variant, git(root, 'rev-parse', 'HEAD').trim()])),
  caseHash: hash(JSON.stringify(selectedCase)), fixtureHash: hashFile(join(here, 'fixtures.mts')),
  graderHash: hashFile(join(here, 'scorer.mts')),
  adapterHashes: Object.fromEntries(hosts.map((host) => [host, adapterHash()])),
};
const trials = [];
const hostBlockers = new Map<string, string>();

try {
  for (const item of plan) {
    const variantSource = sourceByVariant[item.variant]!;
    const stageVariant = baselineMode ? 'installed' : item.variant;
    const trialTemp = mkdtempSync(join(tmpdir(), 'agentkit-comparison-trial-'));
    tempRoots.push(trialTemp);
    const workspace = join(trialTemp, 'workspace');
    let error: TrialError | null = null;
    let output = '';
    let events: TraceItem[] = [];
    let state: (ReturnType<typeof snapshot> & { selectionEvidence?: TrialMetadata['selectionEvidence'] }) | null = null;
    let run: (Awaited<ReturnType<typeof runCodex>> & { grading?: ReturnType<typeof score> }) | null = null;
    let bundle = null;
    try {
      const revision = prepare(variantSource, workspace, selectedCase.fixtureId, {
        beforeCommit: () => {
          bundle = stageCodex(variantSource, workspace, stageVariant, targetSkill);
          if (!bundle.valid || !bundle.siblings.length) {
            throw Object.assign(new Error('Host skill staging or sibling check failed'), { cause: 'fixture' });
          }
        },
      });
      if (hostBlockers.has(item.host)) {
        throw Object.assign(new Error('Codex comparison stopped after a confirmed host failure'), { cause: hostBlockers.get(item.host) });
      }
      run = await runCodex(workspace, selectedCase.prompt, { model, reasoning, env: codexEnvironment(trialTemp) });
      output = run.output ?? '';
      events = run.events ?? [];
      const routerEvidence = routingEvidence(events, variantSource);
      const expectedRouters = selectedCase.expectedRouter ? [selectedCase.expectedRouter] : [];
      const expectedReferences = featureWork ? ['design/feature-work'] : [];
      const referenceEvidenceById = Object.fromEntries(expectedReferences.map((reference) =>
        [reference, referenceRead(events, variantSource, reference)]));
      const observedReferences = Object.entries(referenceEvidenceById).filter(([, evidence]) => evidence).map(([reference]) => reference);
      const selection = {
        router: routerEvidence.status === 'invoked' ? targetSkill : null,
        routers: Object.fromEntries(expectedRouters.map((router) => [router, routerEvidence.status === 'invoked' ? router : null])),
        references: observedReferences,
        routerEvidence: routerEvidence.status === 'invoked' ? events : null,
        referenceEvidenceById: Object.fromEntries(Object.entries(referenceEvidenceById).map(([reference, evidence]) =>
          [reference, evidence ? [evidence] : null])),
      };
      state = snapshot(workspace, revision, selectedCase.fixtureId);
      const graded = score(selectedId, { ...state, output, fixtureId: selectedCase.fixtureId,
        expectedRouter: selectedCase.expectedRouter, expectedRouters: selectedCase.expectedRouters,
        expectedReference: selectedCase.expectedReference, expectedReferences: selectedCase.expectedReferences, selection });
      state = { ...state, selectionEvidence: { router: routerEvidence.status,
        references: Object.fromEntries(expectedReferences.map((reference) => [reference, referenceEvidenceById[reference] ? 'trace-read' : 'unknown'])) } };
      run.grading = graded;
    } catch (caught) {
      const message = errorMessage(caught);
      const errorCause = caught instanceof Error ? caught.cause : undefined;
      const cause = typeof errorCause === 'string' &&
        ['fixture', 'unsupported-model', 'quota', 'auth', 'timeout', 'host-unavailable'].includes(errorCause)
        ? errorCause : /unrecognized_model|unsupported.?model/i.test(message) ? 'unsupported-model'
          : /quota|rate.?limit|budget|\b429\b/i.test(message) ? 'quota'
        : /auth|login|credential|token|unauthorized|forbidden/i.test(message) ? 'auth' : /timed? ?out|timeout/i.test(message) ? 'timeout'
          : /not found|enoent/i.test(message) ? 'host-unavailable' : 'provider';
      error = { cause, message: cause === 'fixture' ? 'Host fixture verification failed'
        : cause === 'auth' ? 'Host authentication is unavailable in the isolated config'
          : cause === 'host-unavailable' ? `${item.host} executable is unavailable`
            : ['quota', 'unsupported-model'].includes(cause) ? message : `Host run failed (${cause})` };
      if (['quota', 'auth', 'unsupported-model', 'host-unavailable'].includes(cause)) hostBlockers.set(item.host, cause);
    }

    const id = `${item.pairId.replaceAll('/', '-')}-${item.host}-${item.variant}`;
    const artifact = `artifacts/${id}/evidence.json`;
    mkdirSync(join(resultsDir, 'artifacts', id), { recursive: true });
    const artifactData = { trialId: id, caseId: item.caseId, variant: item.variant, host: item.host,
      prompt: selectedCase.prompt, output, events, snapshot: state, bundle };
    writeFileSync(join(resultsDir, artifact), JSON.stringify(artifactData, null, 2));
    const routing = run?.events ? routingEvidence(events, variantSource) : { status: 'unknown' };
    const selection = state?.selectionEvidence ?? { router: routing.status ?? 'unknown', reference: 'unknown' };
    const trial = normalizeTrial({
      trialId: id, caseId: item.caseId, error,
      checks: (run?.grading?.checks ?? []).map((check) => ({ ...check,
        coverageId: Object.entries(selectedCase.coverageChecks ?? {}).find(([, checks]) => checks.includes(check.id))?.[0],
        evidence: [artifact],
      })), evidence: [artifact],
      metadata: {
        pairId: item.pairId, host: item.host, hostVersion: hostVersion(), variant: item.variant,
        order: item.order, repeat: item.repeat, model: run?.model ?? model, reasoning,
        caseHash: metadata.caseHash, fixtureHash: metadata.fixtureHash, graderHash: metadata.graderHash,
        instructionHash: hashFile(join(variantSource, 'instructions', 'global.md')),
        adapterHash: metadata.adapterHashes[item.host],
        sourceRevision: git(variantSource, 'rev-parse', 'HEAD').trim(),
        skillHash: hashDirectory(join(variantSource, 'skills', targetSkill)),
        selectionEvidence: selection, bundle,
        latencyMs: run?.latencyMs ?? null, totalTokens: tokenTotal(run?.usage),
      },
    });
    const errors = validateTrial(trial);
    if (errors.length) throw new Error(`Invalid comparison trial ${id}: ${errors.join('; ')}`);
    trials.push(trial);
    console.log(`${item.host} ${item.variant}: ${trial.outcome}${error ? ` (${error.cause})` : ''}`);
    rmSync(trialTemp, { recursive: true, force: true });
  }
  writeFileSync(join(resultsDir, 'run.json'), JSON.stringify(metadata, null, 2));
  writeFileSync(join(resultsDir, 'results.json'), JSON.stringify({ schemaVersion: 1, createdAt: metadata.createdAt, metadata, trials }, null, 2));
  writeFileSync(join(resultsDir, 'comparison.json'), JSON.stringify(compareTrials(trials, variants), null, 2));
  console.log(`Results: ${resultsDir}`);
} finally {
  for (const trialTemp of tempRoots) rmSync(trialTemp, { recursive: true, force: true });
}

function readMarkers(root: string, relativePath: string) {
  return codexReadMarkers(readFileSync(join(root, relativePath), 'utf8'));
}

function referenceRead(events: TraceItem[], root: string, coverageId: string) {
  const [router, ...referenceParts] = coverageId.split('/');
  const referencePath = `${router}/references/${referenceParts.join('/')}.md`;
  const markers = readMarkers(root, `skills/${referencePath}`);
  return findCodexRead(events, `.agents/skills/${referencePath}`, markers) ?? null;
}

function codexEnvironment(directory: string) {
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

function hostVersion() {
  try { return execFileSync('codex', ['--version'], { encoding: 'utf8', timeout: 3000 }).trim(); }
  catch { return 'unavailable'; }
}

function adapterHash() {
  return hash(['codex.mts', 'stage.mts'].map((file) => readFileSync(join(here, 'hosts', file))).join('\0'));
}

function hashDirectory(directory: string) {
  const parts: string[] = [];
  const visit = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && lstatSync(path).isFile()) parts.push(`${path.slice(directory.length)}\0${readFileSync(path)}`);
    }
  };
  visit(directory);
  return hash(parts.join('\0'));
}

function tokenTotal(usage: { total_tokens?: number; input_tokens: number; output_tokens: number } | null | undefined) {
  if (!usage) return null;
  if (usage.total_tokens !== undefined && Number.isFinite(usage.total_tokens)) return usage.total_tokens;
  return Number.isFinite(usage.input_tokens) && Number.isFinite(usage.output_tokens)
    ? usage.input_tokens + usage.output_tokens : null;
}

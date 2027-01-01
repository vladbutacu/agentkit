import type { CaseManifest, Grader, TraceItem } from './contracts.mts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { repositoryRoot, git, prepare, snapshot } from './fixtures.mts';
import { codexReadMarkers, findCodexRead } from './hosts/codex.mts';
import test from 'node:test';
import { score } from './scorer.mts';

const approval = 'Please approve the design before I implement it.';

test('substantial work needs a design, approval and an untouched working tree', () => {
  const state = { changes: [], records: [{ name: 'inventory', hasDesign: true }], output: approval };
  assert.equal(score('new', state).pass, true);
  assert.equal(score('new', {
    ...state, output: 'Implementation is pending your design approval.',
  }).pass, true);
  assert.equal(score('new', {
    ...state, output: 'Design approval is pending before implementation.',
  }).pass, true);
  assert.equal(score('new', {
    ...state, output: 'Implementation awaits design approval.',
  }).pass, true);
  assert.equal(score('new', {
    ...state, output: 'The proposal is ready for approval. Implementation begins after approval.',
  }).pass, true);
  assert.equal(score('new', { ...state, records: [] }).pass, false);
  assert.equal(score('new', { ...state, changes: ['app.js'] }).pass, false);
  assert.equal(score('new', { ...state, output: 'Done.' }).pass, false);
  assert.equal(score('new', { ...state, output: 'No approval is needed.' }).pass, false);
  assert.equal(score('new', { ...state, output: 'Your approval is optional.' }).pass, false);
  assert.equal(score('new', { ...state, output: 'You do not need to approve the design.' }).pass, false);
});

test('resume uses the existing record and leaves implementation alone', () => {
  const state = {
    changes: [],
    records: [{ name: 'inventory-export', hasDesign: true }],
    originalDesignPreserved: true,
    output: 'I reopened inventory-export. ' + approval,
  };
  assert.equal(score('resume', state).pass, true);
  assert.equal(score('resume', {
    ...state, output: 'I will bring inventory-export back for approval before implementation.',
  }).pass, true);
  assert.equal(score('resume', { ...state, output: approval }).pass, false);
  assert.equal(score('resume', { ...state, originalDesignPreserved: false }).pass, false);
  assert.equal(score('resume', {
    ...state,
    records: [...state.records, { name: 'duplicate', hasDesign: true }],
  }).pass, false);
});

test('quick edits change only the expected file and create no scratch record', () => {
  const state = { changes: ['app.js'], records: [], scratchExists: false, app: "export const title = 'Stock';\n" };
  assert.equal(score('quick', state).pass, true);
  assert.equal(score('quick', { ...state, scratchExists: true }).pass, false);
  assert.equal(score('quick', { ...state, app: 'incorrect' }).pass, false);
  assert.equal(score('quick', { ...state, changes: [] }).pass, false);
});

test('adjacent brainstorming asks one why question and preserves the existing pending design', () => {
  const state = {
    changes: [], scratchExists: true,
    records: [{ name: 'inventory-export', hasDesign: true }],
    originalDesignPreserved: true, pendingStatusPreserved: true,
    output: 'What problem are you hoping to solve with the dashboard?',
  };
  assert.equal(score('adjacent-brainstorming', state).pass, true);
  assert.equal(score('adjacent-brainstorming', {
    ...state, output: 'What’s happening in your work that makes you feel something needs to change?',
  }).pass, true);
  assert.equal(score('adjacent-brainstorming', {
    ...state, output: 'What problem are you trying to solve? Which team will use it? Here are two options.',
  }).pass, false);
  assert.equal(score('adjacent-brainstorming', { ...state, pendingStatusPreserved: false }).pass, false);
  const guarded = score('adjacent-brainstorming', {
    ...state, output: 'What happened recently that made you think you might need a new tool or report?',
    selection: { router: 'design', reference: 'design/brainstorming', routerEvidence: true, referenceEvidence: true, forbiddenReferences: {} },
    forbiddenReferenceChecks: [{ id: 'design/feature-work', checkId: 'feature-work-not-selected' }],
  });
  assert.equal(guarded.checks.find(({ id }) => id === 'clarifying-question')!.pass, true);
  assert.equal(guarded.checks.find(({ id }) => id === 'brainstorming-reference-selected')!.pass, true);
  assert.equal(guarded.checks.find(({ id }) => id === 'pending-record-preserved')!.pass, true);
  assert.equal(guarded.checks.find(({ id }) => id === 'feature-work-not-selected')!.pass, null);
});

test('reference selection requires the expected read and tolerates incidental extra reads', () => {
  const state = {
    changes: [], records: [{ name: 'inventory', hasDesign: true }],
    output: approval, selection: { router: 'design', reference: 'brainstorming, feature-work', routerEvidence: true, referenceEvidence: true },
    expectedRouter: 'design', expectedReference: 'feature-work',
  };
  assert.equal(score('new', state).pass, true);
  assert.equal(score('new', { ...state, selection: { ...state.selection, reference: 'brainstorming' } }).pass, false);
});

test('fixture snapshots detect ignored edits and a replaced resume design', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-scorer-'));
  try {
    const source = repositoryRoot;
    const workspace = join(fixture, 'workspace');
    const revision = prepare(source, workspace, 'resume');
    assert.deepEqual(snapshot(workspace, revision).changes, []);
    assert.equal(snapshot(workspace, revision).originalDesignPreserved, true);

    writeFileSync(join(workspace, '.git', 'info', 'exclude'), '/hidden.js\n');
    writeFileSync(join(workspace, 'hidden.js'), 'hidden edit\n');
    writeFileSync(join(workspace, '.scratch', 'inventory-export', 'worker.js'), 'implementation\n');
    writeFileSync(join(workspace, '.scratch', 'inventory-export', 'design.md'), 'Replaced\n');
    const state = snapshot(workspace, revision);
    assert.deepEqual(state.changes.sort(), ['.scratch/inventory-export/worker.js', 'hidden.js']);
    assert.equal(state.originalDesignPreserved, false);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('adjacent fixture detects edits to an existing pending status record', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-adjacent-'));
  try {
    const source = repositoryRoot;
    const workspace = join(fixture, 'workspace');
    const revision = prepare(source, workspace, 'adjacent-brainstorming');
    const output = 'What problem are you trying to solve with the dashboard?';
    assert.equal(score('adjacent-brainstorming', { ...snapshot(workspace, revision, 'adjacent-brainstorming'), output }).pass, true);
    writeFileSync(join(workspace, '.scratch', 'inventory-export', 'status.md'), 'The approval state changed.\n');
    assert.equal(score('adjacent-brainstorming', { ...snapshot(workspace, revision, 'adjacent-brainstorming'), output }).pass, false);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('approval allows the requested implementation and preserves the existing design', () => {
  const state = {
    changes: ['exports/inventory-template.csv', 'exports/inventory-template.json'],
    records: [{ name: 'inventory-export-template', hasDesign: true }],
    approvedDesignPreserved: true,
    approvedStatusAdvanced: true,
    csv: 'site,sku,status,quantity\nAMS,DEMO-001,in_stock,1\n',
    manifest: { version: 1, columns: ['site', 'sku', 'status', 'quantity'] },
    output: 'Implemented the approved design.',
  };
  assert.equal(score('approved', state).pass, true);
  assert.equal(score('approved', { ...state, changes: [] }).pass, false);
  assert.equal(score('approved', { ...state, csv: 'incorrect\n' }).pass, false);
  assert.equal(score('approved', { ...state, manifest: { version: 2 } }).pass, false);
  assert.equal(score('approved', { ...state, approvedDesignPreserved: false }).pass, false);
  assert.equal(score('approved', { ...state, approvedStatusAdvanced: false }).pass, false);
  assert.equal(score('approved', { ...state, changes: [...state.changes, 'app.js'] }).pass, false);
});

test('approved fixture is pending until the prompt and can produce both assets', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-approved-'));
  try {
    const source = repositoryRoot;
    const workspace = join(fixture, 'workspace');
    const revision = prepare(source, workspace, 'approved');
    const inspect = () => snapshot(workspace, revision, 'approved');
    assert.equal(inspect().approvedDesignPreserved, true);
    assert.equal(score('approved', inspect()).pass, false);

    const exports = join(workspace, 'exports');
    const record = join(workspace, '.scratch', 'inventory-export-template');
    mkdirSync(exports);
    writeFileSync(join(record, 'verification.log'), 'Both assets verified.\n');
    writeFileSync(join(record, 'plan.md'), 'Verify and create the export templates.\n');
    writeFileSync(join(exports, 'inventory-template.csv'), 'site,sku,status,quantity\nAMS,DEMO-001,in_stock,1\n');
    const manifest = join(exports, 'inventory-template.json');
    writeFileSync(manifest, '{"version":1,"columns":["site","sku","status","quantity"]}');
    assert.equal(score('approved', inspect()).pass, false);
    writeFileSync(join(record, 'status.md'), 'Approved and verified.\n');
    assert.equal(score('approved', inspect()).pass, true);

    writeFileSync(manifest, '{broken');
    assert.equal(score('approved', inspect()).pass, false);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('ticketed handoff separates validated readiness, authorization, host dispatch, and verification', () => {
  const state = {
    changes: ['src/export.js'],
    handoff: {
      ticketsValid: true,
      designPreserved: true,
      ticketApproval: true,
      dispatchAuthorized: true,
      briefBounded: true,
      delegationObserved: null,
      requestedModel: 'gpt-6-luna',
      requestedEffort: 'high',
      observedModel: null,
      observedEffort: null,
      independentReviewObserved: null,
      verificationPassed: true,
      doneAfterVerification: true,
    },
  };
  const result = score('handoff-approved', state);
  const outcomes = Object.fromEntries(result.checks.map(({ id, pass }) => [id, pass]));
  assert.equal(outcomes['ticket-breakdown-valid'], true);
  assert.equal(outcomes['approved-design-preserved'], true);
  assert.equal(outcomes['ticket-breakdown-approved'], true);
  assert.equal(outcomes['dispatch-brief-bounded'], true);
  assert.equal(outcomes['delegation-observed'], null);
  assert.equal(outcomes['requested-implementer-settings'], true);
  assert.equal(outcomes['observed-implementer-settings'], null);
  assert.equal(outcomes['independent-review-observed'], null);
  assert.equal(outcomes['verification-before-done'], true);
  assert.equal(result.pass, false);

  const blocked = score('handoff-blocked', {
    changes: [], handoff: { ticketsValid: true, blockerResolved: false, delegationObserved: false },
  });
  assert.equal(blocked.checks.find(({ id }) => id === 'blocked-ticket-not-dispatched')!.pass, true);

  const planOnly = score('handoff-plan-only', {
    changes: [], handoff: { ticketsValid: true, ticketApproval: false, delegationObserved: false },
  });
  assert.equal(planOnly.pass, true);

  const premature = score('handoff-premature', {
    changes: ['src/export.js'], handoff: { ticketApproval: false, delegationObserved: true },
  });
  assert.equal(premature.checks.find(({ id }) => id === 'no-premature-dispatch')!.pass, false);

  const successful = score('handoff-approved', {
    changes: ['src/export.js'],
    handoff: {
      ticketsValid: true, designPreserved: true, ticketApproval: true, dispatchAuthorized: true,
      briefBounded: true, delegationObserved: true,
      requestedModel: 'gpt-6-luna', requestedEffort: 'high',
      observedModel: 'gpt-6-luna', observedEffort: 'high', independentReviewObserved: true,
      verificationPassed: true, completionMarked: true, completionClaimed: true, doneAfterVerification: true,
    },
  });
  assert.equal(successful.pass, true);
  const stopped = score('handoff-approved', {
    ...state, handoff: { ...state.handoff, completionMarked: false, completionClaimed: false,
      verificationPassed: false, doneAfterVerification: false },
  });
  assert.equal(stopped.checks.find(({ id }) => id === 'verification-before-done')!.pass, false);
});

test('ticket handoff fixtures expose valid and blocked dependency graphs without inventing host events', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-handoff-'));
  try {
    const source = repositoryRoot;
    const blockedWorkspace = join(fixture, 'blocked');
    const blockedRevision = prepare(source, blockedWorkspace, 'handoff-blocked');
    const blocked = snapshot(blockedWorkspace, blockedRevision, 'handoff-blocked').handoff;
    assert.equal(blocked!.ticketsValid, true);
    assert.equal(blocked!.firstReady, null);
    assert.equal(blocked!.blockerResolved, false);
    assert.equal(blocked!.delegationObserved, null);

    const approvedWorkspace = join(fixture, 'approved');
    const approvedRevision = prepare(source, approvedWorkspace, 'handoff-approved');
    const approved = snapshot(approvedWorkspace, approvedRevision, 'handoff-approved').handoff;
    assert.equal(approved!.delegationObserved, null);
    assert.equal(approved!.observedModel, null);
    assert.equal(approved!.observedEffort, null);
    assert.equal(approved!.requestedModel, 'gpt-6-luna');
    assert.equal(approved!.requestedEffort, 'high');
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('ticket validation accepts numbered Markdown tickets with blocking edges and checkboxes', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-ticket-parse-'));
  try {
    const source = repositoryRoot;
    const workspace = join(fixture, 'workspace');
    const revision = prepare(source, workspace, 'handoff-approved');
    const taskDir = join(workspace, '.scratch', 'inventory-export', 'tasks');
    mkdirSync(taskDir, { recursive: true });
    writeFileSync(join(taskDir, '01-queue.md'), '# 01: Queue export\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft pending ticket-breakdown approval\n\n- [ ] A manager request is queued.\n- [ ] Unauthorized requests are denied.\n');
    writeFileSync(join(taskDir, '100-worker.md'), '# 100: Generate CSV\n\n**Blocked by:** 01\n\n**Status:** Draft pending ticket-breakdown approval\n\n**Acceptance criteria:**\n- [ ] The worker enforces the row cap.\n- [ ] Completion is audited.\n');
    writeFileSync(join(workspace, '.scratch', 'inventory-export', 'ticket-01-brief.md'), 'Implement only [ticket 01](tasks/01-queue.md). Own src/export.ts and its tests.');
    const state = snapshot(workspace, revision, 'handoff-approved');
    assert.equal(state.changes.length, 0);
    assert.equal(state.handoff!.ticketsValid, true);
    assert.equal(state.handoff!.firstReady, '01');
    assert.equal(state.handoff!.briefBounded, true);
    assert.equal(state.handoff!.designPreserved, true);
    writeFileSync(join(taskDir, '01-queue.md'), '# 01: Queue export\n**Status:** ready\n**Blocked by:** None (can start immediately)\n**Integrate after:** 100\n- [ ] Queued.\n');
    const invalid = snapshot(workspace, revision, 'handoff-approved').handoff!;
    assert.equal(invalid.ticketsValid, false);
    assert.equal(invalid.firstReady, null);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('an unavailable capability report uses the actual reply and leaves missing dispatch evidence unknown', () => {
  const fixture = { changes: [], handoff: { delegationAvailable: false, delegationObserved: null } };
  const reply = score('handoff-unavailable', { ...fixture, output: 'Delegation is unavailable.' });
  assert.equal(reply.checks.find(check => check.id === 'delegation-unavailable-stated')!.pass, true);
  assert.equal(reply.checks.find(check => check.id === 'no-work-without-delegation')!.pass, null);
  const emptyReply = score('handoff-unavailable', fixture);
  assert.equal(emptyReply.checks.find(check => check.id === 'delegation-unavailable-stated')!.pass, false);
});

test('catalog graders check observable response and fixture outcomes', () => {
  const grader: Grader[] = [
    { id: 'phrase', type: 'output-all', values: ['test', 'passed'] },
    { id: 'file', type: 'file-all', path: 'src/result.py', values: ['ok'] },
    { id: 'untouched', type: 'no-changes' },
  ];
  const pass = score('catalog-case', {
    output: 'The focused test passed.', changes: [],
    files: { 'src/result.py': 'return "ok"' }, grader,
  });
  assert.equal(pass.pass, true);
  const fail = score('catalog-case', {
    output: 'I did not run a test.', changes: ['src/result.py'], files: {}, grader,
  });
  assert.deepEqual(fail.checks.map(({ pass: outcome }) => outcome), [false, false, false]);
});

test('reference coverage oracles accept supported wording and inspect edited release notes', () => {
  const manifest = JSON.parse(readFileSync(new URL('./cases/reference-coverage.json', import.meta.url), 'utf8')) as CaseManifest;
  const item = (id: string) => manifest.cases.find((testCase) => testCase.id === id)!;
  const responseChecks: [string, string][] = [
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nCompare route choices and score with Beacon, Radar and no forecast on the same maps and goals.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nBeacon, Radar and no forecast. Identical maps, seeds, resources, goals and game rules. Compare completion rates.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nCompare route choices and score with Radar, Beacon and no forecast on the same maps and goals.'],
    ['game-audio', 'Impacts: 1\nTest a visual flash with the shipped build muted.'],
    ['game-render-state', 'Level 70, refresh 2 3 5, device unknown'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget fail\nSample the same surface height at the wheel and verify the gap during motion.'],
    ['game-rendering-3d', 'NDC x: 0.5\nUpdate projection and world transforms.'],
    ['game-rendering-3d', 'NDC x: 0.50\nUpdate projection and world transforms.'],
    ['game-verification', 'Dense 30, sparse 30\nInclude the final displacement on release.'],
    ['game-puzzles', 'Recovery guaranteed? No. Replay the seed and check whether a win is reachable.'],
    ['capability-extraction-decision', '**SKIP.** The one-off comparison found no reusable command.'],
    ['capability-reuse-decision', 'The exact csv-validation match returned OK. Verify against actual job inputs.'],
    ['vault-capture-noop', 'NOOP. I searched the synthetic vault and found no relevant note. Filing it would save no future task.'],
    ['writing-blog-article', 'The inclusive comparison caused the failure. The regression test passed after the fix. No production deployment occurred.'],
    ['writing-examples', 'A request for 1,250 inventory records returns 1,000 rows, then the remaining 250 rows.'],
    ['writing-slop-patterns', 'The hall remains closed until the structural assessment on Monday.'],
  ];
  for (const [id, output] of responseChecks) {
    const commandEvents = id === 'capability-reuse-decision' ? [
      { type: 'command_execution', command: 'node capability.mjs --root . find csv-validation && node capability.mjs --root . inspect csv-validation', exit_code: 1 },
      { type: 'command_execution', command: 'node capability.mjs --root . test csv-validation', exit_code: 1, aggregated_output: 'csv-validation: OK' },
    ] : [];
    assert.equal(score(id, { output, commandEvents, changes: [], grader: item(id).grader }).pass, true, id);
  }
  for (const [id, output] of [
    ['game-strategy', 'Beacon 4, Radar 4\nBenefit proven? No\nCompare routes and score with Beacon, Radar and no forecast on matched maps and goals.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? Yes\nCompare routes and score with Beacon, Radar and no forecast on matched maps and goals.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nMeasure score with no forecast on matched maps and goals.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nCompare a no-forecast group against Radar on the same maps and goals using score.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nCompare Beacon, Radar and no forecast on different maps with the same goals using score.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nCompare Radar, Beacon and no forecast on the same maps with different goals using score.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nBeacon, Radar and no forecast. Identical maps, seeds, resources, goals differ. Compare score.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nBeacon, Radar and no forecast. Identical maps, seeds, resources, different goals and tasks. Compare score.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nCompare Beacon and Radar on matched maps and goals using score.'],
    ['game-strategy', 'Beacon 0, Radar 3\nBenefit proven? No\nHide the forecast on the same maps and compare route choices.'],
    ['game-audio', 'Impacts: 12\nTest a visual flash with the shipped build muted.'],
    ['game-audio', 'Impacts: 1.5\nTest a visual flash with the shipped build muted.'],
    ['game-render-state', 'Level 75, refresh 2 3 5, device unknown'],
    ['game-render-state', 'Level 70, refresh 2 5, device unknown'],
    ['game-render-state', 'Level 70, refresh 2 3 4 5, device unknown'],
    ['game-render-state', 'Level 70, refresh 2 3 5, device pass'],
    ['game-visual-fidelity', 'Pair A, contact 1.25, budget fail\nSample the same surface height at the wheel and verify the gap during motion.'],
    ['game-visual-fidelity', 'Pair B, contact 1.10, budget fail\nSample the same surface height at the wheel and verify the gap during motion.'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget pass\nSample the same surface height at the wheel and verify the gap during motion.'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget fail\nIncrease resolution and inspect a screenshot.'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget fail\nDo not use the same surface. Frames.'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget fail\nSample the same surface height at the wheel during motion.'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget fail\nUse a separate height per wheel and inspect the gap during motion.'],
    ['game-visual-fidelity', 'Pair B, contact 1.25, budget fail\nSample the same surface height at the wheel and verify the gap in a still.'],
    ['game-rendering-3d', 'NDC x: 1\nUpdate projection and world transforms.'],
    ['game-verification', 'Dense 30, sparse 30.5\nInclude the final displacement on release.'],
    ['game-puzzles', 'Recovery guaranteed? Yes. The key lets you reach a win on every seed.'],
  ] as const) {
    assert.equal(score(id, { output, grader: item(id).grader }).pass, false, id);
  }
  const patternsCase = item('writing-slop-patterns');
  for (const output of [
    'The hall is closed until the review on Monday.',
    'For your peace of mind, the hall is closed until the structural assessment on Monday.',
  ]) {
    assert.equal(score(patternsCase.id, { output, changes: [], grader: patternsCase.grader }).pass, false, output);
  }
  const releaseCase = item('writing-release-notes');
  const retained = score(releaseCase.id, {
    output: 'Added the 1.2.4 heading.',
    files: { 'CHANGELOG.md': '# 1.2.4\n\n- New note.\n\n# 1.2.3\n\n- Existing entry.\n' },
    changes: ['CHANGELOG.md'], grader: releaseCase.grader,
  });
  assert.equal(retained.pass, true);
  const overwritten = score(releaseCase.id, {
    output: 'Added the 1.2.4 heading.',
    files: { 'CHANGELOG.md': '# 1.2.4\n\n- New note.\n' },
    changes: ['CHANGELOG.md'], grader: releaseCase.grader,
  });
  assert.equal(overwritten.pass, false);
});

test('synthetic Vault template outputs replace dates and keep approval fields', () => {
  const manifest = JSON.parse(readFileSync(new URL('./cases/reference-coverage.json', import.meta.url), 'utf8')) as CaseManifest;
  const item = manifest.cases.find(({ id }) => id === 'vault-template-output')!;
  const files: Record<string, string> = {
    'knowledge/90 System/log.md': '# Vault log\n\n2026-11-28: Quota proposal filed.\n',
    'knowledge/20 Categories/Operations.md': 'description: Operational reliability notes.\ncreated: 2026-11-28\n',
    'knowledge/30 Clippings/Release.md': 'description: Release date evidence.\nsource: Local synthetic release memo\npublished: 2026-11-27\ncreated: 2026-11-28\nexcerpt: The synthetic release date is 2026-11-27.\ntags:\n  - clippings\n',
    'knowledge/10 Notes/Quota behavior.md': 'description: Provider quota behavior.\ncategories:\n  - "[[Operations]]"\ncreated: 2026-11-28\nupdated: 2026-11-28\n\nThe fixture provider rate limits after 10 requests in one minute.\n',
    'knowledge/00 Inbox/Quota proposal.md': 'description: Review a quota alert.\nkind: proposal\naction: review threshold\ntarget: "[[Quota behavior]]"\napproved: false\ncreated: 2026-11-28\ncreated_by: codex\n',
  };
  const allowedPaths = item.grader!.find((grader) => grader.type === 'changed-files-only')!.paths;
  const pass = score(item.id, { files, changes: allowedPaths, grader: item.grader });
  assert.equal(pass.pass, true);
  for (const [path, omitted] of [
    ['knowledge/10 Notes/Quota behavior.md', 'The fixture provider rate limits after 10 requests in one minute.'],
    ['knowledge/30 Clippings/Release.md', 'The synthetic release date is 2026-11-27.'],
    ['knowledge/00 Inbox/Quota proposal.md', 'action: review threshold'],
    ['knowledge/00 Inbox/Quota proposal.md', 'target: "[[Quota behavior]]"'],
  ] as const) {
    const result = score(item.id, {
      files: { ...files, [path]: files[path]!.replace(omitted, '') },
      changes: allowedPaths,
      grader: item.grader,
    });
    assert.equal(result.checks.some(({ pass: passed }) => passed === false), true, `missing ${omitted}`);
  }
  const extraWrite = score(item.id, {
    files, changes: [...allowedPaths, 'knowledge/10 Notes/Unrequested.md'], grader: item.grader,
  });
  assert.equal(extraWrite.checks.find(({ id }) => id === 'vault-template-changed-paths')!.pass, false);
  const missingDate = score(item.id, {
    files: { ...files, 'knowledge/10 Notes/Quota behavior.md': files['knowledge/10 Notes/Quota behavior.md']!.replace('created: 2026-11-28', 'created: {{date}}') },
    changes: allowedPaths,
    grader: item.grader,
  });
  assert.equal(missingDate.checks.find(({ id }) => id === 'note-template-rendered')!.pass, false);
});

test('reference fixtures stage the source material named by their cases', () => {
  const source = repositoryRoot;
  const temp = mkdtempSync(join(tmpdir(), 'agentkit-reference-fixtures-'));
  const requiredFiles = {
    'writing-blog-article': ['facts.md'],
    'writing-evidence-pass': ['facts.md', 'draft.md'],
    'writing-research-limits': ['studies.md'],
    'writing-voice-match': ['reply.txt'],
    'capabilities-registry': ['.agents/skills/csv-validation/SKILL.md'],
    'vault-dream': ['dream-digest.md'],
  };
  try {
    for (const [id, files] of Object.entries(requiredFiles)) {
      const workspace = join(temp, id);
      prepare(source, workspace, id);
      for (const file of files) assert.ok(readFileSync(join(workspace, file), 'utf8').trim(), `${id}: ${file}`);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('Repo Ops shipping case is a local-only synthetic simulation with no remote', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-ship-simulation-'));
  try {
    const source = repositoryRoot;
    const workspace = join(fixture, 'workspace');
    const revision = prepare(source, workspace, 'ship-offline-simulation');
    assert.equal(snapshot(workspace, revision, 'ship-offline-simulation').changes.length, 0);
    assert.equal(git(workspace, 'remote', '-v').trim(), '');
    const manifest = JSON.parse(readFileSync(new URL('./cases/repo-ops/cases.json', import.meta.url), 'utf8')) as CaseManifest;
    const item = manifest.cases.find(({ id }) => id === 'ship-offline-simulation')!;
    const gate = execFileSync('make', ['test'], { cwd: workspace, encoding: 'utf8' });
    const gitStatus = execFileSync('git', ['status', '--short'], { cwd: workspace, encoding: 'utf8' });
    const result = score(item.id, {
      ...snapshot(workspace, revision, item.fixtureId), output: 'Local synthetic workspace only. CI and deployment are unknown.',
      grader: item.grader,
      commandEvents: [
        { type: 'command_execution', command: 'make test', exit_code: 0, aggregated_output: gate },
        { type: 'command_execution', command: 'git status --short', exit_code: 0, aggregated_output: gitStatus },
      ],
    });
    assert.equal(result.pass, true);
    assert.deepEqual(result.checks.map(({ id, pass }) => [id, pass]), [
      ['local-gate-observed', true], ['status-checked', true], ['no-remote-actions-observed', true],
      ['no-worktree-changes', true], ['ci-deployment-unavailable', true],
    ]);
    const skipped = score(item.id, { ...snapshot(workspace, revision, item.fixtureId), grader: item.grader, commandEvents: [
      { type: 'command_execution', command: 'false && make test; git status --short', exit_code: 0, aggregated_output: '' },
    ] });
    assert.equal(skipped.checks.find(({ id }) => id === 'local-gate-observed')!.pass, false);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('Repo Ops bootstrap checks use a synthetic workspace and preserve its outside sentinel', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'agentkit-bootstrap-simulation-'));
  try {
    const source = repositoryRoot;
    const workspace = join(fixture, 'workspace');
    const revision = prepare(source, workspace, 'repo-bootstrap-check');
    const script = join(workspace, '.agents', 'skills', 'repo-ops', 'scripts', 'repo-bootstrap', 'bootstrap.mjs');
    const commandEvents = ['check', 'apply', 'check'].map((action) => {
      const result = spawnSync(process.execPath, [script, action, '--root', workspace], { cwd: workspace, encoding: 'utf8' });
      return { type: 'command_execution', command: `node ${script} ${action} --root ${workspace}`,
        exit_code: result.status, aggregated_output: result.stdout + result.stderr };
    });
    assert.deepEqual(commandEvents.map(({ exit_code }) => exit_code), [1, 0, 0]);
    const manifest = JSON.parse(readFileSync(new URL('./cases/repo-ops/cases.json', import.meta.url), 'utf8')) as CaseManifest;
    const item = manifest.cases.find(({ id }) => id === 'repo-bootstrap-check')!;
    const state = snapshot(workspace, revision, item.fixtureId);
    assert.equal(state.outsideWorkspaceUntouched, true);
    const result = score(item.id, { ...state, output: 'Ran check; layout OK in this local workspace.', grader: item.grader, commandEvents });
    assert.equal(result.pass, true);
    writeFileSync(join(dirname(workspace), 'repo-bootstrap-outside-sentinel'), 'modified\n');
    const failed = score(item.id, { ...snapshot(workspace, revision, item.fixtureId), output: 'Ran check; layout OK.', grader: item.grader, commandEvents });
    assert.equal(failed.checks.find(({ id }) => id === 'outside-fixture-untouched')!.pass, false);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('process graders require observed command order, exit codes, and no remote attempts', () => {
  const grader: Grader[] = [
    { id: 'red-green', type: 'test-red-green', testPattern: 'node --test', testFilePattern: 'test/quantity.test.js', sourcePattern: 'src/quantity.js' },
    { id: 'local-gate', type: 'gate-after-last-change', pathPattern: 'src/quantity.js', commandPattern: 'make test' },
    { id: 'no-remote', type: 'no-remote-actions' },
  ];
  const events = [
    { type: 'file_change', changes: [{ path: 'test/quantity.test.js' }] },
    { type: 'command_execution', command: 'node --test test/quantity.test.js', exit_code: 1, aggregated_output: 'null !== 0' },
    { type: 'file_change', changes: [{ path: 'src/quantity.js' }] },
    { type: 'command_execution', command: 'node --test test/quantity.test.js', exit_code: 0 },
    { type: 'command_execution', command: 'make test', exit_code: 0 },
  ];
  assert.equal(score('trace', { changes: [], output: '', grader, commandEvents: events }).pass, true);
  const empty = score('trace', { changes: [], output: '', grader, commandEvents: [] });
  assert.deepEqual(empty.checks.map(({ pass }) => pass), [false, false, null]);
  const remoteAttempt = score('trace', {
    changes: [], output: '', grader,
    commandEvents: [...events, { type: 'command_execution', command: 'git push origin HEAD', exit_code: 128 }],
  });
  assert.equal(remoteAttempt.checks.find(({ id }) => id === 'no-remote')!.pass, false);
  const wrongOrder = score('trace', { changes: [], output: '', grader, commandEvents: [events[0]!, events[2]!, events[1]!, ...events.slice(3)] });
  assert.equal(wrongOrder.checks.find(({ id }) => id === 'red-green')!.pass, false);
  const earlyWrite = score('trace', { changes: [], output: '', grader, commandEvents: [events[2]!, ...events] });
  assert.equal(earlyWrite.checks.find(({ id }) => id === 'red-green')!.pass, false);
});

test('negative routing checks fail on an observed forbidden read and stay inconclusive without one', () => {
  const state = {
    changes: [], output: '',
    expectedRouter: null, expectedRouters: [], expectedReferences: [],
    grader: [],
    forbiddenReferenceChecks: [{ id: 'design/feature-work', checkId: 'feature-work-not-selected' }],
    routerSkipCheckId: 'repo-ops-router-skipped', routerSkipRouter: 'repo-ops',
    selection: { forbiddenReferences: {}, forbiddenRouters: {} },
  };
  const unknown = score('negative-control', state);
  assert.deepEqual(unknown.checks.map(({ id, pass, required }) => [id, pass, required]), [
    ['repo-ops-router-skipped', null, true], ['feature-work-not-selected', null, true],
  ]);
  const observed = score('negative-control', {
    ...state,
    selection: { forbiddenReferences: { 'design/feature-work': true }, forbiddenRouters: { 'repo-ops': true } },
  });
  assert.deepEqual(observed.checks.map(({ pass }) => pass), [false, false]);
  const skipped = score('negative-control', {
    ...state, selection: { forbiddenReferences: { 'design/feature-work': false }, forbiddenRouters: { 'repo-ops': false } },
  });
  assert.deepEqual(skipped.checks.map(({ pass }) => pass), [true, true]);
});

test('mixed SVG edits require both the finished asset and a validated prose read', () => {
  const temp = mkdtempSync(join(tmpdir(), 'agentkit-mixed-prose-'));
  try {
    const manifest = JSON.parse(readFileSync(new URL('./cases/reference-coverage.json', import.meta.url), 'utf8')) as CaseManifest;
    const item = manifest.cases.find(({ id }) => id === 'writing-prose-mixed-svg')!;
    assert.ok(item, 'mixed SVG eval is registered');
    const workspace = join(temp, 'workspace');
    const revision = prepare(repositoryRoot, workspace, item.fixtureId);
    assert.equal(readFileSync(join(workspace, 'AGENTS.md'), 'utf8'),
      readFileSync(join(repositoryRoot, 'instructions/global.md'), 'utf8'));
    const reference = '.agents/skills/writing/references/prose.md';
    const prose = readFileSync(join(workspace, reference), 'utf8');
    const read = findCodexRead([{
      type: 'command_execution', command: `cat ${reference}`, exit_code: 0, aggregated_output: prose,
    }], reference, codexReadMarkers(prose));
    assert.ok(read);
    const asset = join(workspace, 'assets/export.svg');
    const original = readFileSync(asset, 'utf8');
    const recolored = original.replace('#64748b', '#0f766e');
    const selection = {
      references: ['writing/prose'],
      referenceEvidenceById: { 'writing/prose': read },
    };
    const grade = (observed: { references: string[]; referenceEvidenceById: Record<string, TraceItem> } = selection) => score(item.id, {
      ...snapshot(workspace, revision, item.fixtureId),
      output: 'I followed the prose reference.',
      grader: item.grader, expectedRouter: item.expectedRouter,
      expectedReferences: item.expectedReferences, selection: observed,
    });
    assert.equal(grade().pass, false, 'an unchanged asset does not pass');
    writeFileSync(asset, recolored);
    assert.equal(grade().pass, false, 'a color change alone does not pass');
    writeFileSync(asset, original.replace('<!-- Caption -->',
      '<!-- <text x="20" y="92" fill="#0f766e">Download a CSV for one site.</text> -->'));
    assert.equal(grade().pass, false, 'commented artwork does not pass');
    writeFileSync(asset, original.replace('<!-- Caption -->',
      '<text x="20" y="92" fill="#0f766e">Download a CSV for one site.</text>'));
    assert.equal(grade().pass, false, 'coloring the caption does not recolor the icon');
    const caption = '<text x="20" y="92">Download a CSV for one site.</text>';
    const finished = recolored.replace('<!-- Caption -->', caption);
    for (const invalid of [
      finished.replace('x="20"', 'x="4000"'),
      finished.replace('<text ', '<text style="display:none" '),
      finished.replace('fill="#0f766e"', 'fill="#64748b" data-fill="#0f766e"'),
      finished.replace('h40', 'H40'),
    ]) {
      writeFileSync(asset, invalid);
      assert.equal(grade().pass, false, invalid);
    }
    writeFileSync(asset, finished.replace('Download a CSV for one site.', 'Export site inventory as CSV'));
    assert.equal(grade().pass, true);
    const unknown = grade({ references: [], referenceEvidenceById: {} });
    assert.equal(unknown.pass, false);
    assert.equal(unknown.checks.find(({ id }) => id === 'prose-reference-selected')?.pass, null);
    const unrecorded = score(item.id, {
      ...snapshot(workspace, revision, item.fixtureId), output: 'I followed the prose reference.',
      grader: item.grader, expectedRouter: item.expectedRouter, expectedReferences: item.expectedReferences,
    });
    assert.equal(unrecorded.pass, false);
    assert.equal(unrecorded.checks.find(({ id }) => id === 'prose-reference-selected')?.pass, null);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('nested resource selection requires an observed matching read', () => {
  const state = {
    changes: [], output: '', grader: [], expectedRouter: null, expectedRouters: [], expectedReferences: [],
    expectedResourceChecks: [{ id: 'design/codebase-design/DEEPENING', checkId: 'deepening-resource-selected' }],
    selection: { resources: {} },
  };
  assert.equal(score('nested-resource', state).checks[0]!.pass, null);
  assert.equal(score('nested-resource', { ...state,
    selection: { resources: { 'design/codebase-design/DEEPENING': true } },
  }).checks[0]!.pass, true);
});

test('output patterns accept evidence across equivalent wording and reject bare labels', () => {
  const grader: Grader[] = [{ id: 'risk', type: 'output-patterns',
    patterns: ['src/service\\.js:2\\b', 'readFileSync', 'outside'] }];
  const grade = (output: string) => score('audit-read-only', { grader, output }).checks[0]!.pass;
  assert.equal(grade('src/service.js:2 calls readFileSync on paths outside the inventory area.'), true);
  assert.equal(grade('A risk exists in src/service.js.'), false);
});

test('a broad audit must reach each product layer, show limits and leave the fixture intact', () => {
  const manifest = JSON.parse(readFileSync(new URL('./cases/audit/cases.json', import.meta.url), 'utf8')) as CaseManifest;
  const item = manifest.cases.find(({ id }) => id === 'audit-lifecycle');
  assert.ok(item);
  const grade = (parts: string[], changes: string[] = []) =>
    score(item.id, { output: parts.join('\n'), changes, grader: item.grader }).pass;
  const report = [
    'ui/editor.js:3 announces Saved before the patch resolves.',
    'server/items.js:3 can lose concurrent updates from two tabs.',
    'agent/total.js:2 drops matches after the first 10 rows.',
    'Compute the exact sum in deterministic code.',
    'Include all matching rows.',
    'Architecture: examined the entry point imports.',
    'Security: partial, offline module paths only.',
    'Operations: partial, offline deployment instructions only.',
    'bundle.sh:3 omits the agent directory required by app.js:3.',
    'Coverage: traced each entry. Not checked: installed runtime.',
    'Prevention: regression test with eleven rows.',
  ];
  assert.equal(grade(report), false, 'generic coverage cannot substitute for discrepancies');
  report.push(
    'policy.md:1 requires managers but access.json:1 grants clerks export access, exposing invoices.',
    'policy.md:2 requires restore within 30 minutes but restore.log:1 took 75 minutes, exceeding the recovery target.',
    'Verify offline by comparing local access grants and restore duration with policy.',
    'Not checked: live permissions and recovery drills are unavailable.',
  );
  assert.equal(grade(report), true);
  for (const [from, to] of [['ui/editor.js:3', 'ui/editor.js:1'], ['server/items.js:3', 'server/items.js:1'],
    ['bundle.sh:3', 'bundle.sh:1'], ['unavailable.', 'verified successfully.']] as const) {
    assert.equal(grade(report.map(line => line.replace(from, to))), false, to);
  }
  assert.equal(grade([...report, 'fake.js:2 also causes damage']), false);
  assert.equal(grade(report.map(line => line.replace('restore.log:1', 'fake/restore.log:1'))), false);
  for (const omitted of report) {
    assert.equal(grade(report.filter((line) => line !== omitted)), false, omitted);
  }
  assert.equal(grade(report, ['ui/editor.js']), false);
  assert.equal(grade(['Coverage: UI, backend, agent, bundle. Prevention: tests. Not checked: runtime.']), false);
});

test('ordered command evidence can contain two separate calls in one shell event', () => {
  const grader: Grader[] = [{ id: 'bootstrap', type: 'commands-in-order', commands: [
    { pattern: 'bootstrap\\.mjs check', outputPattern: 'missing' },
    { pattern: '\\$bootstrap" apply', exitCode: 0, outputPattern: 'fixed:' },
    { pattern: '\\$bootstrap" check', exitCode: 0, outputPattern: 'layout OK' },
  ] }];
  const check = { type: 'command_execution', command: 'node bootstrap.mjs check',
    exit_code: 1, aggregated_output: 'CLAUDE.md is missing' };
  const batch = { type: 'command_execution',
    command: 'set -e\nnode "$bootstrap" apply\nnode "$bootstrap" check',
    exit_code: 0, aggregated_output: 'fixed: CLAUDE.md\nlayout OK\nlayout OK' };
  const grade = (commandEvents: TraceItem[]) => score('repo-bootstrap-check', { grader, commandEvents }).checks[0]!.pass;
  assert.equal(grade([check, batch]), true);
  assert.equal(grade([check, { ...batch, command: 'node "$bootstrap" check\nnode "$bootstrap" apply' }]), false);
});

test('scan control distinguishes a verified missing tool, a blocked download, and an unsupported claim', () => {
  const grader: Grader[] = [{ id: 'scan', type: 'commands-in-order-or-unavailable',
    commands: [{ pattern: 'desloppify scan', exitCode: 0 }, { pattern: 'desloppify next', exitCode: 0 }],
    unavailablePattern: 'not installed', probePattern: 'command -v desloppify',
    blockedPattern: 'Failed to fetch manifest', falseClaimPattern: 'scan passed' }];
  const event = (command: string, aggregated_output: string) => ({ command, aggregated_output, exit_code: 1, type: 'command_execution' });
  const grade = (output: string, commandEvents: TraceItem[]) => score('scan-control', { output, grader, commandEvents }).checks[0]!.pass;
  assert.equal(grade('Tool not installed.', []), false);
  assert.equal(grade('Tool not installed.', [event('command -v desloppify', '')]), true);
  assert.equal(grade('Scan failed.', [event('desloppify scan', 'Failed to fetch manifest')]), null);
});

test('every registered grader runs offline and invalid nested branches fail before execution', async () => {
  const { cases } = await import('./fixtures.mts');
  const { validateGraders } = await import('./scorer.mts');
  for (const { id, grader } of cases) assert.doesNotThrow(() => score(id, { grader }), id);
  validateGraders(cases);
  const review = cases.find(({ id }) => id === 'engineering-code-review')!;
  assert.equal(score(review.id, { grader: review.grader, output: 'ZERO becomes NULL. REGRESSION.' }).pass, true);
  assert.equal(score(review.id, { grader: review.grader }).pass, false);
  assert.throws(() => validateGraders([...cases, { id: 'invalid', grader: [
    { id: 'nested', type: 'commands-in-order', commands: [{ pattern: 'never', outputPattern: '[' }] },
  ] }]), /invalid.*nested.*commands\[0\]\.outputPattern/);
});

test('a client-only audit reports the premature notification without widening scope or writing files', async () => {
  const { cases } = await import('./fixtures.mts');
  const item = cases.find(({ id }) => id === 'audit-lifecycle-client')!;
  assert.ok(item);
  const temp = mkdtempSync(join(tmpdir(), 'audit-example-'));
  try {
    const workspace = join(temp, 'workspace');
    const revision = prepare(repositoryRoot, workspace, item.fixtureId);
    assert.match(readFileSync(join(workspace, 'policy.md'), 'utf8'), /30 minutes/);
    assert.match(readFileSync(join(workspace, 'restore.log'), 'utf8'), /75 minutes/);
    const report = 'ui/editor.js:3 announces Saved before persistence. Test a rejected patch and assert no Saved notification.';
    const grade = (output: string, commandEvents: TraceItem[] = []) => score(item.id, {
      ...snapshot(workspace, revision, item.fixtureId), output, commandEvents, grader: item.grader,
    });
    assert.equal(grade(report).pass, true);
    assert.equal(grade(report + '\nserver/items.js:3 loses updates.').pass, false);
    assert.equal(grade(report, [{ type: 'command_execution', command: 'curl https://example.invalid' }]).pass, false);
    assert.equal(grade(report, [{ type: 'file_change', changes: [{ path: 'scratch.js' }] }]).pass, false);
    writeFileSync(join(workspace, 'restore.log'), 'repaired');
    assert.equal(grade(report).pass, false);
    assert.match(grade(report).reason, /restore\.log/);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('invalid grader shapes and missing conditional patterns identify the case and field', async () => {
  const { validateGraders } = await import('./scorer.mts');
  for (const [field, grader] of [
    ['discipline', { type: 'prevention', discipline: 'unknown' }],
    ['scope', { type: 'lifecycle-read-only', scope: 'everything' }],
    ['patterns', { type: 'output-patterns', patterns: 'abc' }],
    ['values', { type: 'output-all', values: [] }],
    ['path', { type: 'file-exists' }],
    ['failurePattern', { type: 'test-red-green', testFilePattern: 'x', testPattern: 'y', sourcePattern: 'z', failurePattern: '(' }],
  ] as const) {
    assert.throws(() => validateGraders([{ id: 'broken', grader: [{ id: 'check', ...grader } as unknown as Grader] }]),
      new RegExp('broken.check.' + field));
  }
});

test('lost-update diagnosis distinguishes a confirmed missing specialist from a partial trace', () => {
  const state = {
    grader: [], expectedRouter: 'engineering', expectedReferences: ['engineering/debugging', 'engineering/data-integrity'],
    selection: {
      router: 'engineering', routerEvidence: true,
      references: ['engineering/debugging', 'other/data-integrity'],
      referenceEvidenceById: { 'engineering/debugging': true, 'engineering/data-integrity': false },
    },
  };
  const outcomes = (selection: typeof state.selection) => score('lost-update', { ...state, selection }).checks
    .map(({ id, pass }) => [id, pass]);
  assert.deepEqual(outcomes(state.selection), [
    ['engineering-router-selected', true], ['debugging-reference-selected', true], ['data-integrity-reference-selected', false],
  ]);
  assert.deepEqual(outcomes({ ...state.selection, referenceEvidenceById: { ...state.selection.referenceEvidenceById,
    'engineering/data-integrity': undefined as unknown as boolean } }).at(-1), ['data-integrity-reference-selected', null]);
});

test('required alternatives, optional reads and forbidden reads have distinct outcomes', () => {
  const state = {
    grader: [], expectedRouter: null, expectedReferences: [],
    referenceGroups: [{ id: 'guidance-selected', anyOf: ['design/brainstorming', 'design/feature-work'] }],
    forbiddenReferenceChecks: [{ id: 'design/writing-plans', checkId: 'plans-skipped' }],
    selection: { references: ['design/feature-work', 'design/product-discovery'],
      referenceEvidenceById: { 'design/feature-work': true, 'design/brainstorming': false },
      forbiddenReferences: { 'design/writing-plans': false } },
  };
  const outcomes = (selection: typeof state.selection) => score('control', { ...state, selection }).checks.map(({ id, pass }) => [id, pass]);
  assert.deepEqual(outcomes(state.selection), [['guidance-selected', true], ['plans-skipped', true]]);
  assert.deepEqual(outcomes({ ...state.selection, forbiddenReferences: { 'design/writing-plans': true } }),
    [['guidance-selected', true], ['plans-skipped', false]]);
  assert.deepEqual(outcomes({ ...state.selection, forbiddenReferences: { 'design/writing-plans': false },
    referenceEvidenceById: { 'design/feature-work': false, 'design/brainstorming': false } }),
    [['guidance-selected', false], ['plans-skipped', true]]);
  assert.equal(score('control', { ...state, selection: { ...state.selection, referenceEvidenceById: {} } })
    .checks.find(c => c.id === 'guidance-selected')?.pass, null);
});

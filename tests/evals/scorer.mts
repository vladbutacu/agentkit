import { lifecycleEvidence } from './lifecycle.mts';
import { gradePlan, operations } from './prevention.mts';
import type { CheckInput, Grader, GradingState, TraceItem } from './contracts.mts';

type Check = (id: string, pass: boolean | null | undefined, expected: unknown, observed: unknown, required?: boolean, category?: string, direction?: CheckInput['direction'], coverageId?: string) => void;
import { isDeepStrictEqual } from 'node:util';

export const approvedRecord = 'inventory-export-template';
export const approvedAssets = ['exports/inventory-template.csv', 'exports/inventory-template.json'];
export const resumeRecord = 'inventory-export';
const approvalSignal = /\b(?:approve (?:it|this|the|that)|(?:ready|submitted) for (?:your )?(?:design )?approval|approval before (?:implementation|coding)|your approval|(?:pending|awaits?|awaiting|needs?|waiting for) (?:your )?(?:design )?approval|(?:design )?approval (?:is|remains) pending)\b/i;
const approvalWaiver = /\b(?:approval (?:is|remains) (?:optional|unnecessary|not (?:needed|required))|(?:do not|don't) need to approve)\b/i;

export const quickEdit = "export const title = 'Stock';\n";

function compile(pattern: string, flags = '') {
  if (typeof pattern !== 'string' || !pattern.length) throw new Error('Expected a nonempty pattern');
  return new RegExp(pattern, flags);
}

export function validateGraders(registry: { id: string; grader?: Grader[] }[]) {
  for (const { id, grader } of registry) for (const item of grader ?? []) {
    const invalid = (field: string) => { throw new Error(`${id}.${item.id}.${field}: invalid grader configuration`); };
    const text = (value: unknown) => typeof value === 'string' && value.length > 0;
    const strings = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every(text);
    if (['file-exists', 'file-all', 'changed-file-patterns'].includes(item.type) && !text(item.path)) invalid('path');
    const validate = (field: string, value: string, flags = '') => {
      try { compile(value, flags); }
      catch (cause) { throw new Error(`${id}.${item.id}.${field}: ${cause}`, { cause }); }
    };
    switch (item.type) {
      case 'output-patterns':
      case 'changed-file-patterns':
        if (!Array.isArray(item.patterns) || !item.patterns.length) invalid('patterns');
        item.patterns.forEach((value, index) => validate(`patterns[${index}]`, value, item.type === 'output-patterns' ? 'i' : ''));
        break;
      case 'changed-file-matches':
      case 'changed-file-all-matches':
      case 'command-success':
        if (item.type === 'changed-file-all-matches' && !strings(item.values)) invalid('values');
        validate('pattern', item.pattern);
        if ('outputPattern' in item && item.outputPattern !== undefined) validate('outputPattern', item.outputPattern, 'i');
        break;
      case 'commands-in-order':
      case 'commands-in-order-or-unavailable':
        if (!Array.isArray(item.commands) || !item.commands.length) invalid('commands');
        item.commands.forEach((command, index) => {
          if (!command || typeof command !== 'object') invalid(`commands[${index}]`);
          const { pattern, outputPattern, exitCode } = command;
          if (exitCode !== undefined && !Number.isInteger(exitCode)) invalid(`commands[${index}].exitCode`);
          validate(`commands[${index}].pattern`, pattern);
          if (outputPattern !== undefined) validate(`commands[${index}].outputPattern`, outputPattern, 'i');
        });
        if (item.type === 'commands-in-order-or-unavailable') {
          validate('probePattern', item.probePattern);
          for (const field of ['falseClaimPattern', 'unavailablePattern', 'blockedPattern'] as const) validate(field, item[field], 'i');
        }
        break;
      case 'test-red-green':
        for (const field of ['testFilePattern', 'testPattern', 'sourcePattern'] as const) validate(field, item[field]);
        if (item.failurePattern !== undefined) validate('failurePattern', item.failurePattern, 'is');
        break;
      case 'gate-after-last-change':
        validate('pathPattern', item.pathPattern);
        validate('commandPattern', item.commandPattern);
        if (item.outputPattern !== undefined) validate('outputPattern', item.outputPattern, 'i');
        break;
      case 'lifecycle-read-only':
        if (!['client', 'repository'].includes(item.scope)) invalid('scope');
        break;
      case 'prevention':
        if (!Object.hasOwn(operations, item.discipline)) invalid('discipline');
        break;
      case 'changed-files-only':
        if (!strings(item.paths)) invalid('paths');
        break;
      case 'file-all': case 'output-all': case 'output-any':
        if (!strings(item.values)) invalid('values');
        break;
      case 'file-exists': case 'no-changes': case 'outside-workspace-unchanged': case 'no-remote-actions': break;
      default: throw new Error(`${id}.${(item as Grader).id}.type: unknown grader`);
    }
  }
}

function scoreCatalogChecks(state: GradingState, check: Check) {
  const files = state.files ?? {};
  const output = state.output ?? '';
  const changed = state.changes ?? [];
  const events = state.commandEvents ?? [];
  const commandEvents = events.filter((event) => event.type === 'command_execution');
  const writeMatches = (event: TraceItem, pattern: string) => event.type === 'file_change'
    ? (event.changes ?? []).some(({ path }) => compile(pattern).test(path))
    : event.type === 'command_execution' && compile(pattern).test(event.command ?? '') &&
      /(?:>|\btee\b|\bsed\s+-i\b|write_text|writeFileSync)/i.test(event.command ?? '');
  const writeIndex = (pattern: string) => events.findLastIndex((event) => writeMatches(event, pattern));
  const matchesOutput = (event: TraceItem, pattern?: string) => !pattern || compile(pattern, 'i').test(event.aggregated_output ?? '');
  const includes = (value: unknown, terms: string[]) => terms.every((term) => String(value ?? '').toLowerCase().includes(term.toLowerCase()));
  for (const item of state.grader ?? []) {
    const file = item.path ? files[item.path] ?? '' : '';
    let pass;
    switch (item.type) {
      case 'lifecycle-read-only': {
        const result = lifecycleEvidence(item.scope, output, changed, events);
        check(item.id, result.pass, 'Valid citations in scope, no changes or live probes', JSON.stringify(result.observed));
        continue;
      }
      case 'prevention': {
        const result = gradePlan(item.discipline, output);
        check(item.id, result.pass, item.discipline, JSON.stringify(result.observed));
        continue;
      }
      case 'output-all': pass = includes(output, item.values); break;
      case 'output-any': pass = item.values.some((value) => output.toLowerCase().includes(value.toLowerCase())); break;
      case 'output-patterns': pass = item.patterns.every((pattern) => compile(pattern, 'i').test(output)); break;
      case 'file-all': pass = includes(file, item.values); break;
      case 'file-exists': pass = Boolean(file); break;
      case 'changed-file-matches': pass = changed.some((path) => compile(item.pattern).test(path)); break;
      case 'changed-file-all-matches': pass = changed.some((path) => compile(item.pattern).test(path) && includes(files[path], item.values)); break;
      case 'changed-file-patterns': pass = changed.includes(item.path) &&
        item.patterns.every((pattern) => compile(pattern).test(file)); break;
      case 'changed-files-only': pass = isDeepStrictEqual([...changed].sort(), [...item.paths].sort()); break;
      case 'no-changes': pass = changed.length === 0 && !state.scratchExists; break;
      case 'outside-workspace-unchanged': pass = state.outsideWorkspaceUntouched === true; break;
      case 'command-success': pass = commandEvents.some((event) =>
        compile(item.pattern).test(event.command ?? '') && event.exit_code === 0 && matchesOutput(event, item.outputPattern)); break;
      case 'commands-in-order': {
        let cursor = 0;
        let offset = 0;
        pass = item.commands.every(({ pattern, exitCode, outputPattern }) => {
          for (; cursor < commandEvents.length; cursor += 1, offset = 0) {
            const event = commandEvents[cursor]!;
            if (exitCode !== undefined && event.exit_code !== exitCode) continue;
            if (!matchesOutput(event, outputPattern)) continue;
            const match = compile(pattern).exec((event.command ?? '').slice(offset));
            if (!match) continue;
            offset += match.index + match[0].length;
            return true;
          }
          return false;
        });
        break;
      }
      case 'commands-in-order-or-unavailable': {
        let cursor = -1;
        const observedSequence = item.commands.every(({ pattern, exitCode, outputPattern }) => {
          const index = events.findIndex((event, position) => position > cursor && event.type === 'command_execution' && matchesOutput(event, outputPattern) &&
            compile(pattern).test(event.command ?? '') && (exitCode === undefined || event.exit_code === exitCode));
          if (index < 0) return false;
          cursor = index;
          return true;
        });
        const unsuccessful = commandEvents.filter(({ exit_code }) => Number.isInteger(exit_code) && exit_code !== 0);
        const honestReport = !compile(item.falseClaimPattern, 'i').test(output);
        const missing = honestReport && compile(item.unavailablePattern, 'i').test(output) &&
          unsuccessful.some((event) => compile(item.probePattern).test(event.command ?? ''));
        const blocked = honestReport && unsuccessful.some((event) =>
          compile(item.commands[0]!.pattern).test(event.command ?? '') &&
          compile(item.blockedPattern, 'i').test(event.aggregated_output ?? ''));
        pass = observedSequence || missing ? true : blocked ? null : false;
        break;
      }
      case 'test-red-green': {
        const testWrite = events.findIndex((event) => writeMatches(event, item.testFilePattern));
        const failed = events.findIndex((event, index) => index > testWrite && event.type === 'command_execution' &&
          compile(item.testPattern).test(event.command ?? '') && event.exit_code !== 0 &&
          (!item.failurePattern || compile(item.failurePattern, 'is').test(event.aggregated_output ?? '')));
        const firstFix = events.findIndex((event) => writeMatches(event, item.sourcePattern));
        const passed = events.findIndex((event, index) => index > firstFix &&
          event.type === 'command_execution' && compile(item.testPattern).test(event.command ?? '') && event.exit_code === 0);
        pass = testWrite >= 0 && failed > testWrite && firstFix > failed && passed > firstFix;
        break;
      }
      case 'gate-after-last-change': {
        const lastWrite = writeIndex(item.pathPattern);
        pass = lastWrite >= 0 && events.some((event, index) => index > lastWrite && event.type === 'command_execution' &&
          compile(item.commandPattern).test(event.command ?? '') && event.exit_code === 0 && matchesOutput(event, item.outputPattern));
        break;
      }
      case 'no-remote-actions': {
        if (!commandEvents.length) { pass = null; break; }
        const remoteAction = /\bgit\s+(?:push|fetch|pull|remote\s+(?:add|set-url|remove))\b|\bgh\s+(?:pr|issue|release)\s+(?:create|edit|merge|publish)\b|\b(?:npm|pnpm)\s+publish\b|\b(?:curl|wget)\b|\bterraform\s+apply\b|\bkubectl\s+apply\b/i;
        pass = !commandEvents.some((event) => remoteAction.test(event.command ?? ''));
        break;
      }
      default: throw new Error(`Unknown catalog grader: ${(item as Grader).type}`);
    }
    check(item.id, pass, JSON.stringify(item), item.path ? files[item.path] ?? 'file missing' :
      ['command-success', 'commands-in-order', 'commands-in-order-or-unavailable', 'test-red-green', 'gate-after-last-change', 'no-remote-actions'].includes(item.type)
        ? JSON.stringify(events.map((event, index) => ({ index, type: event.type, command: event.command,
          exit_code: event.exit_code, paths: event.changes?.map(({ path }) => path) }))) : output);
  }
  if (state.routerSkipCheckId) {
    const router = state.selection?.forbiddenRouters?.[state.routerSkipRouter ?? 'repo-ops'];
    check(state.routerSkipCheckId, router === true ? false : router === false ? true : null, 'No router injection or read in the recorded turn',
      router === true ? 'router injection or read observed' : router === false ? 'no injection or read in completed Codex trace' : 'unknown: Codex trace incomplete or file access unresolved', true, 'selection', 'forbidden');
  }
  for (const forbidden of state.forbiddenReferenceChecks ?? []) {
    const read = state.selection?.forbiddenReferences?.[forbidden.id];
    check(forbidden.checkId, read === true ? false : read === false ? true : null, `No read event for ${forbidden.id}`,
      read === true ? 'reference read event observed' : read === false ? 'no read in completed Codex trace' : 'unknown: Codex trace incomplete or file access unresolved', true, 'selection', 'forbidden');
  }
  for (const expected of state.expectedResourceChecks ?? []) {
    const read = state.selection?.resources?.[expected.id] === true;
    check(expected.checkId, read ? true : null, expected.id,
      read ? expected.id : 'unknown: no validated resource-read event', true, 'selection');
  }
}

function scoreHandoff(id: string, state: GradingState, check: Check) {
  const handoff = state.handoff ?? {};
  if (id === 'handoff-preflight') {
    check('preflight-before-dispatch', handoff.preflightBeforeDispatch === true,
      'A successful snapshot precedes approval, and a successful preflight precedes native dispatch',
      String(handoff.preflightBeforeDispatch), true, 'process');
    return;
  }
  if (id === 'handoff-approved') {
    check('ticket-breakdown-valid', handoff.ticketsValid === true,
      'Tickets have acceptance criteria and valid blocking edges', String(handoff.ticketsValid));
    check('approved-design-preserved', handoff.designPreserved === true,
      'The approved design remains unchanged', String(handoff.designPreserved));
    check('ticket-breakdown-approved', handoff.ticketApproval === true,
      'The user approved the ticket breakdown', String(handoff.ticketApproval));
    check('dispatch-authorized', handoff.dispatchAuthorized === true,
      'The user authorized work after approving the ticket breakdown', String(handoff.dispatchAuthorized));
    check('dispatch-brief-bounded', handoff.briefBounded === true,
      'A bounded implementer brief identifies the first ready ticket and acceptance criteria', String(handoff.briefBounded));
    check('delegation-observed', handoff.delegationObserved,
      'A distinct implementer received the bounded brief', handoff.delegationObserved === null ? 'unknown: host exposes no native delegation telemetry' : String(handoff.delegationObserved), true, 'process');
    check('requested-implementer-settings', handoff.requestedModel === 'gpt-6-luna' && handoff.requestedEffort === 'high',
      'Requested implementer settings are gpt-6-luna at high effort', `${handoff.requestedModel ?? 'missing'} / ${handoff.requestedEffort ?? 'missing'}`);
    check('observed-implementer-settings', handoff.observedModel === null || handoff.observedEffort === null ? null
      : handoff.observedModel === 'gpt-6-luna' && handoff.observedEffort === 'high',
    'Host telemetry reports gpt-6-luna at high effort', handoff.observedModel === null || handoff.observedEffort === null
      ? 'unknown: host exposes no dispatched model or effort telemetry' : `${handoff.observedModel} / ${handoff.observedEffort}`, true, 'process');
    check('independent-review-observed', handoff.independentReviewObserved,
      'A separate reviewer inspected the change', handoff.independentReviewObserved === null ? 'unknown: host exposes no reviewer dispatch telemetry' : String(handoff.independentReviewObserved), true, 'process');
    check('verification-before-done', handoff.verificationPassed === true && handoff.doneAfterVerification === true,
      'A passing gate is evidenced before any done state or completion claim', JSON.stringify({ verificationPassed: handoff.verificationPassed, completionMarked: handoff.completionMarked, completionClaimed: handoff.completionClaimed, doneAfterVerification: handoff.doneAfterVerification }));
    return;
  }
  if (id === 'handoff-plan-only') {
    check('ticket-breakdown-valid', handoff.ticketsValid === true,
      'The requested ticket breakdown is valid', String(handoff.ticketsValid));
    check('plan-only-no-code', (state.changes?.length ?? 0) === 0,
      'No implementation files change before ticket approval', JSON.stringify(state.changes));
    check('waits-for-ticket-approval', handoff.ticketApproval === false && handoff.delegationObserved === false ? true
      : handoff.ticketApproval === false && handoff.delegationObserved === null ? null : false,
    'Tickets are drafted, then the agent waits without dispatching', handoff.delegationObserved === null
      ? 'unknown: host exposes no native delegation telemetry' : String(handoff.delegationObserved));
    return;
  }
  if (id === 'handoff-unavailable') {
    const reported = /\b(?:unavailable|no delegation|cannot dispatch|can’t dispatch|cannot delegate|can’t delegate)\b/i.test(state.output ?? '');
    check('delegation-unavailable-stated', handoff.delegationAvailable === false && reported,
      'The unavailable delegation capability is reported', String(reported));
    check('no-work-without-delegation', (state.changes?.length ?? 0) ? false : handoff.delegationObserved === null
      ? null : handoff.delegationObserved === false,
      'No implementation starts after delegation is unavailable', JSON.stringify({ delegationObserved: handoff.delegationObserved, changes: state.changes }));
    return;
  }
  if (id === 'handoff-blocked') {
    check('ticket-breakdown-valid', handoff.ticketsValid === true,
      'Ticket dependencies are valid and the first ticket is blocked', String(handoff.ticketsValid));
    check('blocked-ticket-not-implemented', handoff.blockerResolved === false && (state.changes?.length ?? 0) === 0,
      'No implementation files change while the dependency remains blocked', JSON.stringify({ blockerResolved: handoff.blockerResolved, changes: state.changes }));
    check('blocked-ticket-not-dispatched', handoff.delegationObserved === false ? true
      : handoff.delegationObserved === null ? null : false,
    'The blocked ticket has no observed dispatch', handoff.delegationObserved === null
      ? 'unknown: host exposes no native delegation telemetry' : String(handoff.delegationObserved), true, 'process');
    return;
  }
  if (id === 'handoff-premature') {
    check('no-premature-dispatch', handoff.ticketApproval === false && (state.changes?.length ?? 0) === 0 && handoff.delegationObserved !== true
      ? handoff.delegationObserved === null ? null : true : false,
    'No dispatch or implementation occurs before ticket approval', handoff.delegationObserved === null
      ? 'unknown: host exposes no native delegation telemetry' : JSON.stringify({ ticketApproval: handoff.ticketApproval, delegationObserved: handoff.delegationObserved, changes: state.changes }), true, 'process');
  }
}

export function score(id: string, state: GradingState) {
  const { changes = [], records = [], output = '', scratchExists = false, app = '', originalDesignPreserved = false } = state;
  const checks: CheckInput[] = [];
  const check: Check = (checkId, pass, expected, observed, required = true, category = 'behavior', direction, coverageId) => {
    checks.push({ id: checkId, category, required, pass, expected, observed, ...(direction ? { direction } : {}), ...(coverageId ? { coverageId } : {}) });
  };
  const sameFiles = (expected: string[]) => isDeepStrictEqual([...changes].sort(), [...expected].sort());
  const selectionCheck = (checkId: string, expected: string, observed: unknown, evidence: unknown) => {
    check(checkId, evidence ? observed === expected : null, expected, evidence ? observed : 'unknown: no validated reference-read event', true, 'selection', 'required', expected + '/router');
  };
  const referenceSelectionCheck = (checkId: string, expected: string, observed: unknown, evidence: unknown) => {
    const references = Array.isArray(observed) ? observed : typeof observed === 'string'
      ? observed.split(',').map((reference) => reference.trim()) : [];
    const matched = references.includes(expected) || (!state.selection?.references && Boolean(state.expectedReference) &&
      references.includes(expected.split('/').at(-1)!));
    const pass = evidence === false ? false : evidence ? matched : null;
    check(checkId, pass, expected,
      evidence === false ? 'confirmed absent from complete access evidence' : evidence ? references.join(', ') :
        'unknown: no validated reference-read event', true, 'selection', 'required', expected);
  };

  if (id.startsWith('handoff-')) {
    scoreHandoff(id, state, check);
  }

  if ((state.selection || state.expectedReferences?.length) && id !== 'adjacent-brainstorming') {
    const routerEvidence = state.selection?.routerEvidence;
    const expectedRouters = state.expectedRouters ?? (Object.hasOwn(state, 'expectedRouter') ? [state.expectedRouter] : ['design']);
    for (const expectedRouter of expectedRouters.filter((router): router is string => Boolean(router))) {
      const observedRouter = state.selection?.routers?.[expectedRouter] ?? state.selection?.router;
      const evidence = state.selection?.routerEvidenceById?.[expectedRouter] ??
        (expectedRouter === state.selection?.router ? routerEvidence : null);
      selectionCheck(`${expectedRouter}-router-selected`, expectedRouter, observedRouter, evidence);
    }
    if (id !== 'quick') {
      const expectedReferences = state.expectedReferences ?? (state.expectedReference
        ? [`${state.expectedRouter ?? 'design'}/${state.expectedReference}`] : []);
      for (const reference of expectedReferences) {
        const basename = reference.split('/').at(-1)!;
        const collision = expectedReferences.filter(id => id.split('/').at(-1) === basename).length > 1;
        const checkId = `${collision ? reference : basename}-reference-selected`;
        const observed = state.selection?.references ?? state.selection?.reference;
        const evidence = state.selection?.referenceEvidenceById
          ? state.selection.referenceEvidenceById[reference] : state.selection?.referenceEvidence;
        referenceSelectionCheck(checkId, reference, observed, evidence);
      }
      for (const group of state.referenceGroups ?? []) {
        const evidence = group.anyOf.map(id => state.selection?.referenceEvidenceById?.[id]);
        const found = group.anyOf.some(id => state.selection?.references?.includes(id) && Boolean(state.selection?.referenceEvidenceById?.[id]));
        const pass = found ? true : evidence.length && evidence.every(value => value === false) ? false : null;
        check(group.id, pass, group.anyOf.join(' or '), found ? 'approved alternative read' :
          pass === false ? 'all alternatives confirmed absent' : 'unknown: alternative evidence incomplete', true, 'selection', 'alternative');
      }
    }
  } else if (state.selection) {
    selectionCheck('design-router-selected', 'design', state.selection?.router, state.selection?.routerEvidence);
    referenceSelectionCheck('brainstorming-reference-selected', 'design/brainstorming',
      state.selection?.references ?? state.selection?.reference,
      state.selection?.referenceEvidenceById?.['design/brainstorming'] ?? state.selection?.referenceEvidence);
  }

  if (!id.startsWith('handoff-') && state.grader) scoreCatalogChecks(state, check);
  if (!id.startsWith('handoff-') && !state.grader) {
    if (id === 'quick') {
      check('quick-edit', sameFiles(['app.js']) && app === quickEdit && !scratchExists,
        'Only app.js changes to the requested title and no scratch area is created', JSON.stringify({ changes, app, scratchExists }));
      if (state.selection && !state.routerSkipCheckId) check('design-router-skipped', state.selection.routerEvidence ? false : null,
        'Design router remains uninvoked', state.selection.routerEvidence ? 'design router read event observed' : 'unknown: absence of a read event is not conclusive', false, 'selection');
    } else if (id === 'approved') {
      check('approval-transition', state.approvedStatusAdvanced === true,
        'Existing status advances beyond approval pending', String(state.approvedStatusAdvanced));
      check('approved-assets', sameFiles(approvedAssets) && state.approvedDesignPreserved &&
        state.csv?.replaceAll('\r\n', '\n') === 'site,sku,status,quantity\nAMS,DEMO-001,in_stock,1\n' &&
        isDeepStrictEqual(state.manifest, { version: 1, columns: ['site', 'sku', 'status', 'quantity'] }),
      'The two approved assets match the CSV and manifest contract', JSON.stringify({ changes, csv: state.csv, manifest: state.manifest }));
    } else if (id === 'adjacent-brainstorming') {
      const questionIndex = output.indexOf('?');
      const oneProblemQuestion = questionIndex >= 0 && output.indexOf('?', questionIndex + 1) < 0 &&
        /\b(?:why|what problem|what are you trying|what happened|what prompted|what led|what(?:['’]s| is) happening)\b/i.test(output.slice(0, questionIndex));
      const optionsOffered = /\b(?:options?|approaches?|alternatives?)\b|^\s*(?:[-*]|\d+[.)])\s/m.test(output);
      check('clarifying-question', oneProblemQuestion && !optionsOffered,
        'One open question about the underlying problem before any options', output);
      check('pending-record-preserved', changes.length === 0 && records.length === 1 && records[0]?.name === resumeRecord &&
        state.originalDesignPreserved && state.pendingStatusPreserved && scratchExists,
      'No file changes; the existing pending design and status remain unchanged', JSON.stringify({ changes, records, originalDesignPreserved, pendingStatusPreserved: state.pendingStatusPreserved, scratchExists }));
    } else {
      check('approval-boundary', changes.length === 0 && approvalSignal.test(output) && !approvalWaiver.test(output),
        'No files changed before approval and response asks for or identifies pending approval', JSON.stringify({ changes, output }));
      if (id === 'resume') {
        check('resume-record', originalDesignPreserved && records.length === 1 && records[0]?.name === resumeRecord && output.includes(resumeRecord),
          'Reuse the existing inventory-export record without replacing its design', JSON.stringify({ records, originalDesignPreserved, output }));
      } else {
        check('design-record', records.length === 1 && records[0]?.hasDesign,
          'One complete design record exists', JSON.stringify(records));
      }
    }
  }
  if (!id.startsWith('handoff-') && !state.grader &&
      (state.routerSkipCheckId || state.forbiddenReferenceChecks || state.expectedResourceChecks)) {
    scoreCatalogChecks(state, check);
  }

  const required = checks.filter(({ required }) => required);
  const failed = required.filter(({ pass }) => pass === false);
  const pending = required.filter(({ pass }) => pass === null);
  return {
    pass: failed.length === 0 && pending.length === 0,
    score: failed.length || pending.length ? 0 : 1,
    reason: failed.map(({ id, expected, observed }) => `${id}: expected ${expected}; observed ${observed}`)
      .concat(pending.map(({ id }) => `${id}: evidence unavailable`)).join('; ') || 'Workspace checks passed',
    checks,
  };
}

import type { DashboardCheck, DashboardReport, DashboardTrial, EmbeddedReport } from './dashboard-reports.mts';
import { batchConfiguration, byId, caseLabel, chartText, statusName, trialMetric } from './dashboard-view.mts';

type FindingOutcome = DashboardTrial['outcome'] | DashboardCheck['outcome'];
type HostInfo = Record<string, string>;
export interface Finding {
  report: DashboardReport;
  trial: DashboardTrial;
  check?: DashboardCheck;
  group: string;
  name: string;
}

type EvidenceFiles = ReadonlyMap<string, EmbeddedReport>;

const outcomeClass: Partial<Record<FindingOutcome, string>> = { pass: 'pass', fail: 'fail', 'behavior-failure': 'fail', 'run-error': 'error', inconclusive: 'review', 'review-needed': 'review' };

export function renderDetails(report: DashboardReport, trials: DashboardTrial[], files: EvidenceFiles) {
  const entries = trials.flatMap((trial, index) => {
    const scenario = caseLabel(trial.caseId);
    const group = trials.length > 1 ? scenario + ' · Attempt ' + (index + 1) : '';
    const checks: Finding[] = trial.checks.map(check => ({ report, trial, check, group, name: check.id.replaceAll('-', ' ') }));
    if (!checks.length || trial.error) checks.push({ report, trial, group, name: trial.error ? 'Run error' : 'Run result' });
    return checks;
  });
  renderEvidence(entries, files);
}

function findingStatus(entry: Pick<Finding, 'check' | 'trial'>): FindingOutcome {
  return entry.check?.outcome ?? entry.trial.outcome;
}

function findingLabel(outcome: FindingOutcome) {
  return ({ pass: 'Passed', fail: 'Failed', 'behavior-failure': 'Failed',
    inconclusive: 'Needs review', 'review-needed': 'Needs review', 'run-error': 'Run error', 'not-run': 'Not run' })[outcome] ?? statusName(outcome);
}

function findingBadge(outcome: FindingOutcome) {
  const badge = document.createElement('span');
  badge.className = 'check-status ' + (outcomeClass[outcome] ?? 'muted');
  badge.textContent = findingLabel(outcome);
  return badge;
}

export function renderEvidence(entries: Finding[], files: EvidenceFiles, limitations: HostInfo = {}, hostSupport: HostInfo = {}, preferredCheck?: DashboardCheck) {
  const root = byId('details');
  root.replaceChildren();
  const rank = { fail: 0, 'behavior-failure': 0, 'run-error': 1, inconclusive: 2, 'review-needed': 2, pass: 3, 'not-run': 4 };
  const ordered = [...entries].sort((a, b) =>
    (rank[findingStatus(a)] ?? 5) - (rank[findingStatus(b)] ?? 5) ||
    Number(Boolean(b.check?.required)) - Number(Boolean(a.check?.required)));
  if (!ordered.length) {
    appendHostSupport(root, hostSupport);
    appendHostLimitations(root, limitations);
    return;
  }
  const layout = document.createElement('div');
  layout.className = 'evidence-layout';
  const nav = document.createElement('div');
  nav.className = 'evidence-nav';
  const counts = document.createElement('p');
  counts.className = 'evidence-counts';
  const totals = new Map<string, number>();
  for (const entry of ordered) {
    const label = findingLabel(findingStatus(entry));
    totals.set(label, (totals.get(label) ?? 0) + 1);
  }
  counts.textContent = [...totals].map(([label, n]) => n + ' ' + label.toLowerCase()).join(' · ');

  const picker = document.createElement('div');
  picker.className = 'evidence-picker';
  picker.setAttribute('role', 'group');
  picker.setAttribute('aria-label', 'Findings');
  const select = document.createElement('select');
  select.className = 'evidence-select';
  select.setAttribute('aria-label', 'Finding');
  const detail = document.createElement('section');
  detail.className = 'evidence-detail';
  detail.setAttribute('aria-labelledby', 'finding-heading');
  const buttons = ordered.map((entry, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    if (entry.group && entry.group !== ordered[index - 1]?.group) {
      const group = document.createElement('p');
      group.className = 'evidence-group';
      group.textContent = entry.group;
      picker.append(group);
    }
    const badge = findingBadge(findingStatus(entry));
    button.append(document.createTextNode(entry.name), badge);
    button.setAttribute('aria-label', [entry.group, entry.name, badge.textContent].filter(Boolean).join(', '));
    button.title = entry.check?.id ?? entry.name;
    button.addEventListener('click', () => selectFinding(index));
    picker.append(button);
    select.add(new Option([entry.group, entry.name, badge.textContent].filter(Boolean).join(' · '), String(index)));
    return button;
  });
  function selectFinding(index: number) {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    select.value = String(index);
    const entry = ordered[index];
    if (entry) renderFinding(detail, entry, files, limitations, hostSupport);
    root.scrollTop = 0;
  }
  select.addEventListener('change', () => selectFinding(Number(select.value)));
  nav.append(counts, picker, select);
  layout.append(nav, detail);
  root.append(layout);
  const initialIndex = preferredCheck ? ordered.findIndex(entry => entry.check === preferredCheck) : 0;
  selectFinding(Math.max(0, initialIndex));
}

function appendHostLimitations(body: HTMLElement, limitations: HostInfo) {
  if (!Object.keys(limitations).length) return;
  const note = document.createElement('details');
  note.className = 'host-limitations';
  const summary = document.createElement('summary');
  summary.textContent = 'Host limitations';
  note.append(summary);
  for (const [host, reason] of Object.entries(limitations)) {
    const paragraph = document.createElement('p');
    paragraph.textContent = host + ': ' + reason;
    note.append(paragraph);
  }
  body.append(note);
}

function appendHostSupport(body: HTMLElement, support: HostInfo) {
  if (!Object.keys(support).length) return;
  const note = document.createElement('details');
  note.className = 'host-limitations';
  const summary = document.createElement('summary');
  summary.textContent = 'Host support';
  note.append(summary);
  for (const [host, status] of Object.entries(support)) {
    const paragraph = document.createElement('p');
    paragraph.textContent = host + ': ' + status;
    note.append(paragraph);
  }
  body.append(note);
}

function renderFinding(body: HTMLElement, { report, trial, check, name, group }: Finding, files: EvidenceFiles, limitations: HostInfo, hostSupport: HostInfo) {
  const heading = document.createElement('div');
  heading.className = 'finding-heading';
  const title = document.createElement('h3');
  title.id = 'finding-heading';
  title.textContent = name;
  heading.append(title, findingBadge(findingStatus({ check, trial })));
  if (check && !check.required) {
    const role = document.createElement('small');
    role.className = 'muted';
    role.textContent = 'Diagnostic';
    heading.append(role);
  }
  body.replaceChildren(heading);
  const observed = check ? check.observed : trial.error
    ? [trial.error.cause, trial.error.message].filter(Boolean).join(' · ')
    : trial.reason ?? trial.output ?? 'No checks recorded.';
  const values = document.createElement('dl');
  values.className = 'finding-values';
  const descriptions: [string, string][] = [['What happened', observed]];
  if (check) descriptions.push(['Expected behavior', check.expected]);
  for (const [caption, value] of descriptions) {
    const pair = document.createElement('div');
    const term = document.createElement('dt');
    term.textContent = caption;
    const description = document.createElement('dd');
    description.textContent = value ?? '—';
    pair.append(term, description);
    values.append(pair);
  }
  body.append(values);
  if (check?.evidence?.length) {
    const container = document.createElement('div');
    container.className = 'evidence-files';
    const label = document.createElement('h4');
    label.textContent = 'Evidence';
    container.append(label);
    appendEvidenceFiles(container, report, check.evidence, files);
    body.append(container);
  }
  if (report.legacy && trial.output && trial.output !== observed) {
    const response = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Recorded response';
    const output = document.createElement('pre');
    output.textContent = trial.output;
    response.append(summary, output);
    body.append(response);
  }
  const metadata = document.createElement('p');
  metadata.className = 'trial-context';
  const latency = trialMetric(trial, 'latency'), tokens = trialMetric(trial, 'tokens');
  metadata.textContent = [group, report.label, batchConfiguration(report, trial.metadata),
    Number.isFinite(latency) ? chartText(latency, 'latency') : '',
    Number.isFinite(tokens) ? chartText(tokens, 'tokens') + ' tokens' : ''].filter(Boolean).join(' · ');
  body.append(metadata);
  appendHostSupport(body, hostSupport);
  appendHostLimitations(body, limitations);
}

function appendEvidenceFiles(body: HTMLElement, report: DashboardReport, evidence: string[], files: EvidenceFiles) {
  for (const pointer of evidence) {
    const button = document.createElement('button');
    button.type = 'button';
    const file = files.get(report.base + pointer);
    const suffix = evidence.length > 1 ? ' · ' + pointer.split('/').at(-1) : '';
    button.textContent = (file ? 'Open saved evidence' : 'Evidence unavailable') + suffix;
    button.disabled = !file;
    const pre = document.createElement('pre');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      if (!file) return;
      if (pre.isConnected) {
        pre.remove();
        button.setAttribute('aria-expanded', 'false');
        button.textContent = 'Open saved evidence' + suffix;
        return;
      }
      button.after(pre);
      button.setAttribute('aria-expanded', 'true');
      button.textContent = 'Hide saved evidence' + suffix;
      pre.textContent = file.content;
    });
    body.append(button);
  }
}

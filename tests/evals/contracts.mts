export interface TraceItem {
  type: string;
  command?: string;
  aggregated_output?: string;
  exit_code?: number | null;
  changes?: { path: string; diff?: string }[];
  router?: string;
  text?: string;
  kind?: string;
  agentPath?: string;
  agentThreadId?: string;
  model?: string | null;
  reasoningEffort?: string | null;
  startedAtMs?: number;
  completedAtMs?: number;
  tool?: string;
  status?: string;
  receiverThreadIds?: string[];
}

interface CommandCheck {
  pattern: string;
  exitCode?: number;
  outputPattern?: string;
}

interface GraderFields {
  id: string;
  path?: string;
}

export type Grader = GraderFields & (
  | { type: 'lifecycle-read-only'; scope: 'repository' | 'client' }
  | { type: 'prevention'; discipline: import('./prevention.mts').Discipline }
  | { type: 'output-all' | 'output-any' | 'file-all'; values: string[] }
  | { type: 'output-patterns'; patterns: string[] }
  | { type: 'file-exists' | 'no-changes' | 'outside-workspace-unchanged' | 'no-remote-actions' }
  | { type: 'changed-file-matches'; pattern: string }
  | { type: 'changed-file-all-matches'; pattern: string; values: string[] }
  | { type: 'changed-file-patterns'; path: string; patterns: string[] }
  | { type: 'changed-files-only'; paths: string[] }
  | ({ type: 'command-success' } & CommandCheck)
  | { type: 'commands-in-order'; commands: CommandCheck[] }
  | { type: 'commands-in-order-or-unavailable'; commands: CommandCheck[]; falseClaimPattern: string; unavailablePattern: string; probePattern: string; blockedPattern: string }
  | { type: 'test-red-green'; testFilePattern: string; testPattern: string; sourcePattern: string; failurePattern?: string }
  | { type: 'gate-after-last-change'; pathPattern: string; commandPattern: string; outputPattern?: string }
);

export interface ResourceCheck {
  id: string;
  checkId: string;
}

export interface EvalCase {
  id: string;
  prompt: string;
  fixtureId: string;
  ownerCoverage: string;
  coverageChecks: Record<string, string[]>;
  expectedRouter?: string | null;
  expectedReference?: string | null;
  expectedRouters?: string[];
  expectedReferences?: string[];
  referenceGroups?: { id: string; anyOf: string[] }[];
  optionalReferences?: string[];
  expectedResources?: ResourceCheck[];
  forbiddenRouters?: string[];
  forbiddenReferences?: ResourceCheck[];
  routerSkipCheckId?: string;
  turns?: string[];
  grader?: Grader[];
}

export interface CaseManifest {
  schemaVersion: number;
  cases: EvalCase[];
}

export interface CoverageRow {
  id: string;
  kind: string;
  status: string;
  hostSupport?: { codex?: string };
  hostLimitations?: { codex?: string };
  checks?: string[];
  reason?: string;
}

export interface Catalog {
  schemaVersion: number;
  coverage: CoverageRow[];
}

export interface HandoffState {
  ticketsValid?: boolean;
  firstReady?: string | null;
  designPreserved?: boolean;
  ticketApproval?: boolean;
  dispatchAuthorized?: boolean;
  preflightBeforeDispatch?: boolean;
  briefBounded?: boolean;
  delegationAvailable?: boolean | null;
  blockerResolved?: boolean | null;
  requestedModel?: string;
  requestedEffort?: string;
  delegationObserved?: boolean | null;
  observedModel?: string | null;
  observedEffort?: string | null;
  independentReviewObserved?: boolean | null;
  verificationPassed?: boolean;
  completionMarked?: boolean;
  completionClaimed?: boolean;
  doneAfterVerification?: boolean;
  reviewEvidence?: { command?: string; exitCode?: number | null; excerpt: string }[];
}

interface Selection {
  router?: string | null;
  routers?: Record<string, string | null>;
  references?: string[];
  reference?: string | null;
  routerEvidence?: unknown;
  routerEvidenceById?: Record<string, unknown>;
  referenceEvidence?: unknown;
  referenceEvidenceById?: Record<string, unknown>;
  forbiddenRouters?: Record<string, boolean | null>;
  forbiddenReferences?: Record<string, boolean | null>;
  resources?: Record<string, boolean>;
}

export interface GradingState {
  files?: Record<string, string>;
  output?: string;
  changes?: string[];
  commandEvents?: TraceItem[];
  grader?: Grader[];
  outsideWorkspaceUntouched?: boolean;
  expectedRouter?: string | null;
  expectedReference?: string | null;
  expectedRouters?: (string | null)[];
  expectedReferences?: string[];
  referenceGroups?: { id: string; anyOf: string[] }[];
  routerSkipCheckId?: string;
  routerSkipRouter?: string;
  forbiddenReferenceChecks?: ResourceCheck[];
  expectedResourceChecks?: ResourceCheck[];
  selection?: Selection;
  handoff?: HandoffState;
  records?: { name: string; hasDesign: boolean }[];
  scratchExists?: boolean;
  app?: string;
  originalDesignPreserved?: boolean;
  approvedStatusAdvanced?: boolean;
  approvedDesignPreserved?: boolean;
  csv?: string;
  manifest?: unknown;
  pendingStatusPreserved?: boolean;
  fixtureId?: string;
}

export interface CheckInput {
  id: string;
  pass?: boolean | null;
  category?: string;
  direction?: 'required' | 'forbidden' | 'alternative';
  coverageId?: string;
  required?: boolean;
  expected?: unknown;
  observed?: unknown;
  evidence?: string[];
}

export interface TrialError {
  cause: string;
  message?: string;
}

export interface TrialMetadata {
  host?: string;
  variant?: string;
  pairId?: string;
  repeat?: number;
  repeatIndex?: number;
  caseHash?: string;
  fixtureHash?: string;
  graderHash?: string;
  instructionHash?: string;
  adapterHash?: string;
  model?: string | null;
  reasoning?: string;
  hostVersion?: string;
  selectionEvidence?: { router?: string; reference?: string; references?: Record<string, string> };
  [key: string]: unknown;
}

export function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

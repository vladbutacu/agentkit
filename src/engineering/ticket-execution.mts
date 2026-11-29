import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../hooks/engineering/session-stats.mjs";
import { dispatchEvidence, loadProfile } from "./codex-implementer.mjs";
import { ExecutionRecord } from "./ticket-execution-record.mjs";
import { fingerprint, readTickets } from "./ticket-execution-tickets.mjs";
import { resolveExisting, runCommand, runGate, sameDirectory, withLogs, TicketWorktree, type CommandRunner, type WorktreeSnapshot } from "./ticket-execution-worktree.mjs";
import { checkFeaturePreflight } from "./ticket-preflight.mjs";

export { dispatchEvidence, loadProfile, ProfileUnavailable } from "./codex-implementer.mjs";
export { runCommand, runGate, type CommandRunner } from "./ticket-execution-worktree.mjs";
export { checkFeaturePreflight } from "./ticket-preflight.mjs";

export class InvalidTransition extends Error {}

type Evidence = {
  command?: string[]; passed?: boolean; findings?: string[]; error?: string;
  output?: string; log?: string; exit_code?: number; at?: string;
  result?: string; stderr_log?: string; reviewer?: string; change_fingerprint?: string; changed_paths?: string[];
};
type Ticket = {
  file: string; text: string; blockers: string[]; status: string;
  attempt_id?: string; started_at?: string; dispatch_log?: string;
  baseline?: WorktreeSnapshot; review?: Evidence; verification?: Evidence;
  worker_result?: { exit_code: number; log: string; reconciled?: boolean };
};
type Attempt = {
  ticket: string; status: string; started_at: string; dispatch_log: string; worktree: string;
  command: string[]; profile: ReturnType<typeof dispatchEvidence>; worktree_isolated: boolean;
  worker_exit_code?: number; stderr_log?: string; finished_at?: string; error?: string;
  reconciliation_evidence?: string; reconciled_at?: string;
  review_run?: Evidence; review?: Evidence; verification?: Evidence;
  review_change_paths?: string[]; review_change_fingerprint?: string;
};
type State = {
  version: 1; repository: string; tickets: Record<string, Ticket>; attempts: Record<string, Attempt>;
  created_at: string; status?: string; worktree_path?: string; worktree_error?: string; profile_error?: string;
  scope_approved?: boolean; tickets_approved?: boolean; approved_scope_fingerprint?: string;
  approved_scope?: string; ticket_fingerprint?: string; ticket_directory?: string; validation_errors?: string[];
};
type Claim = { ticket: string; attempt_id: string; dispatch_log: string };
type Approval = { scopeApproved?: boolean; ticketsApproved?: boolean; planOnly?: boolean; approvedScope?: string };
type Options = { profileDirectory?: string; codexBinary?: string; commandRunner?: CommandRunner };

const now = () => new Date().toISOString();
const gateCommand = ["make", "test"];
const isIoError = (error: unknown) => isRecord(error) && typeof error.code === "string";
const textOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === "string");

function decodeState(input: unknown): State {
  if (!isRecord(input) || input.version !== 1 || typeof input.repository !== "string" ||
      typeof input.created_at !== "string" || !isRecord(input.tickets) || !isRecord(input.attempts)) {
    throw new Error("Invalid ticket execution record");
  }
  for (const [id, ticket] of Object.entries(input.tickets)) {
    if (!/^[0-9]{2}$/.test(id) || !isRecord(ticket) || typeof ticket.file !== "string" ||
      typeof ticket.text !== "string" || typeof ticket.status !== "string" ||
      !isTextList(ticket.blockers) || ticket.blockers.some((blocker) => !/^[0-9]{2}$/.test(blocker))) {
      throw new Error("Invalid ticket in execution record");
    }
  }
  for (const [id, attempt] of Object.entries(input.attempts)) {
    if (!/^[a-f0-9-]{36}$/.test(id) || !isRecord(attempt) || typeof attempt.ticket !== "string" ||
      typeof attempt.status !== "string" || typeof attempt.worktree !== "string" ||
      typeof attempt.dispatch_log !== "string" || !isTextList(attempt.command)) {
      throw new Error("Invalid attempt in execution record");
    }
  }
  return input as State;
}

function relatedLog(path: string, suffix: string): string {
  return path.replace(/\.[^.]+$/, suffix);
}

export class TicketRunner {
  readonly repository: string;
  readonly ticketDirectory: string;
  readonly statePath: string;
  commandRunner: CommandRunner;
  state: State;
  private readonly record: ExecutionRecord<State>;
  private readonly worktree: TicketWorktree;
  private readonly codexBinary: string;

  constructor(repository: string, ticketDirectory: string, statePath: string, private readonly options: Options = {}) {
    this.repository = resolveExisting(repository);
    this.ticketDirectory = resolveExisting(ticketDirectory);
    this.statePath = resolveExisting(statePath);
    this.commandRunner = options.commandRunner ?? runCommand;
    this.codexBinary = options.codexBinary ?? "codex";
    this.worktree = new TicketWorktree(this.repository, (command, config) => this.commandRunner(command, config));
    this.record = new ExecutionRecord(this.statePath, decodeState);
    this.state = this.record.load() ?? this.emptyState();
  }

  private emptyState(): State {
    return { version: 1, repository: this.repository, tickets: {}, attempts: {}, created_at: now() };
  }

  private locked<R>(action: () => R): R {
    return this.record.locked((record) => {
      this.state = record ?? this.emptyState();
      return action();
    });
  }

  private save(): void {
    this.record.save(this.state);
  }

  private setStatus(status: string): string {
    this.state.status = status;
    this.save();
    return status;
  }

  start(options: Approval = {}): string {
    return this.locked(() => this.startLocked(options));
  }

  private startLocked({ scopeApproved, ticketsApproved, planOnly, approvedScope }: Approval): string {
    const state = this.state;
    if (state.repository !== this.repository) return this.setStatus("checkout-mismatch");
    if (state.worktree_path) {
      try {
        this.worktree.validate(state.worktree_path);
      } catch (error) {
        state.worktree_error = textOf(error);
        return this.setStatus("worktree-error");
      }
    }
    if (scopeApproved !== undefined) state.scope_approved = scopeApproved;
    if (ticketsApproved !== undefined) state.tickets_approved = ticketsApproved;
    if (approvedScope !== undefined) {
      const digest = fingerprint(approvedScope);
      if (state.approved_scope_fingerprint !== undefined && state.approved_scope_fingerprint !== digest) {
        return this.setStatus("scope-fingerprint-changed");
      }
      state.approved_scope_fingerprint = digest;
      state.approved_scope = approvedScope;
    }
    if (state.scope_approved !== true) return this.setStatus("authorization-required");
    if (planOnly) return this.setStatus("plan-only");
    if (state.tickets_approved !== true) return this.setStatus("ticket-approval-required");
    if (!state.approved_scope_fingerprint) return this.setStatus("scope-fingerprint-required");

    const { tickets, problems, digest } = readTickets(this.ticketDirectory);
    if (problems.length) {
      state.validation_errors = problems;
      return this.setStatus("tickets-invalid");
    }
    if (state.ticket_fingerprint && state.ticket_fingerprint !== digest) return this.setStatus("ticket-fingerprint-changed");
    if (state.ticket_directory && state.ticket_directory !== this.ticketDirectory) return this.setStatus("ticket-directory-changed");
    const existing = Object.values(state.tickets);
    if (existing.length) {
      if (Object.values(state.attempts).some((item) => ["dispatching", "worker-interrupted"].includes(item.status))) {
        return this.setStatus("attempt-unknown");
      }
      if (existing.some((item) => item.status === "worker-error")) return this.setStatus("worker-error");
      if (existing.some((item) => item.status === "running")) return this.setStatus("resumed");
      if (existing.every((item) => item.status === "complete")) return this.setStatus("complete");
    } else {
      state.tickets = tickets;
      state.ticket_directory = this.ticketDirectory;
      state.ticket_fingerprint = digest;
      delete state.validation_errors;
    }
    return this.setStatus("ready");
  }

  readyTicket(): string | undefined {
    const { status, tickets } = this.state;
    if (status !== "ready" && status !== "resumed") return undefined;
    if (Object.values(tickets).some((item) => ["running", "verification-failed", "worker-error"].includes(item.status))) return undefined;
    return Object.keys(tickets).sort().find((number) => {
      const ticket = tickets[number];
      return ticket?.status === "pending" && ticket.blockers.every((blocker) => tickets[blocker]?.status === "complete");
    });
  }

  private requireApprovedScope(): ReturnType<typeof readTickets>["tickets"] {
    const state = this.state;
    if (state.repository !== this.repository) throw new InvalidTransition("Approved execution state belongs to a different checkout");
    if (state.scope_approved !== true || state.tickets_approved !== true || !state.approved_scope ||
      fingerprint(state.approved_scope) !== state.approved_scope_fingerprint) {
      throw new InvalidTransition("Dispatch, review, and verification require the approved scope");
    }
    if (state.ticket_directory !== this.ticketDirectory) throw new InvalidTransition("Approved execution state belongs to a different ticket directory");
    const { tickets, problems, digest } = readTickets(this.ticketDirectory);
    if (problems.length) {
      state.validation_errors = problems;
      this.setStatus("tickets-invalid");
      throw new InvalidTransition("Approved tickets no longer pass validation");
    }
    if (digest !== state.ticket_fingerprint) {
      this.setStatus("ticket-fingerprint-changed");
      throw new InvalidTransition("Approved ticket contents changed");
    }
    if (Object.keys(state.tickets).length !== Object.keys(tickets).length ||
      Object.entries(state.tickets).some(([id, item]) => tickets[id]?.blockers.join(",") !== item.blockers.join(","))) {
      throw new InvalidTransition("Persisted ticket dependencies do not match approved tickets");
    }
    return tickets;
  }

  activeAttempt(ticket: string): string | undefined {
    const item = this.state.tickets[ticket];
    return item?.status === "running" ? item.attempt_id : undefined;
  }

  private ensureWorktree(): string {
    const worktree = this.worktree.ensure(this.state.worktree_path);
    if (!this.state.worktree_path) {
      this.state.worktree_path = worktree;
      this.save();
    }
    return worktree;
  }

  dispatchNext(brief: string): Claim | undefined {
    return this.locked(() => this.dispatchLocked(brief));
  }

  private dispatchLocked(brief: string): Claim | undefined {
    this.requireApprovedScope();
    const number = this.readyTicket();
    if (!number) return undefined;
    if (!new RegExp(`^Ticket\\s+${number}\\b`, "im").test(brief) || !/^Owned files:\s*\S/im.test(brief)) {
      throw new Error("Bounded brief must name the ticket and list its owned files");
    }
    let profile;
    try {
      profile = loadProfile(this.options.profileDirectory);
    } catch (error) {
      this.state.profile_error = textOf(error);
      this.setStatus("profile-unavailable");
      return undefined;
    }
    const approved = this.requireApprovedScope()[number];
    const ticket = this.state.tickets[number];
    if (!approved || !ticket) throw new InvalidTransition("Approved ticket disappeared before dispatch");
    let worktree, baseline;
    try {
      worktree = this.ensureWorktree();
      baseline = this.worktree.snapshot(worktree);
    } catch (error) {
      this.state.worktree_error = textOf(error);
      this.setStatus("worktree-error");
      return undefined;
    }
    const attemptId = randomUUID();
    const log = join(dirname(this.statePath), "attempts", `${number}-${attemptId}.jsonl`);
    const stderr = relatedLog(log, ".stderr.log");
    const command = [this.codexBinary, "exec", "--cd", worktree, "--model", profile.model,
      "-c", `model_reasoning_effort="${profile.reasoningEffort}"`, "--json", "-"];
    const started = now();
    ticket.baseline ??= baseline;
    Object.assign(ticket, { status: "running", attempt_id: attemptId, started_at: started, dispatch_log: log, text: approved.text });
    const attempt: Attempt = {
      ticket: number, status: "dispatching", profile: dispatchEvidence(profile), dispatch_log: log,
      started_at: started, worktree, worktree_isolated: true, command,
    };
    this.state.attempts[attemptId] = attempt;
    this.setStatus("resumed");
    const claim = { ticket: number, attempt_id: attemptId, dispatch_log: log };
    try {
      this.requireApprovedScope();
    } catch (error) {
      if (!(error instanceof InvalidTransition)) throw error;
      Object.assign(attempt, { status: "authorization-error", error: textOf(error) });
      ticket.status = "authorization-error";
      this.setStatus("authorization-error");
      return claim;
    }
    const prompt = `Implement approved ticket ${number}.\n\nTicket acceptance criteria:\n${ticket.text}\n\nBounded brief and owned files:\n${brief}\n`;
    try {
      const result = withLogs(log, stderr, (stdout, stderrFd) =>
        this.commandRunner(command, { cwd: worktree, input: prompt, stdout, stderr: stderrFd }));
      const failed = result.exitCode !== 0;
      Object.assign(attempt, { status: failed ? "worker-error" : "worker-returned", worker_exit_code: result.exitCode,
        stderr_log: stderr, finished_at: now() });
      ticket.worker_result = { exit_code: result.exitCode, log };
      if (failed) ticket.status = this.state.status = "worker-error";
      this.save();
    } catch (error) {
      const io = isIoError(error);
      Object.assign(attempt, { status: io ? "dispatch-error" : "worker-interrupted", error: textOf(error), finished_at: now() });
      if (io) ticket.status = "worker-error";
      this.setStatus(io ? "worker-error" : "attempt-unknown");
      if (!io) throw error;
    }
    return claim;
  }

  private attempt(ticket: string, id: string): { attempt: Attempt; item: Ticket } {
    const attempt = this.state.attempts[id];
    const item = this.state.tickets[ticket];
    if (!attempt || !item || attempt.ticket !== ticket || item.attempt_id !== id) {
      throw new InvalidTransition("Unknown or stale ticket attempt");
    }
    return { attempt, item };
  }

  runReview(ticket: string, attemptId: string): Evidence {
    return this.locked(() => this.reviewLocked(ticket, attemptId));
  }

  private reviewLocked(ticket: string, attemptId: string): Evidence {
    this.requireApprovedScope();
    const { attempt, item } = this.attempt(ticket, attemptId);
    if (attempt.worker_exit_code !== 0 || !["worker-returned", "review-failed", "reviewer-error", "review-required",
      "reviewer-interrupted", "reviewing"].includes(attempt.status)) {
      throw new InvalidTransition("Review requires a successful worker result");
    }
    const worktree = this.ensureWorktree();
    if (!sameDirectory(attempt.worktree, worktree)) {
      throw new InvalidTransition("Review attempt does not belong to the approved worktree");
    }
    const changes = this.worktree.snapshot(worktree);
    const { baseline } = item;
    const log = join(dirname(this.statePath), "attempts", `${ticket}-${attemptId}.review.jsonl`);
    const schema = relatedLog(log, ".schema.json");
    const resultPath = relatedLog(log, ".result.json");
    mkdirSync(dirname(schema), { recursive: true });
    writeFileSync(schema, JSON.stringify({
      type: "object", required: ["approved", "findings"], additionalProperties: false,
      properties: { approved: { type: "boolean" }, findings: { type: "array", items: { type: "string" } } },
    }, null, 2) + "\n", { mode: 0o600 });
    if (!baseline || changes.fingerprint === baseline.fingerprint) {
      delete attempt.review;
      delete item.review;
      attempt.status = "reviewer-error";
      attempt.review_run = { error: "No changes are verifiable against the ticket baseline", at: now() };
      this.setStatus("reviewer-error");
      return attempt.review_run;
    }
    const prompt = `Review ticket ${ticket} changes against this approved scope:\n${this.state.approved_scope}\n\n` +
      `Approved ticket and acceptance criteria:\n${item.text}\n\n` +
      `Paths already changed before this ticket: ${JSON.stringify(baseline.paths)}\nGit HEAD before this ticket: ${baseline.head}\n` +
      `Tracked diff before this ticket:\n${baseline.tracked_diff}\n\n` +
      "Compare the current worktree with that baseline. Credit only changes for this ticket.\n" +
      "Approve only if the changes are correct and the repository gate is not being assumed. Return every actionable finding. No findings means an empty list.";
    const command = [this.codexBinary, "exec", "--cd", worktree, "--sandbox", "read-only", "--json",
      "--output-schema", schema, "--output-last-message", resultPath, "-"];
    const stderr = relatedLog(log, ".stderr.log");
    rmSync(resultPath, { force: true });
    delete attempt.review;
    delete item.review;
    delete attempt.verification;
    delete item.verification;
    Object.assign(attempt, { status: "reviewing", review_change_fingerprint: changes.fingerprint, review_change_paths: changes.paths });
    this.save();
    let result;
    try {
      result = withLogs(log, stderr, (stdout, err) => this.commandRunner(command, { cwd: worktree, input: prompt, stdout, stderr: err }));
    } catch (error) {
      const io = isIoError(error);
      attempt.review_run = { command, reviewer: "codex-exec-review", log, stderr_log: stderr, error: textOf(error), at: now() };
      attempt.status = io ? "reviewer-error" : "reviewer-interrupted";
      this.setStatus(attempt.status);
      if (!io) throw error;
      return attempt.review_run;
    }
    const evidence: Evidence = {
      command, exit_code: result.exitCode, log, result: resultPath, stderr_log: stderr, reviewer: "codex-exec-review",
      change_fingerprint: changes.fingerprint, changed_paths: changes.paths, at: now(),
    };
    if (this.worktree.snapshot(worktree).fingerprint !== changes.fingerprint) {
      evidence.error = "Ticket changes changed during review";
    } else if (result.exitCode === 0 && statSync(resultPath, { throwIfNoEntry: false })?.isFile()) {
      try {
        const verdict: unknown = JSON.parse(readFileSync(resultPath, "utf8"));
        if (!isRecord(verdict) || typeof verdict.approved !== "boolean" || !isTextList(verdict.findings)) {
          throw new Error("Invalid review verdict");
        }
        evidence.passed = verdict.approved && verdict.findings.length === 0;
        evidence.findings = verdict.findings;
      } catch {
        evidence.error = "Reviewer did not return the required verdict";
      }
    } else {
      evidence.error = result.stderr || `Reviewer exited with status ${result.exitCode}`;
    }
    attempt.review_run = evidence;
    if (evidence.passed !== undefined) {
      attempt.review = item.review = evidence;
      attempt.status = evidence.passed ? "review-passed" : "review-failed";
    } else {
      attempt.status = this.state.status = "reviewer-error";
    }
    this.save();
    return evidence;
  }

  reconcileInterruptedWorker(ticket: string, attemptId: string, exitCode: number, evidence: string): void {
    this.locked(() => {
      const { attempt, item } = this.attempt(ticket, attemptId);
      if (attempt.status !== "dispatching" && attempt.status !== "worker-interrupted") {
        throw new InvalidTransition("Only an interrupted or unknown worker attempt can be reconciled");
      }
      if (!statSync(attempt.dispatch_log, { throwIfNoEntry: false })?.isFile() || !evidence.trim()) {
        throw new Error("Reconciliation requires the preserved worker log and evidence");
      }
      Object.assign(attempt, { status: exitCode === 0 ? "worker-returned" : "worker-error",
        worker_exit_code: exitCode, reconciliation_evidence: evidence, reconciled_at: now() });
      item.worker_result = { exit_code: exitCode, log: attempt.dispatch_log, reconciled: true };
      if (exitCode) item.status = "worker-error";
      this.setStatus(exitCode === 0 ? "resumed" : "worker-error");
    });
  }

  retryFailedWorker(ticket: string, attemptId: string): void {
    this.locked(() => {
      this.requireApprovedScope();
      const { attempt, item } = this.attempt(ticket, attemptId);
      if (item.status !== "worker-error" || !["worker-error", "dispatch-error"].includes(attempt.status)) {
        throw new InvalidTransition("Retry requires a failed worker attempt");
      }
      item.status = "pending";
      delete item.worker_result;
      this.setStatus("ready");
    });
  }

  runVerification(ticket: string, attemptId: string): Evidence {
    return this.locked(() => this.verificationLocked(ticket, attemptId));
  }

  private verificationLocked(ticket: string, attemptId: string): Evidence {
    this.requireApprovedScope();
    const { attempt, item } = this.attempt(ticket, attemptId);
    const command = [...gateCommand];
    if (!["review-passed", "verification-failed", "verification-error", "verification-interrupted"].includes(attempt.status) ||
      attempt.review?.passed !== true || item.review?.passed !== true) {
      throw new InvalidTransition("Verification requires a passing independent review");
    }
    const worktree = this.ensureWorktree();
    if (!sameDirectory(attempt.worktree, worktree)) {
      throw new InvalidTransition("Verification attempt does not belong to the approved worktree");
    }
    const changes = this.worktree.snapshot(worktree);
    if (changes.fingerprint !== attempt.review_change_fingerprint) {
      delete attempt.review;
      delete item.review;
      attempt.status = "review-required";
      this.setStatus("review-required");
      return { passed: false, error: "Ticket changes changed after review", command };
    }
    const log = join(dirname(this.statePath), "attempts", `${ticket}-${attemptId}.verification.log`);
    let result;
    try {
      result = runGate(worktree, command, { commandRunner: this.commandRunner, outputPath: log });
    } catch (error) {
      const io = isIoError(error);
      attempt.verification = { passed: false, command, error: textOf(error), log, at: now() };
      attempt.status = io ? "verification-error" : "verification-interrupted";
      item.status = "verification-failed";
      this.setStatus(attempt.status);
      if (!io) throw error;
      return attempt.verification;
    }
    if (this.worktree.snapshot(worktree).fingerprint !== changes.fingerprint) {
      delete attempt.review;
      delete item.review;
      delete attempt.verification;
      delete item.verification;
      attempt.status = "review-required";
      item.status = "running";
      this.setStatus("review-required");
      return { passed: false, error: "Ticket changes changed during verification", command, log };
    }
    item.verification = attempt.verification = { passed: result.passed, command, output: result.output, log, at: now() };
    attempt.status = item.status = result.passed ? "complete" : "verification-failed";
    if (result.passed) {
      this.state.status = Object.values(this.state.tickets).every((candidate) => candidate.status === "complete") ? "complete" : "ready";
    }
    this.save();
    return result;
  }

  executeNext(brief: string): (Claim & { status: string }) | undefined {
    const claim = this.dispatchNext(brief);
    if (!claim) return undefined;
    const attempt = this.state.attempts[claim.attempt_id];
    if (!attempt) throw new InvalidTransition("Unknown ticket attempt");
    if (attempt.worker_exit_code !== 0) return { status: attempt.status, ...claim };
    const review = this.runReview(claim.ticket, claim.attempt_id);
    if (!review.passed) return { status: review.passed === undefined ? "reviewer-error" : "review-failed", ...claim };
    const verification = this.runVerification(claim.ticket, claim.attempt_id);
    return { status: verification.passed ? "complete" : "verification-failed", ...claim };
  }
}

function main(args: string[]): number {
  if (!args.length) return 0;
  if (args[0] !== "preflight" || (args.length !== 2 && args.length !== 3) ||
      (args.length === 3 && args[2] !== "--snapshot")) {
    console.error("usage: ticket-execution.mjs preflight <feature-folder> [--snapshot]");
    return 2;
  }
  try {
    const snapshot = args[2] === "--snapshot";
    const result = checkFeaturePreflight(args[1]!, snapshot);
    if (snapshot) console.log(`Feature preflight snapshot ${result.created ? "captured" : "matches"}: ${result.feature}`);
    else console.log(`Feature preflight passed: ${result.feature}`);
    return 0;
  } catch (error) {
    console.error(`Feature preflight blocked: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { CommandRunner, TicketRunner as Runner } from "../../src/engineering/ticket-execution.mjs";
const { sameDirectory } = await import(new URL("../../.typescript-build/src/engineering/ticket-execution-worktree.mjs", import.meta.url).href);

const { dispatchEvidence, InvalidTransition, loadProfile, ProfileUnavailable, runCommand, TicketRunner } =
  await import(new URL("../../hooks/runtime/ticket-execution.mjs", import.meta.url).href) as
    typeof import("../../src/engineering/ticket-execution.mjs");

test("directory identity compares filesystem objects rather than path spellings", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit directories "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = join(root, "first");
  const second = join(root, "second");
  mkdirSync(first);
  mkdirSync(second);
  assert.equal(sameDirectory(first, first), true);
  assert.equal(sameDirectory(first, second), false);
});

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit tickets "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const tickets = join(root, "tickets");
  const stateFile = join(root, "feature", "execution.json");
  mkdirSync(repo);
  mkdirSync(tickets);
  const git = (...args: string[]) => {
    const result = runCommand(["git", ...args], { cwd: repo });
    assert.equal(result.exitCode, 0, result.stderr);
  };
  git("init", "-q");
  writeFileSync(join(repo, "app.py"), "value = 1\n");
  git("add", "app.py");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  const writeTicket = (number: string, blockers = "None (can start immediately)", body = "Behavior works.") =>
    writeFileSync(join(tickets, `${number}-ticket.md`), `# ${number}: Implement behavior\n\n**Blocked by:** ${blockers}\n\n**Status:** Draft\n\n- [ ] ${body}\n`);
  writeTicket("01");
  writeTicket("02", "01");
  writeTicket("03");
  const commands: string[][] = [];
  const options = { worker: 0, review: true, gate: 0, mutateReview: false, mutateGate: false, noChange: false, interruptWorker: false, badReview: false };
  const runner: CommandRunner = (args, input) => {
    if (args[0] === "git") return runCommand(args, input);
    commands.push([...args]);
    if (input.stdout !== undefined) writeSync(input.stdout, '{"type":"turn.completed"}\n');
    if (args.includes("--sandbox")) {
      const verdict = args[args.indexOf("--output-last-message") + 1];
      assert.ok(verdict);
      writeFileSync(verdict, JSON.stringify(options.badReview ? { approved: true, findings: "" }
        : { approved: options.review, findings: options.review ? [] : ["finding"] }));
      if (options.mutateReview) writeFileSync(join(input.cwd, "app.py"), "value = 99\n");
      return { exitCode: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "make") {
      if (options.mutateGate) writeFileSync(join(input.cwd, "app.py"), "value = 99\n");
      return { exitCode: options.gate, stdout: "", stderr: "" };
    }
    if (options.interruptWorker) throw new Error("simulated interruption");
    if (!options.noChange) {
      const number = Number(/Implement approved ticket (\d+)/.exec(input.input ?? "")?.[1]);
      writeFileSync(join(input.cwd, "app.py"), `value = ${number + 1}\n`);
    }
    return { exitCode: options.worker, stdout: "", stderr: "" };
  };
  const newRunner = () => new TicketRunner(repo, tickets, stateFile, { commandRunner: runner, codexBinary: "codex-fixture" });
  const run = newRunner();
  const approve = () => run.start({ scopeApproved: true, ticketsApproved: true, approvedScope: "approved design" });
  const brief = "Ticket 01\nOwned files: app.py";
  return { root, repo, tickets, stateFile, run, newRunner, commands, options, approve, brief, writeTicket };
}

test("dispatch requires an approved unchanged scope and ticket snapshot", (t) => {
  const { run, approve, commands, writeTicket, brief } = fixture(t);
  assert.equal(run.start({ scopeApproved: true, planOnly: true }), "plan-only");
  assert.equal(run.start({ scopeApproved: true }), "ticket-approval-required");
  assert.equal(run.start({ scopeApproved: false, ticketsApproved: true }), "authorization-required");
  assert.throws(() => run.dispatchNext(brief), InvalidTransition);
  assert.equal(approve(), "ready");
  assert.equal(run.readyTicket(), "01");
  writeTicket("01", undefined, "Changed criteria.");
  assert.equal(run.start(), "ticket-fingerprint-changed");
  assert.throws(() => run.dispatchNext(brief), /Approved ticket contents changed/);
  assert.deepEqual(commands, []);
});

test("completion requires separate review and a passing gate", (t) => {
  const { run, approve, brief, commands, stateFile } = fixture(t);
  assert.equal(approve(), "ready");
  const first = run.executeNext(brief);
  assert.equal(first?.status, "complete");
  assert.equal(commands.length, 3);
  assert.ok(commands[0]?.includes('model_reasoning_effort="high"'));
  assert.ok(commands[1]?.includes("read-only"));
  assert.deepEqual(commands[2], ["make", "test"]);
  assert.equal(run.readyTicket(), "02");
  const state = JSON.parse(readFileSync(stateFile, "utf8"));
  assert.equal(state.tickets["01"].status, "complete");
  assert.equal(state.tickets["01"].review.passed, true);
  assert.equal(state.tickets["01"].verification.passed, true);
  assert.equal(run.executeNext("Ticket 02\nOwned files: app.py")?.status, "complete");
  assert.equal(run.executeNext("Ticket 03\nOwned files: app.py")?.status, "complete");
  assert.equal(run.state.status, "complete");
  assert.equal(run.readyTicket(), undefined);
});

test("the installable profile requires explicit fallback and leaves unobserved settings unknown", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit profiles "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => loadProfile(directory, { name: "missing" }), ProfileUnavailable);
  writeFileSync(join(directory, "fallback.config.toml"), 'model = "gpt-6-luna"\nmodel_reasoning_effort = "high"\n');
  const shipped = loadProfile();
  assert.equal(shipped.name, "agentkit-implementer");
  assert.equal(shipped.role, "implementer");
  assert.equal(shipped.model, "gpt-6-luna");
  assert.equal(shipped.reasoningEffort, "high");

  const profile = loadProfile(directory, { name: "missing", fallback: "fallback" });
  assert.equal(profile.requestedName, "missing");
  assert.equal(profile.name, "fallback");
  assert.equal(dispatchEvidence(profile).effort_observed, "unknown");
  assert.equal(dispatchEvidence(profile, { observedEffort: "high" }).effort_observed, "high");
  writeFileSync(join(directory, "bad.config.toml"), 'model = "gpt-6-luna"\nmodel_reasoning_effort = "extreme"\n');
  assert.throws(() => loadProfile(directory, { name: "bad" }), /model_reasoning_effort/);
});

test("loading the ticket runner as a main module does not invoke the ticket validator CLI", (t) => {
  const { repo } = fixture(t);
  const entry = new URL("../../hooks/runtime/ticket-execution.mjs", import.meta.url);
  const result = runCommand([process.execPath, fileURLToPath(entry)], { cwd: repo });
  assert.deepEqual(result, { exitCode: 0, stdout: "", stderr: "" });
});

function preflightFixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit preflight "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const folder = join(repo, ".scratch", "feature");
  const issues = join(folder, "issues");
  mkdirSync(issues, { recursive: true });
  const result = runCommand(["git", "init", "-q", repo], { cwd: root });
  assert.equal(result.exitCode, 0, result.stderr);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** pending\n\n[Design](design.md) [Plan](plan.md) [Tickets](issues/)\n");
  writeFileSync(join(folder, "design.md"), "# Approved design\n\nThe approved behavior.\n");
  writeFileSync(join(folder, "plan.md"), "# Plan\n\nRun mode: tickets.\n");
  const ticket = join(issues, "01-first.md");
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  const added = runCommand(["git", "add", ".scratch/feature"], { cwd: repo });
  assert.equal(added.exitCode, 0, added.stderr);
  const committed = runCommand(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "approved feature fixture"], { cwd: repo });
  assert.equal(committed.exitCode, 0, committed.stderr);
  const entry = new URL("../../hooks/runtime/ticket-execution.mjs", import.meta.url);
  const preflight = (cwd = repo, feature = ".scratch/feature", snapshot = false) => runCommand(
    [process.execPath, fileURLToPath(entry), "preflight", feature, ...(snapshot ? ["--snapshot"] : [])], { cwd },
  );
  return { root, repo, folder, issues, ticket, preflight };
}

test("preflight requires a captured proposal and explicit ticket approval", (t) => {
  const { folder, preflight } = preflightFixture(t);
  const missing = preflight();
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /snapshot.*missing/i);

  const captured = preflight(undefined, undefined, true);
  assert.equal(captured.exitCode, 0, captured.stderr);
  assert.match(captured.stdout, /^Feature preflight snapshot captured:/);
  const pending = preflight();
  assert.equal(pending.exitCode, 1);
  assert.match(pending.stderr, /ticket approval/i);

  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const repeatedSnapshot = preflight(undefined, undefined, true);
  assert.equal(repeatedSnapshot.exitCode, 0, repeatedSnapshot.stderr);
  assert.match(repeatedSnapshot.stdout, /snapshot matches/i);
  const result = preflight();
  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stdout, /^Feature preflight passed:/);
  assert.equal(result.stderr, "");
});

test("preflight blocks missing approvals and changed approved acceptance criteria", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  const missing = preflight();
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /ticket approval/i);

  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  assert.equal(preflight().exitCode, 0);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] A different accepted behavior works.\n");
  const changed = preflight();
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved ticket scope changed/i);
  const attemptedRefresh = preflight(undefined, undefined, true);
  assert.equal(attemptedRefresh.exitCode, 1);
  assert.match(attemptedRefresh.stderr, /existing.*snapshot|archive/i);
});

test("preflight rejects a scope change before first check and never silently recreates a removed receipt", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n\n**Constraints:**\nThe complete response stays under the saved budget.\n");
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const changed = preflight();
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved ticket scope changed/i);

  unlinkSync(join(folder, ".preflight.json"));
  const missing = preflight();
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /snapshot.*missing/i);
  const unsafeRefresh = preflight(undefined, undefined, true);
  assert.equal(unsafeRefresh.exitCode, 1);
  assert.match(unsafeRefresh.stderr, /requires.*Ticket approval.*pending/i);
});

test("preflight rejects missing artifacts, invalid dependencies, and ticket heading or summary edits", (t) => {
  const { folder, ticket, issues, preflight } = preflightFixture(t);
  const design = join(folder, "design.md");
  const plan = join(folder, "plan.md");
  const originalDesign = readFileSync(design, "utf8");
  const originalPlan = readFileSync(plan, "utf8");
  unlinkSync(design);
  assert.equal(preflight().exitCode, 1);
  writeFileSync(design, originalDesign);
  writeFileSync(plan, "# Plan\n\nRun mode: inline.\n");
  assert.equal(preflight(undefined, undefined, true).exitCode, 1);
  writeFileSync(plan, originalPlan);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");

  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** 99\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  const invalid = preflight();
  assert.equal(invalid.exitCode, 1);
  assert.match(invalid.stderr, /ticket graph is invalid/i);
  writeFileSync(ticket, "# 01: Renamed change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  assert.equal(preflight().exitCode, 1);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver a revised behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  assert.equal(preflight().exitCode, 1);
  assert.equal(existsSync(issues), true);
});

test("preflight receipt ignores checkbox progress and appended Done completion block", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Complete\n\n- [x] The accepted behavior works.\n\n**Done:** implementation returned.\n");
  const result = preflight();
  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stdout, /^Feature preflight passed:/);
});

test("preflight fingerprints literal checkbox text inside the ticket body", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n\nThe literal token [x] is part of this requirement.\n");
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n\nThe literal token [ ] is part of this requirement.\n");
  const changed = preflight();
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved ticket scope changed/i);
});

test("preflight checks the original receipt before accepting the feature in a sibling worktree", (t) => {
  const { root, repo, folder, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  const sibling = join(root, "sibling");
  const result = runCommand(["git", "worktree", "add", "-q", "-b", "preflight-sibling", sibling, "HEAD"], { cwd: repo });
  assert.equal(result.exitCode, 0, result.stderr);
  const moved = join(sibling, ".scratch", "feature");
  cpSync(join(folder, ".preflight.json"), join(moved, ".preflight.json"));
  writeFileSync(join(moved, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const checked = preflight(sibling);
  assert.equal(checked.exitCode, 0, checked.stderr);
  writeFileSync(join(moved, "design.md"), "# Changed design\n");
  const changed = preflight(sibling);
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved design changed/i);
});

test("preflight only accepts canonical scratch folders and rejects a symlinked receipt", (t) => {
  const { root, repo, folder, preflight } = preflightFixture(t);
  const outside = join(repo, "other-feature");
  cpSync(folder, outside, { recursive: true });
  const wrongLocation = preflight(repo, "other-feature");
  assert.equal(wrongLocation.exitCode, 1);
  assert.match(wrongLocation.stderr, /canonical \.scratch/);

  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const receipt = join(folder, ".preflight.json");
  const target = join(root, "receipt-target");
  writeFileSync(target, "preserve this file\n");
  unlinkSync(receipt);
  symlinkSync(target, receipt);
  const blocked = preflight();
  assert.equal(blocked.exitCode, 1);
  assert.match(blocked.stderr, /regular file owned by the current user/);
  assert.equal(readFileSync(target, "utf8"), "preserve this file\n");
});

test("concurrent preflight commands serialize creation of the approved receipt", async (t) => {
  const { repo } = preflightFixture(t);
  const entry = fileURLToPath(new URL("../../hooks/runtime/ticket-execution.mjs", import.meta.url));
  const run = () => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [entry, "preflight", ".scratch/feature", "--snapshot"], { cwd: repo });
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (data: string) => { errors += data; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`Preflight exited ${code}: ${errors}`)));
  });
  await Promise.all([run(), run()]);
  const receipt = JSON.parse(readFileSync(join(repo, ".scratch", "feature", ".preflight.json"), "utf8"));
  assert.equal(receipt.version, 1);
});

test("preflight rejects symlinked status, design and plan artifacts", (t) => {
  if (process.platform === "win32") t.skip("Windows symlink creation requires elevated privileges");
  const { root, folder, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  for (const name of ["status.md", "design.md", "plan.md"]) {
    const path = join(folder, name);
    const original = readFileSync(path, "utf8");
    const target = join(root, `${name}.target`);
    writeFileSync(target, original);
    unlinkSync(path);
    symlinkSync(target, path);
    const blocked = preflight();
    assert.equal(blocked.exitCode, 1, name);
    assert.match(blocked.stderr, /must be a regular file/i, name);
    unlinkSync(path);
    writeFileSync(path, original);
  }
});

test("preflight requires exactly one design and ticket approval marker", (t) => {
  const { folder, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const duplicateDesign = preflight();
  assert.equal(duplicateDesign.exitCode, 1);
  assert.match(duplicateDesign.stderr, /exactly one.*Design approval/i);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n\n**Ticket approval:** pending\n");
  const conflictingTickets = preflight();
  assert.equal(conflictingTickets.exitCode, 1);
  assert.match(conflictingTickets.stderr, /exactly one.*Ticket approval/i);
});

function dispatch(run: Runner, approve: () => string, brief: string) {
  assert.equal(approve(), "ready");
  const first = run.dispatchNext(brief);
  assert.ok(first);
  return first.attempt_id;
}

test("invalid or unreadable tickets block dispatch and non-ticket notes do not alter approval", (t) => {
  const { run, approve, tickets, writeTicket, brief, commands } = fixture(t);
  assert.equal(approve(), "ready");
  const digest = run.state.ticket_fingerprint;
  writeFileSync(join(tickets, "README.md"), Buffer.from([0xff]));
  assert.equal(run.start(), "ready");
  assert.equal(run.state.ticket_fingerprint, digest);
  assert.equal(run.readyTicket(), "01");

  writeTicket("01", "None (can start immediately)\u202899");
  assert.equal(run.start(), "tickets-invalid");
  assert.match(run.state.validation_errors?.[0] ?? "", /two-digit ticket number/);
  writeFileSync(join(tickets, "01-ticket.md"), Buffer.from([0xff]));
  assert.equal(run.start(), "tickets-invalid");
  assert.match(run.state.validation_errors?.[0] ?? "", /UTF-8/);
  writeTicket("01", undefined, "Cannot change a fingerprint\0");
  assert.equal(run.start(), "tickets-invalid");
  assert.match(run.state.validation_errors?.[0] ?? "", /NUL/);
  assert.throws(() => run.dispatchNext(brief), /no longer pass validation/);
  assert.deepEqual(commands, []);
});

test("the validator and runner reject a directory named like a ticket", (t) => {
  const { repo, tickets, run, approve, commands } = fixture(t);
  const path = join(tickets, "03-ticket.md");
  unlinkSync(path);
  mkdirSync(path);
  const validator = new URL("../../skills/design/scripts/to-tickets/validate-tickets.mjs", import.meta.url);
  const result = runCommand([process.execPath, fileURLToPath(validator), tickets], { cwd: repo });
  const problem = "03-ticket.md: could not read as UTF-8";
  assert.equal(result.exitCode, 1);
  assert.equal(result.stdout.trim(), problem);
  assert.equal(approve(), "tickets-invalid");
  assert.deepEqual(run.state.validation_errors, [problem]);
  assert.deepEqual(commands, []);
});

test("approved scope fingerprints are locked to the original checkout", (t) => {
  const { run, approve, tickets, stateFile, root, brief } = fixture(t);
  assert.equal(approve(), "ready");
  assert.equal(run.start({ approvedScope: "another scope" }), "scope-fingerprint-changed");
  const other = new TicketRunner(join(root, "another checkout"), tickets, stateFile);
  assert.equal(other.start(), "checkout-mismatch");
  assert.throws(() => other.dispatchNext(brief), /different checkout/);
});

test("an active ticket survives a restart and stale attempts cannot advance", (t) => {
  const { run, approve, newRunner, brief, commands } = fixture(t);
  const restarted = newRunner();
  assert.equal(approve(), "ready");
  assert.throws(() => run.dispatchNext("Ticket 02\nOwned files: app.py"), /Bounded brief/);
  const first = run.dispatchNext(brief);
  assert.ok(first);
  assert.ok(!commands[0]?.includes("--approve-for-me"));
  assert.ok(!commands[0]?.includes("--dangerously-bypass-approvals-and-sandbox"));

  assert.equal(restarted.start(), "resumed");
  assert.equal(restarted.dispatchNext(brief), undefined);
  assert.equal(restarted.activeAttempt("01"), first.attempt_id);
  assert.throws(() => restarted.runReview("01", "unknown-attempt"), InvalidTransition);
  assert.equal(commands.length, 1);
});

test("a failed or malformed review cannot complete the ticket", (t) => {
  const { run, approve, brief, options } = fixture(t);
  options.review = false;
  const attempt = dispatch(run, approve, brief);
  assert.equal(run.runReview("01", attempt).passed, false);
  assert.throws(() => run.runVerification("01", attempt), /passing independent review/);
  options.badReview = true;
  assert.match(run.runReview("01", attempt).error ?? "", /required verdict/);
  assert.notEqual(run.state.tickets["01"]?.status, "complete");
});

test("gate failures never advance the dependency frontier", (t) => {
  const { run, approve, brief, options } = fixture(t);
  const attempt = dispatch(run, approve, brief);
  assert.equal(run.runReview("01", attempt).passed, true);
  options.gate = 1;
  assert.equal(run.runVerification("01", attempt).passed, false);
  assert.equal(run.state.tickets["01"]?.status, "verification-failed");
  assert.equal(run.readyTicket(), undefined);
  options.gate = 0;
  assert.equal(run.runVerification("01", attempt).passed, true);
});

test("worker interruption preserves the log and waits for explicit reconciliation", (t) => {
  const { run, approve, brief, options, newRunner } = fixture(t);
  assert.equal(approve(), "ready");
  options.interruptWorker = true;
  assert.throws(() => run.dispatchNext(brief), /simulated interruption/);
  const restarted = newRunner();
  assert.equal(restarted.start(), "attempt-unknown");
  assert.equal(restarted.dispatchNext(brief), undefined);
  const attempt = restarted.state.tickets["01"]?.attempt_id;
  const log = restarted.state.tickets["01"]?.dispatch_log;
  assert.ok(attempt);
  assert.ok(log);
  assert.match(readFileSync(log, "utf8"), /turn.completed/);
  restarted.reconcileInterruptedWorker("01", attempt, 0, "host confirmed exit");
  assert.equal(restarted.state.attempts[attempt]?.worker_exit_code, 0);
  assert.equal(restarted.state.status, "resumed");
});

test("a failed worker must be explicitly requeued", (t) => {
  const { run, approve, brief, options } = fixture(t);
  options.worker = 1;
  const attempt = dispatch(run, approve, brief);
  assert.equal(run.start(), "worker-error");
  assert.equal(run.dispatchNext(brief), undefined);
  options.worker = 0;
  run.retryFailedWorker("01", attempt);
  const result = run.executeNext(brief);
  assert.equal(result?.status, "complete");
  assert.notEqual(result?.attempt_id, attempt);
  assert.equal(run.state.attempts[attempt]?.status, "worker-error");
});

test("changes from a previous ticket are excluded from the next baseline", (t) => {
  const { run, approve, brief, options } = fixture(t);
  assert.equal(approve(), "ready");
  assert.equal(run.executeNext(brief)?.status, "complete");
  options.noChange = true;
  assert.equal(run.executeNext("Ticket 02\nOwned files: app.py")?.status, "reviewer-error");
});

test("a fresh review is required when files change during review or after it", (t) => {
  const { run, approve, brief, options } = fixture(t);
  const attempt = dispatch(run, approve, brief);
  options.mutateReview = true;
  assert.match(run.runReview("01", attempt).error ?? "", /during review/);
  options.mutateReview = false;
  assert.equal(run.runReview("01", attempt).passed, true);
  const worktree = run.state.worktree_path;
  assert.ok(worktree);
  writeFileSync(join(worktree, "app.py"), "value = 13\n");
  assert.match(run.runVerification("01", attempt).error ?? "", /after review/);
  assert.equal(run.runReview("01", attempt).passed, true);
  assert.equal(run.runVerification("01", attempt).passed, true);
});

test("a changed or uninspectable worktree cannot persist gate completion", (t) => {
  const { run, approve, brief, options, tickets } = fixture(t);
  const attempt = dispatch(run, approve, brief);
  assert.equal(run.runReview("01", attempt).passed, true);
  options.mutateGate = true;
  assert.match(run.runVerification("01", attempt).error ?? "", /during verification/);
  assert.equal(run.state.tickets["01"]?.status, "running");
  assert.equal(run.state.tickets["01"]?.review, undefined);
  options.mutateGate = false;
  assert.equal(run.runReview("01", attempt).passed, true);
  const invoke = run.commandRunner;
  run.commandRunner = (command, config) => {
    const result = invoke(command, config);
    if (command[0] === "make") symlinkSync(tickets, join(config.cwd, "outside"), "junction");
    return result;
  };
  assert.throws(() => run.runVerification("01", attempt), /Untracked path escapes/);
  assert.notEqual(run.state.tickets["01"]?.status, "complete");
});

test("review detects a symlink retargeted to identical bytes", { skip: process.platform === "win32" }, (t) => {
  const { run, approve, brief } = fixture(t);
  const attempt = dispatch(run, approve, brief);
  const worktree = run.state.worktree_path;
  assert.ok(worktree);
  for (const name of ["first", "second"]) writeFileSync(join(worktree, name), "same contents");
  const link = join(worktree, "link");
  symlinkSync("first", link);
  const invoke = run.commandRunner;
  run.commandRunner = (command, config) => {
    const result = invoke(command, config);
    if (command.includes("--sandbox")) {
      unlinkSync(link);
      symlinkSync("second", link);
    }
    return result;
  };
  assert.match(run.runReview("01", attempt).error ?? "", /during review/);
});

test("two processes cannot claim one ticket from stale runner state", async (t) => {
  const { repo, tickets, stateFile, approve, brief } = fixture(t);
  assert.equal(approve(), "ready");
  const entry = new URL("../../hooks/runtime/ticket-execution.mjs", import.meta.url).href;
  const program = `
    import { TicketRunner, runCommand } from ${JSON.stringify(entry)};
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    const fixture = ${JSON.stringify({ repo, tickets, stateFile, brief })};
    const runner = new TicketRunner(fixture.repo, fixture.tickets, fixture.stateFile, {
      commandRunner(command, options) {
        if (command[0] === 'git') return runCommand(command, options);
        writeFileSync(join(options.cwd, 'app.py'), 'value = 2\\n');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
        return { exitCode: 0, stdout: '', stderr: '' };
      }
    });
    console.log(JSON.stringify(runner.dispatchNext(fixture.brief) ?? null));
  `;
  const claim = () => new Promise<unknown>((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", program]);
    let output = "", errors = "";
    child.stdout.setEncoding("utf8").on("data", (data: string) => { output += data; });
    child.stderr.setEncoding("utf8").on("data", (data: string) => { errors += data; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        try { resolve(JSON.parse(output)); } catch (error) { reject(error); }
      } else {
        reject(new Error(`Child exited with status ${code}: ${errors}`));
      }
    });
  });
  const results = await Promise.all([claim(), claim()]);
  assert.equal(results.filter(Boolean).length, 1);
});

test("an exited process releases a recoverable ticket lock and leaves legacy state intact", (t) => {
  const { repo, stateFile, approve, run } = fixture(t);
  assert.equal(approve(), "ready");
  const dead = runCommand([process.execPath, "-p", "process.pid"], { cwd: repo });
  assert.equal(dead.exitCode, 0, dead.stderr);
  const lock = `${stateFile}.node-lock`;
  writeFileSync(lock, `${dead.stdout.trim()} 00000000-0000-0000-0000-000000000001`);
  const legacy = `${stateFile}.lock`;
  writeFileSync(legacy, Buffer.from([0]));
  assert.equal(run.start(), "ready");
  assert.equal(existsSync(lock), false);
  assert.deepEqual(readFileSync(legacy), Buffer.from([0]));
});

test("malformed persisted approval and dependency fields cannot authorize execution", (t) => {
  const { run, approve, brief, stateFile, commands } = fixture(t);
  assert.equal(approve(), "ready");
  const pristine = readFileSync(stateFile, "utf8");
  const state = JSON.parse(pristine);
  state.scope_approved = "false";
  writeFileSync(stateFile, JSON.stringify(state));
  assert.throws(() => run.dispatchNext(brief), /require the approved scope/);
  const altered = JSON.parse(pristine);
  altered.tickets["02"].blockers = [];
  writeFileSync(stateFile, JSON.stringify(altered));
  assert.throws(() => run.dispatchNext(brief), /Persisted ticket dependencies/);
  assert.deepEqual(commands, []);
});

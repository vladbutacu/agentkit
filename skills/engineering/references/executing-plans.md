# Executing plans

Run an approved plan from its runnable frontier. Use fresh subagents for ready tickets when available. Run an inline plan yourself.

## Setup

1. Set up the branch using [branch hygiene](branch-hygiene.md). Apply [verification](verification.md) to baseline failures and record which tasks they block.
2. Keep the plan ledger, briefs and reports outside the tracked tree, in the feature scratch directory when available. [Reconcile evidence](#resume-and-evidence) before scheduling, including after a restart or compaction.
3. Scan the plan once. For any two tasks that share a file or an interface, and any task that contradicts itself, record a ruling before starting.
4. Use the [ticket contract](../../design/references/to-tickets.md#ticket-contract) to compute the implementation and integration queues from verified evidence. A ticket's acceptance criteria are its steps.

## Ticket handoff

For features in ticket mode, the lead owns the approved record in `.scratch/<feature>/`. Use the Agentkit package that supplied this skill for the runtime path. Run both commands from the project checkout that holds the record.

1. Before presenting the ticket breakdown, save the approved design, ticket-mode plan, and draft Markdown tickets. Keep one local ticket directory even if the team also tracks issues externally. In `status.md`, record these two lines.

   ```markdown
   **Design approval:** approved
   **Ticket approval:** pending
   ```

   Run `node "<Agentkit package>/hooks/runtime/ticket-execution.mjs" preflight ".scratch/<feature>" --snapshot`. Present the breakdown after the command confirms the snapshot.
2. Once the user has explicitly approved this exact snapshot, reuse that decision and change the ticket marker to `**Ticket approval:** approved`. Run the same command without `--snapshot`. Start editing or dispatching only after exit zero and the `Feature preflight passed` output. Link the checked record in the handoff.
3. If the implementation moves to another worktree, carry the whole feature directory, including `.preflight.json`. Run preflight again from that checkout and report the updated record path. When the scope changes intentionally or an old receipt cannot establish the complete scope, archive the old receipt in the feature folder, capture a new pending proposal, and obtain approval for the revised scope before checking it.

A blocked preflight identifies which artifact, approval, or snapshot needs attention. Resolve that condition before editing or dispatching. Ticket descriptions use prose only and do not contain code fences. Inline plans use the setup and task steps without a ticket preflight.

## Resume and evidence

Keep one ledger entry per accepted task linking its criteria, checkout, base, relevant diff including untracked work, review and [verification inputs and result](verification.md#gate). Distinguish acceptance from verified integration. After interruption, confirm who still owns unfinished changes. Preserve unknown edits and hold affected work until ownership is clear.

For tickets, rerun preflight. Compare the ledger and reports with the current files, index and history. For a repeatable comparison, run `node "<Agentkit package>/hooks/runtime/ticket-execution.mjs" evidence ".scratch/<feature>" <ID> record "<verification inputs>" <files...>` on the verified state. Save the digest with the report. List all relevant checkout-relative files including deleted paths. Supply nonsecret toolchain, environment, dependency and command details. On resume replace `record` with the saved digest and supply current inputs.

A match covers the approved scope, checkout, listed file contents, staged entries and supplied inputs. It cannot prove the check ran or the list is complete. Reuse a result across a rebase if those inputs still match and the accepted change remains present. For missing, failed, interrupted or stale evidence, inspect the diff and rerun affected checks before counting completion or reassigning work. Pass only reconciled states to the ready queues.

## Coordinate writers

Before dispatch, record each writer, checkout, owned paths, interfaces, generated outputs and handoff order. Give shared contracts and generated files one integration owner. For example, two producers can deliver inputs separately while only the integrator regenerates their shared manifest.

- Run independent reads against fixed inputs in parallel. Authorized writers can work concurrently in the same checkout when their files, tool side effects and mutable state are disjoint.
- Serialize overlaps. Use isolated branches or worktrees only within explicit authorization. Isolation still requires an integration order. Keep shared index operations and final assembly with the lead.
- If a specialist is unavailable, perform the task inline within the same boundaries or hold it if required expertise or review is unavailable. On cancellation, confirm the writer stopped, inventory partial edits and [reconcile](#resume-and-evidence) before transferring ownership. Continue disjoint work.
- Recalculate both queues after each completion or blocker. Integrate in the agreed order, verify each handoff and review the combined result against all acceptance criteria, including generated artifacts.

## Per task

1. Record `BASE` as the commit sha before the task. Never use `HEAD~1`.
2. Write the task's text and the paths it needs to a brief file. Pass the path. A subagent given pasted history gets a bloated prompt and less attention on the task.
3. The implementer follows [TDD](tdd.md) for behavior changes, runs the applicable [checks](verification.md), and writes its full report to a file. It returns a short status: done, done with concerns, blocked, or needs context. It does not dispatch subagents.
4. Handle the status. Concerns about correctness or scope are fixed before review. Needs context: supply it and rerun. Blocked: continue independent work. When nothing can proceed, take the blocker to the user in the stuck format of `instructions/global.md` in the agentkit repository. Do not repeat the same attempt.
5. Review the task changes since `BASE` with a fresh `blind-reviewer`. Include uncommitted changes and new files when the task is left uncommitted. Give it the task text, the diff and the plan's review focus. Its rubric: spec compliance, then quality. It does not trust the report, never lowers a finding because the implementer explained it, and does not rerun the suite. A defect the plan mandated is still reported, labelled as plan-mandated. For Codex's enforced read-only invocation, follow [Independent review](verification.md#independent-review).
6. Check each finding against the code before fixing (`receiving-review.md`). Record a rejected finding with its evidence in the Ruling format. Fix the rest in rounds. Each round is one fix and one review of the fix diff only. After five rounds, rule on what remains, record it, and move on. Minor findings are logged and do not enter the loop.
7. Record [evidence](#resume-and-evidence) as each criterion passes. Mark the task complete only after all criteria pass and review findings are resolved. Append the ticket’s Done entry unless the approved record is immutable.

## Without subagents

Do the same loop inline. Before each review, reread the diff cold against the task text.

## Stopping

Do not check in between tasks. Stop only for an irreversible or destructive step, a security-sensitive step, a side effect outside the worktree such as a merge, push or publish, a blocker that leaves no independent work (Per task, step 4), or a plan so broken that every path forward is a guess. Otherwise, for a choice the global rules do not gate, record `Ruling: <what> | <why> | <cost if wrong>` and continue.

## End

Apply [verification](verification.md) to the integrated changes and approved requirements. Record what the review declined to judge, and rule on each line. Treat the design as a vision: silence in it is not permission. Fix Critical and Important findings with a test that goes red then green. Apply verification again after fixes so the gate and review cover the final diff. Report the rulings, deferred minors, and verification evidence. Then use `branch-hygiene.md`. Close out any feature record before removing its worktree.

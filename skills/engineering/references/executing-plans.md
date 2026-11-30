# Executing plans

Run an approved plan from its runnable frontier. Use fresh subagents for ready tickets when available. Run an inline plan yourself.

## Setup

1. Set up the branch using [branch hygiene](branch-hygiene.md) and establish a green baseline. If the baseline is red, stop and report it per `branch-hygiene.md`.
2. Create a ledger file outside the tracked tree, named for the plan. When the feature has a scratch directory, keep the ledger, task briefs and implementer reports there. One line per finished task, naming its ticket when the plan is published as tickets. It outranks memory: after a compaction or a restart, read the ledger and `git log`, and the tickets too, and resume from them. Never redo a task the ledger lists.
3. Scan the plan once. For any two tasks that share a file or an interface, and any task that contradicts itself, record a ruling before starting.
4. The frontier is all tasks whose blockers are done. Use ticket numbers to break ties when capacity is limited. A ticket's acceptance criteria are its steps.

## Ticket handoff

For features in ticket mode, the lead owns the approved record in `.scratch/<feature>/`. Use the Agentkit package that supplied this skill for the runtime path. Run both commands from the project checkout that holds the record.

1. Before presenting the ticket breakdown, save the approved design, ticket-mode plan, and draft Markdown tickets. Keep one local ticket directory even if the team also tracks issues externally. In `status.md`, record these two lines.

   ```markdown
   **Design approval:** approved
   **Ticket approval:** pending
   ```

   Run `node "<Agentkit package>/hooks/runtime/ticket-execution.mjs" preflight ".scratch/<feature>" --snapshot`. Present the breakdown after the command confirms the snapshot.
2. After the user approves the captured breakdown, change the ticket marker to `**Ticket approval:** approved`. Run the same command without `--snapshot`. Start editing or dispatching only after exit zero and the `Feature preflight passed` output. Link the checked record in the handoff.
3. If the implementation moves to another worktree, carry the whole feature directory, including `.preflight.json`. Run preflight again from that checkout and report the updated record path. When the scope changes intentionally, archive the old receipt in the feature folder, capture a new pending proposal, and obtain approval for the revised scope before checking it.

A blocked preflight identifies which artifact, approval, or snapshot needs attention. Resolve that condition before editing or dispatching. Ticket descriptions use prose only and do not contain code fences. Inline plans use the setup and task steps without a ticket preflight.

## Per task

1. Record `BASE` as the commit sha before the task. Never use `HEAD~1`.
2. Write the task's text and the paths it needs to a brief file. Pass the path. A subagent given pasted history gets a bloated prompt and less attention on the task.
3. The implementer follows `tdd.md`, runs the suite, and writes its full report to a file. It returns a short status: done, done with concerns, blocked, or needs context. It does not dispatch subagents.
4. Handle the status. Concerns about correctness or scope are fixed before review. Needs context: supply it and rerun. Blocked: take it to the user in the stuck format of `instructions/global.md` in the agentkit repository. Do not repeat the same attempt.
5. Review the task changes since `BASE` with a fresh `blind-reviewer`. Include uncommitted changes and new files when the task is left uncommitted. Give it the task text, the diff and the plan's review focus. Its rubric: spec compliance, then quality. It does not trust the report, never lowers a finding because the implementer explained it, and does not rerun the suite. A defect the plan mandated is still reported, labelled as plan-mandated. For Codex's enforced read-only invocation, follow [Independent review](verification.md#independent-review).
6. Check each finding against the code before fixing (`receiving-review.md`). Record a rejected finding with its evidence in the Ruling format. Fix the rest in rounds. Each round is one fix and one review of the fix diff only. After five rounds, rule on what remains, record it, and move on. Minor findings are logged and do not enter the loop.
7. Record the task in the ledger only when its tests pass. For a ticket, each criterion ticks as the tests covering it pass, and the last tick appends the ticket's Done line; an unticked criterion means the work is not finished.

Assign file and interface ownership before dispatch. Run concurrent implementers in separate checkouts when those checkouts are already available or the user approves creating them. Otherwise, run implementers in sequence. While they run, advance independent read-only work against fixed inputs, such as reviewing evidence or running evals on a stable revision. Record a concrete blocker when no independent task can proceed.

Run tasks with overlapping ownership or shared mutable state in sequence. Integrate and verify one change at a time. After each completion or blocker, recalculate the frontier and dispatch newly runnable work.

## Without subagents

Do the same loop inline. Before each review, reread the diff cold against the task text.

## Stopping

Do not check in between tasks. Stop only for an irreversible or destructive step, a security-sensitive step, a side effect outside the worktree such as a merge, push or publish, a red baseline, a blocked task (Per task, step 4), or a plan so broken that every path forward is a guess. Otherwise, for a choice the global rules do not gate, record `Ruling: <what> | <why> | <cost if wrong>` and continue.

## End

Apply [verification](verification.md) to the integrated changes and approved requirements. Record what the review declined to judge, and rule on each line. Treat the design as a vision: silence in it is not permission. Fix Critical and Important findings with a test that goes red then green. Apply verification again after fixes so the gate and review cover the final diff. Report the rulings, deferred minors, and verification evidence. Then use `branch-hygiene.md`. Close out any feature record before removing its worktree.

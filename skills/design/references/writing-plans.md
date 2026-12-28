# Writing plans

Write a plan from an approved design for an implementer who has the code but not the conversation. The plan carries the decisions that implementer cannot make alone and nothing else. A plan longer than the code it describes has written the code instead.

## Header

- The design it implements, linked.
- Global constraints that hold for every task: compatibility, style, dependencies, performance.
- A review focus: the few failure modes most likely to bite, each with the test that owns it.
- The run mode: inline or tickets, one sentence why.

## Each task

- **Interfaces**: what it consumes and produces, by name and shape. A task reader sees only its own task, so this block is what keeps tasks consistent.
- **Steps**: one checkable action each. Each ends with `Expected:` and the output that proves the step worked.
- Test steps come before the code they cover, and each names the production change that would make the test fail.

For a risky transition, give the owning task one concrete counterexample with the starting state, event order and expected visible and durable outcome. Choose the relevant failure, such as invalid input, reversed completions, cancellation before the first result or restart after a partial commit. Name the recovery check and any upstream contract that must land first. Reuse the same case in a ticket instead of adding a separate checklist.

## Self-review before handing over

1. Every requirement in the design maps to a task.
2. Identify the producer of each required interface. In ticket mode, distinguish implementation blockers from integration order using the [ticket contract](to-tickets.md#ticket-contract).
3. No step says "handle edge cases" or "add tests" without naming them.
4. Any two tasks that touch one file or interface have a ruling on which goes first.
5. Proportion: if the plan is several times longer than the change, cut it to the decisions.
6. The header contains a standalone `Run mode: inline.` or `Run mode: tickets.` line.

Follow the user's choice of run mode. Otherwise, apply the ticket default for feature work in `instructions/global.md` even if the work fits in one session. Use tickets for delegated or multi-session work. Reserve inline plans for small, self-contained changes.

In ticket mode, use [to-tickets](to-tickets.md) before [executing the plan](../../engineering/references/executing-plans.md). If a subagent is unavailable, keep the ticket approval gates and use the execution fallback.

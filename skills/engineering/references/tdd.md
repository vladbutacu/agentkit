# Test-driven development

Before changing behavior, get a failing test. Inspect staged, unstaged and untracked work first. Preserve existing work and staging, including changes of uncertain origin. Edits that leave behavior unchanged need no new test.

## Choose the test

Describe the regression and its observable effect. Which existing test would fail? If one already covers it, run and reuse it. If none would fail, strengthen the closest case when it can expose the defect. Add a case only for a distinct risk. Choose the cheapest reliable check at the lowest layer that observes the failure.

Trace the failing input through the caller, contract or a real fixture. A description like “expired session” is not a literal input. Even if one error uses a string, another might arrive as a rejected promise. If you cannot establish what to pass, return or throw, ask for a concrete example before writing that case.

- Derive expectations from the requirement or an independent calculation. If the result is unspecified, ask instead of inventing it. Comparing a function with itself or checking that a mock returns its configured value proves nothing.
- Exercise the interface. If zero becomes missing, assert that the caller gets zero. Checking the source for a particular operator cannot show what the caller receives.
- Prefer real objects. If a fake ignores region and production takes the same path for every region, skip repeating each case by region. Keep failures that require different recovery. To test routing, observe the destination.

## Cycle

1. **Red.** Run the focused case and confirm the predicted mismatch. If it stays green, check that the input reached the failing branch. A broken fixture or import does not count.
2. **Green.** Make the smallest fix. Rerun the same case and show the result before and after. Follow [verification](verification.md) for broader checks.
3. **Refactor.** Clean up with the checks green. Add no behavior.

If the implementation already works, use a prior failing baseline or temporarily introduce the specific defect in an isolated copy. Confirm the intended failure, then run the same test against the intact implementation. Never reset, check out, clean or delete work to obtain a failure. If a safe comparison is unavailable, report that sensitivity remains unproven.

## Distinct risks

Choose a counterexample that catches a fix that handles only the happy path. For validation, include a rejected value and a legitimate boundary value. For asynchronous work, control completion order with a barrier or deferred result, cancel at the relevant boundary and check final state after retry. Use independent writers when the storage guarantee is at stake.

# Test-driven development

Before changing behavior, get a failing test. Inspect staged, unstaged and untracked work first. Preserve existing work and staging, including changes of uncertain origin. Edits that leave behavior unchanged need no new test.

## Choose the test

Describe the regression and its observable effect. Which existing test would fail? If one already covers it, run and reuse it. If none would fail, strengthen the closest case when it can expose the defect. Add a case only for a distinct risk. Choose the cheapest reliable check at the lowest layer that observes the failure.

- Derive expected values independently from the requirement or a hand calculation. Comparing a function with itself or checking that a mock returns its configured value proves nothing.
- Exercise the interface. If zero becomes missing, assert that the caller gets zero. Checking the source for a particular operator cannot show what the caller receives.
- Prefer real objects. If a fake ignores region and production takes the same path for every region, skip repeating each case by region. Keep separate cases for timeouts and malformed responses when recovery differs. To test routing, observe the destination.

## Cycle

1. **Red.** Run the focused case and confirm the predicted mismatch. A broken fixture or import does not count.
2. **Green.** Make the smallest fix. Rerun the same case and show the result before and after. Follow [verification](verification.md) for broader checks.
3. **Refactor.** Clean up with the checks green. Add no behavior.

If the implementation already works, use a prior failing baseline or temporarily introduce the specific defect in an isolated copy. Confirm the intended failure, then run the same test against the intact implementation. Never reset, check out, clean or delete work to obtain a failure. If a safe comparison is unavailable, report that sensitivity remains unproven.

## Distinct risks

Choose a counterexample that catches a fix that handles only the happy path. For validation, include a rejected value and a legitimate boundary value. For asynchronous work, control completion order with a barrier or deferred result, cancel at the relevant boundary and check final state after retry. Use independent writers when the storage guarantee is at stake.

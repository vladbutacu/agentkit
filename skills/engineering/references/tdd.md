# Test-driven development

Write a failing test before changing behavior. Inspect staged, unstaged and untracked work first. Identify which edits are yours. Preserve existing work and staging, including changes of uncertain origin.

## Existing implementation

If the implementation predates the test, derive the expected result from the requirement. Run the test against a prior failing baseline or introduce the specific defect in an isolated copy. Confirm the expected failure, then run the same test against the intact implementation. Never reset, check out, clean or delete work to obtain a failure. If a safe comparison is unavailable, report the missing evidence and leave sensitivity unproven.

## Cycle

1. **Red.** Write one test for one behavior. Run it and watch it fail for the reason you expect. A test that has never failed has not been shown to test anything.
2. **Green.** Write the least code that passes. Rerun the failing case, then follow [verification](verification.md) for broader checks.
3. **Refactor.** Clean up with the checks green. Add no behavior.

Trivial changes that alter no behavior (a rename, a comment, a config value nothing reads, copy) need no new test.

## A good test

- Names the production change that would make it fail. If you cannot say which change, rewrite it.
- Takes expected values from the specification or from a hand calculation, written as literals. An expectation computed by the code under test cannot disagree with it.
- Tests behavior through the interface. A constant's value is not behavior. Test what depends on it.
- Uses the lowest layer that observes the behavior, and real objects before mocks.

For changing behavior with a failure path, choose a counterexample that distinguishes a real fix from a happy-path patch. For validation, include a rejected value and a legitimate boundary value. For asynchronous work, control completion order with a barrier or deferred result, cancel at the relevant boundary and check final state after retry. Use independent writers when the storage guarantee is at stake. Keep the case at the lowest layer that can observe the failure.

## Excuses that mean stop

- "Too simple to test." Simple code breaks, and the test takes a minute.
- "I'll test after." Tests that pass at once prove nothing.
- "I already tested it by hand." That cannot be rerun.
- "This one is different." It is the case the rule exists for.

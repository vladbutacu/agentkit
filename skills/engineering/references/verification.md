# Verification

Claims that work is done, fixed or passing rest on the evidence `instructions/global.md` in the agentkit repository requires.
Words that signal a skipped check: "should", "probably", "seems to", "looks right". Satisfaction before the run ("Done!") is the same signal.

## Gate

1. Name the repository's gate (its Makefile target or CI job), then the command that proves the claim.
2. Run each in full, now.
3. Read the output and the exit code.
4. State what it shows, including failures.
5. Run the capabilities extraction decision for anything this session wrote or repeated. The `capabilities` skill's `extraction` reference holds the decision.
6. Only then claim the result.

## What proves what

| Claim | Evidence | Not enough |
| --- | --- | --- |
| Tests pass | Test run with zero failures | An earlier run, or "it should pass" |
| Build works | Build command exits 0 | A passing linter |
| Bug is fixed | The original symptom no longer reproduces | The code changed |
| Regression test works | Red then green (below) | Green once |
| Delegated work is done | The diff, read by you | The agent's report |
| Requirements met | Each requirement checked against the result | Tests pass |

## Independent review

Obtain one independent review of the final integrated diff when a change alters behavior, ships a new surface, or completes an executed plan. Use the approved requirements as the rubric and the [code review method](code-review.md) to examine the diff. Reuse an independent review if it covered that same diff and those requirements. Otherwise dispatch a fresh `blind-reviewer`. Read its findings before the done claim. The reviewer sees the work, not the conversation that produced it. When the subagent is not installed, reread the work cold against the requirements and apply the same rubric yourself.

Codex reviewer role instructions do not enforce a read-only filesystem boundary. When review requires enforced read-only access, use a read-only parent sandbox or launch Codex with `codex exec --sandbox read-only`. Use native reviewer dispatch only when the caller's sandbox already supplies the required boundary. If neither option is available, report the review gate as unavailable.

## Regression test cycle

Write the test and see it pass. Revert the fix and see the test fail. Restore the fix and see it pass. A test that stays green with the fix removed does not guard anything.

## Report

Say what you ran and what it showed. Name anything you skipped or could not check.

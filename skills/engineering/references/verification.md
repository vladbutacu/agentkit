# Verification

## Gate

Choose checks by impact. Combine applicable rows and honor explicit repository and user requirements, including wider mandatory local gates. Stay within granted permissions. Report any required check you cannot run as a gap.

| Change | Minimum evidence |
| --- | --- |
| Read-only investigation | Cite what you inspected and its limits. |
| Plan or prose only | Check links, formatting, examples and applicable schemas. |
| Formatting only | Run the formatter check or lint and inspect the diff for behavior changes. |
| Focused bug | Show the regression failing for the expected reason, passing after the fix and adjacent cases passing. |
| Domain contract | Run the relevant suite and exercise affected callers and failure paths. |
| Multiple packages or release | Run the repository gate and smoke-test the integrated package and its consumers. |

Establish a baseline where needed to distinguish regressions. Install dependencies only when required checks need missing or stale dependencies. Start with the narrowest informative check. Reject checks that cannot detect the claimed failure. Run any required local gate on the integrated result before claiming completion.

Before claiming a speedup, time the same workload before and after under comparable conditions. Break out time spent on expensive setup and repeated checks. Distinguish time to focused feedback from time to complete the full gate.

Record the command, inputs, output and exit status. Count a check once, including when a gate already ran it. Reuse evidence only after confirming the same relevant files (including staged, unstaged and untracked content), dependencies, toolchain, environment, arguments and gate scope. Rerun affected checks when any input changes or cannot be verified.

For a repeatable comparison across handoffs, run `node "<Agentkit package>/hooks/runtime/workspace.mjs" evidence record "<nonsecret command, exit, toolchain and environment>" <files...>` from the checkout root. Save the digest with the result. Repeat with the digest in place of `record`. It checks only the supplied inputs, files and index entries. It cannot prove a command ran.

On failure, save the output and rerun the failing case alone once before editing, if safe. Compare with the baseline under matching conditions. Report pre-existing failures separately from regressions and mark uncertain causes. Block dependent work and claims until resolved. Continue independent work.

Apply the capabilities skill's `extraction` decision once after a meaningful workflow.

## What proves what

| Claim | Evidence | Not enough |
| --- | --- | --- |
| Tests pass | Test run with zero failures | Stale results or skipped checks |
| Build works | Build command exits 0 | A passing linter |
| Bug is fixed | The original symptom no longer reproduces | The code changed |
| Regression test works | [Red then green](tdd.md) | Green once |
| Delegated work is done | The diff, read by you | The agent's report |
| Requirements met | Each requirement checked against the result | Tests pass |

For changed wiring, trace the production entry point to the changed behavior. Exercise it through the mounted UI, registered handler, public client or packaged artifact as applicable. A green test of an unused helper cannot establish reachability. If replacing a path, show the live test detects a broken connection before removing obsolete tests or exemptions. State which layer remains unverified if the target is unavailable.

## Independent review

Obtain one independent review of the final integrated diff when a change alters behavior, ships a new surface, or completes an executed plan. Use the approved requirements as the rubric and the [code review method](code-review.md) to examine the diff. Reuse an independent review if it covered that same diff and those requirements. Otherwise dispatch a fresh `blind-reviewer`. Read its findings before the done claim. The reviewer sees the work, not the conversation that produced it. When the subagent is not installed, reread the work cold against the requirements and apply the same rubric yourself.

Codex reviewer role instructions do not enforce a read-only filesystem boundary. When review requires enforced read-only access, use a read-only parent sandbox or launch Codex with `codex exec --sandbox read-only`. Use native reviewer dispatch only when the caller's sandbox already supplies the required boundary. If neither option is available, report the review gate as unavailable.

## Report

Say what you ran, what passed or failed and whether the result covers a focused check or the full gate. Name anything you skipped or could not check.

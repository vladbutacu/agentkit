# Code review

Identify the proposed revision and its base. Use the same review for a pull request, merge request or local diff. For uncommitted work, include staged, unstaged and relevant new files. Read the intended behavior and use the repository's review profile when one is supplied.

For a count of staged, unstaged, untracked and likely test files, run `node "<Agentkit package>/hooks/runtime/workspace.mjs" review` in the checkout.

Trace a changed path far enough to identify an input that triggers a regression and its observable effect. Give the changed location and supporting evidence for each finding. Distinguish files inventoried from paths actually reviewed. For a sample, say how you chose it and what remains unchecked. Report verification gaps. Use the caller's verdict format.

For a changed contract, inspect at least one real producer and consumer, including error handling and adjacent callers relying on the previous behavior. Check for competing owners, a second copy of a rule, an obsolete path or tests that still exercise only the old path. Use the relevant [engineering disciplines](../SKILL.md#routing-table) when the diff exposes a material risk. Name the regression check that would catch a repeat. Keep unrelated cleanup out of the review.

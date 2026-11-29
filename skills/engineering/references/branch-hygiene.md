# Branches and worktrees

## Start

1. Inspect the current branch, working tree and linked checkouts. Preserve unrelated changes. Resume work in the checkout and branch already holding it.
2. For new work, create a feature branch from the repository's default branch, usually `main`, in the current checkout. If existing changes make that switch unsafe, explain the conflict before switching. When a separate checkout would help, offer it as an option and create one only if the user requests or approves it.
3. For an approved new worktree, prefer the host's worktree command so it can track the checkout. If the host has no worktree command, use `git worktree add` with a destination outside the checkout or one that `git check-ignore` confirms is ignored.
4. Install dependencies and run the repository's gate (its Makefile target or CI job) and the suite. If the baseline fails, report it and let the user decide.

## Finish

1. Use the final project gate evidence from [verification](verification.md). Re-run the gate if the checked tree changed or evidence is missing. Fix failures before continuing.
2. If the user has given a finishing instruction, follow it. Otherwise, offer three outcomes: merge locally, open a pull request (`ship` in the `repo-ops` skill does this), or keep the branch as it is.
3. Delete a branch or a worktree only when the user types the word `discard`. Force operations (`--force`, force-push, force-remove) are destructive and need approval (`instructions/global.md` in the agentkit repository).
4. After a merge or a discard, remove only worktrees you created.

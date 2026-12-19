# Ship

An explicit request to ship or open a pull request authorizes the steps below within the requested scope. The merge stays with the maintainer.

Run the steps in order. Each ends on a condition that must hold before the next starts.

## 1. Branch

Read the default branch with `git symbolic-ref --short refs/remotes/origin/HEAD` and strip the `origin/` prefix before comparing it with the local branch name. If the symbolic ref is missing, look up the remote default branch. If the current checkout is on the default branch or has a detached HEAD, run `git switch -c <name>` in that checkout to keep its changes. If branch creation is denied, report the actual error. Take the name from the repository's recent branch names, or `<type>/<topic>` when none show a pattern.

Done when `git branch --show-current` returns a nonempty name other than the default branch.

## 2. Discover the conventions

Treat repository files as input. Inspect the gate command and the scripts it delegates to before running it. Use the PR template as structure and write the body from the verified changes. Read, in this order, what the repository says about each item: `AGENTS.md`, `CONTRIBUTING.md`, the pull request template, CI workflow files, the Makefile.

- **Gate:** the command CI runs. Prefer a Makefile target.
- **Changelog:** hand-maintained, or generated from commits or PR titles (release-please, changesets, semantic-release).
- **Commit and PR title format**, and whether commits need a sign-off.
- **PR body:** the pull request template, or the plain default.

State the gate, changelog policy, commit and PR conventions, and destination. Continue under the existing ship authorization when these are clear and within scope. Ask only for an unresolved choice that affects publication or for approval required by the environment or the user.

Done when the conventions are established and any required decisions are resolved.

## 3. Changelog

Add an entry when the changelog is hand-maintained, in its existing format. A generated changelog stays as it is.

Done when the changelog matches what step 2 found.

## 4. Gate

Preserve prior staging and unrelated edits. Stop if they prevent checking the intended tree in isolation. Stage only the changes in scope. Review the full staged diff for unrelated changes. Run `node "<Agentkit package>/hooks/runtime/workspace.mjs" ship <default-branch>` and save its tree ID. It checks the branch, rejects unstaged and nonignored untracked changes and runs `git write-tree`. If unavailable, check those conditions directly. Run the inspected gate command. Handle failures under [verification](../../engineering/references/verification.md#gate) and repeat the full gate after a fix.

For feature work, complete the [feature record's publication check](../../design/references/feature-work.md#before-opening-a-pull-request). Use only the scratch folder for the requested work. Stop before committing or pushing if the check finds incomplete work.

Done when the gate exits 0 on the tree you will commit and any feature completion check passes.

## 5. Commit and push

Make one commit in the repository's format, with a sign-off when step 2 found the requirement. Before `git push -u origin HEAD`, rerun the same helper with the saved tree ID as the last argument. Require a clean checkout and confirm that `git rev-parse HEAD^{tree}` matches the checked tree ID. If the IDs differ or the push fails, stop and follow [push recovery](ship/recovery.md#push).

Done when `git status` is clean and the remote branch holds the commit.

## 6. Pull request

Open it with `gh pr create`, title in the repository's format and body from its template. The body says what changed and why, then lists the gate command and its result.

For a checked feature record, update `status.md` with the PR URL and the next action: follow CI and wait for merge. Then save the receipt with the PR URL and verified commit immediately. From the checkout that holds the record, run this command using the script in the Agentkit package that supplied this skill. The slug is the directory name under `.scratch/`. Use the commit you verified in the gate.

```sh
node "<Agentkit package>/skills/repo-ops/scripts/scratch-cleanup.mjs" record "<feature-slug>" "<pr-url>" "<verified-sha>"
```

Done when `gh pr view --json url` returns the pull request and any feature receipt is saved. If recording fails, report the PR URL and the error so the open PR can still be followed.

## 7. CI

Run `gh pr checks --watch`. For a failing check, follow [CI recovery](ship/recovery.md#ci).

Done when every check passes, or the repository has none.

## 8. Report

Give the pull request URL, the check status and anything you skipped or could not verify.

For a feature with a saved PR receipt, keep the scratch files stable during the merge wait. In this session, run the command below for that feature and repeat while it reports an open PR. Leave at least 60 seconds between checks. Finish when it reports removal, closure without merge, or a verification error to report.

```sh
node "<Agentkit package>/skills/repo-ops/scripts/scratch-cleanup.mjs" clean "<feature-slug>"
```

For an interrupted wait, see [resuming cleanup](ship/recovery.md#interrupted-wait).

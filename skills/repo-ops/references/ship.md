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

Stage only the files this work changed. Review the full staged diff for unrelated changes. Check that the checkout has no unstaged or nonignored untracked changes, and record the staged tree ID with `git write-tree`. Run the inspected gate command. Save its output once. When it fails, rerun only the failing case before changing anything, fix the cause, and run the whole gate again.

For feature work, complete the [feature record's publication check](../../design/references/feature-work.md#before-opening-a-pull-request). Use only the scratch folder for the requested work. Stop before committing or pushing if the check finds incomplete work.

Done when the gate exits 0 on the tree you will commit and any feature completion check passes.

## 5. Commit and push

Make one commit in the repository's format, with a sign-off when step 2 found the requirement. Before `git push -u origin HEAD`, require a clean checkout and confirm that `git rev-parse HEAD^{tree}` matches the checked tree ID. Repeat the gate and any feature completion check on the committed tree if the IDs differ. If a push fails because the remote branch advanced, fetch and inspect it before rebasing. Repeat the gate and any feature completion check on the rebased tree before retrying without force. Report permission or policy denials as returned by the host.

Done when `git status` is clean and the remote branch holds the commit.

## 6. Pull request

Open it with `gh pr create`, title in the repository's format and body from its template. The body says what changed and why, then lists the gate command and its result.

For a checked feature record, update `status.md` with the PR URL and the next action: follow CI and wait for merge. Then save the receipt with the PR URL and verified commit immediately. From the checkout that holds the record, run this command using the script in the Agentkit package that supplied this skill. The slug is the directory name under `.scratch/`. Use the commit you verified in the gate.

```sh
node "<Agentkit package>/skills/repo-ops/scripts/scratch-cleanup.mjs" record "<feature-slug>" "<pr-url>" "<verified-sha>"
```

Done when `gh pr view --json url` returns the pull request and any feature receipt is saved. If recording fails, report the PR URL and the error so the open PR can still be followed.

## 7. CI

Run `gh pr checks --watch`. For each failing check, save `gh run view --log-failed` once, reproduce the failure locally on that case alone, fix it, commit, push, and watch again. Report and stop after three fix rounds.

If a CI fix changes the feature's PR head, repeat the inspected gate and the feature completion check before pushing the fix. Keep the feature record stable and save CI logs outside it. Record the new verified SHA after the push. If the feature record changed since the previous receipt, report the error and keep the record.

Done when every check passes, or the repository has none.

## 8. Report

Give the pull request URL, the check status and anything you skipped or could not verify.

For a feature with a saved PR receipt, keep the scratch files stable during the merge wait. In this session, run the command below for that feature and repeat while it reports an open PR. Leave at least 60 seconds between checks. Finish when it reports removal, closure without merge, or a verification error to report.

```sh
node "<Agentkit package>/skills/repo-ops/scripts/scratch-cleanup.mjs" clean "<feature-slug>"
```

If the shipping session ends early, run the same command from the checkout holding the scratch records with no slug to check all recorded features. It uses the authenticated GitHub CLI and needs no agent. Each receipt is checked independently, and folders with an unverified merge or changed contents stay in place. Report the cleanup result when the session observes it.

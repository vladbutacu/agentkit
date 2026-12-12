# Contributing to agentkit

Thanks for helping. Open an issue first for anything larger than a small fix, so the approach is agreed before you build it. Report security problems privately, as `SECURITY.md` describes, never in a public issue.

## Making a change

1. Fork the repository and create a branch from `main`.
2. Make the change, with a test for any behaviour change or bug fix.
3. Run `npm ci --ignore-scripts`, then `make test`. The gate checks TypeScript, verifies the generated runtime and runs the core tests with coverage. It fails when line, branch or function coverage drops below `coverage-thresholds.json`. Raise those figures when you add tests; CI fails a pull request that lowers them. Run `make test-evals` for changes to the eval suite or dashboard. Run `npx playwright install chromium` once, then `make test-e2e` for changes to Agentkit Control: it opens each page in a real browser on a seeded fake home. `tests/e2e/inventory.json` lists every interactive element in Control, and `make test` fails when an element has no entry or an entry has no browser test.
4. Sign off every commit with `git commit -s` (see below).
5. Open a pull request using the template.

CI runs `make test` on Ubuntu, macOS and Windows and `make test-evals` on Ubuntu. For test files a pull request adds or changes, CI also runs `make test-repeat` on all three systems: each file must pass twenty runs in a row. Run it yourself with `make test-repeat FILES="tests/installer/update.test.mts"` (`RUNS=5` for fewer). Tests do not sleep for a fixed time to order events; they poll for the state with a deadline, and `tests/distribution/no-fixed-sleeps.test.mts` fails otherwise. Changed browser tests also run twenty times. A final `coverage` job merges the coverage saved by the Ubuntu, macOS and Windows runs and the browser tests, and fails below the `merged` figures in `coverage-thresholds.json`. Code that runs on one system only, or only in the page, counts there. To see the merged table locally, run `AGENTKIT_COVERAGE_OUT=.coverage/node make test` and `AGENTKIT_BROWSER_COVERAGE=.coverage/browser make test-e2e`, then `node src/distribution/test-coverage.mts --merge --measure .coverage`. A `/* node:coverage ignore next */` comment needs a reason beside or above it, and `tests/distribution/coverage-ignores.test.mts` caps their number; prefer a test, or deleting the code. A maintainer approves the workflow run for outside contributors before it starts.

[`AGENTS.md`](AGENTS.md) says which paths ship to users and which exist only to develop agentkit.

## Paths the tools depend on

The operational package preserves the repository's plugin discovery paths. Check the host's documentation before changing them.

| Path | Consumed by |
| --- | --- |
| `.claude-plugin/marketplace.json`, `.claude-plugin/plugin.json` | Claude Code (`claude plugin marketplace add <package-dir>`). `plugin.json` carries the version that pins updates |
| `.agents/plugins/marketplace.json` | Codex (`codex plugin marketplace add`) |
| `.codex-plugin/plugin.json`, `.cursor-plugin/plugin.json` | Codex and Cursor plugin metadata. The local telemetry recorder reads the version, and release-please updates it with each release. |

## Pull request titles

The title becomes the commit message on `main`, and release-please builds the changelog from it, so it follows [Conventional Commits](https://www.conventionalcommits.org/):

| Title | Effect |
| --- | --- |
| `fix: ...` | patch release |
| `feat: ...` | minor release |
| `feat!: ...` | major release |
| `docs:`, `test:`, `ci:`, `chore:` and other types | no release |

A check fails the pull request when the title does not match.

## Sign-off

Every commit needs a `Signed-off-by` line, which certifies the [Developer Certificate of Origin](https://developercertificate.org): you wrote the change or have the right to submit it under the MIT License. `git commit -s` adds the line. To add it to commits you already made:

```sh
git rebase --signoff main
git push --force-with-lease
```

The DCO check fails a pull request that has an unsigned commit.

## Merging

Only the maintainer merges, always as a squash merge. release-please keeps a release PR open on `main`, and merging it tags the version and publishes the GitHub Release.

After the release archive is public, GitHub Actions starts **Publish Agentkit Control to npm**. To retry a failed npm publication, run `publish-npm.yml` on `main` with the published release tag.

## Code of conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

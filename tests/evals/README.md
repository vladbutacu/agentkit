# Skill behavior evals

Run from the AgentKit checkout with Git, the Node.js 26 LTS version in `.node-version`, and a file-backed Codex login. Run `codex login` to sign in. Handoff cases use the Codex app-server protocol to record native subagent activity. A `CODEX_API_KEY` or `OPENAI_API_KEY` can supply API authentication instead.

```sh
make eval-skills
AGENTKIT_EVAL_EFFORT=medium AGENTKIT_EVAL_REPEAT=5 make eval-skills
AGENTKIT_EVAL_CASE=approved make eval-skills
```

GPT-6.2 Sol defaults to low reasoning effort. Choose `low` or `medium` with `AGENTKIT_EVAL_EFFORT`. The versioned case catalog covers Design, Engineering, and manual Repo Ops references, plus adjacent routing controls. Select one or more case IDs from the per-router case manifests with `AGENTKIT_EVAL_CASE=id1,id2`.

Each case gets a disposable Git fixture with repo-scoped copies of the built plugin’s instructions and skills, a workspace-write sandbox, and a fresh Codex session. The runner uses a temporary Codex home without personal plugins or config. For ChatGPT authentication it copies the file-backed login to that home for the run and removes the temporary home on exit.

The checked-in `catalog.json` registers every shipped router, directly routed reference, and nested Markdown resource. Each row has named checks mapped to offline cases. The catalog's `status` describes case-oracle coverage, not a live model run. `hostSupport` is separate: `supported` means the runner can exercise that host, `unknown` means support was not established, and `unsupported` is explicit. Missing trace evidence is an unknown check result. A host with no saved trial is unmeasured. Run `make test-evals` for offline checks. It builds `dist/`, installs the eval dependencies and exercises discovery against both source and staged files. Run `npm --prefix tests/evals run typecheck` with the root development dependencies installed.

The extended synthetic cases cover Writing, Inquiry, Capabilities, Frontend, and the optional Vault skill. Vault cases stage its complete bundle and use a disposable local vault. Select one case with `AGENTKIT_EVAL_CASE=<case-id> make eval-skills`; repeat the selected cases with `AGENTKIT_EVAL_REPEAT=5`. Reports retain the suite fingerprint, per-check numerator and denominator, and quota interruptions separately from behavior failures.

The runner records a versioned trial for each case. Required checks become failures on a mismatch and stay in review when evidence is missing. Provider and quota interruptions remain run errors. Case checks keep expected and observed values plus safe pointers to retained evidence under the result folder. Selection evidence comes from native Codex skill injections and successful file reads. A negative routing check can pass when the trial has a matched, completed Codex trace without an observed injection or read of the forbidden item. An incomplete trace leaves the check unknown.

Local reports in `tests/evals/results/` include `results.json` in the normalized format, `promptfoo-results.json` for the underlying Promptfoo summary, `run.json` metadata, the catalog, the case manifest, and per-trial evidence artifacts. The dashboard shows coverage and opens check evidence after the disposable workspace has been removed. Historical Promptfoo reports load as legacy smoke runs without skill attribution or per-check evidence.

Build each source checkout with `npm run build` before invoking the runners directly. Set `AGENTKIT_EVAL_SOURCE` to another AgentKit checkout to compare the same cases across revisions. Match the suite fingerprint and keep the model and repetition settings fixed and run against clean source checkouts when sharing comparisons. This suite measures repo-scoped skill behavior in Codex. Installer delivery and other hosts have separate test surfaces.

Run `node tests/evals/compare-run.mts new` to compare the installed and absent Design skill variants on Codex. The comparator accepts single-turn Design feature-work cases and the quick-edit control. Add `--repeat n` to add paired repeats. Compare two checked-out source trees with `--baseline <path> --candidate <path>`. Each trial gets a separate temporary root, and absent-skill fixtures omit the target from their initial commit. The comparator uses behavioral checks for deltas and reports routing evidence separately. Unknown routing remains unknown. Compare saved reports with `node tests/evals/compare.mts <results.json> [more-results.json ...]`.

Run `make eval-dashboard` and open `tests/evals/results/dashboard.html`. The generated page contains local reports and saved evidence. Select a chart row or coverage item to inspect its trials. `make eval-skills` refreshes the dashboard after each run. Use `make eval-dashboard` to refresh it on demand.

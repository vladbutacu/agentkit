---
description: Open the dashboard for saved Agentkit evals
---

Find the Git root of the current workspace. Check that `.claude-plugin/plugin.json` names the plugin `agentkit` and that `tests/evals/dashboard-export.mts` exists. If either check fails, tell the user to run `/agentkit:evals` from an Agentkit checkout with the eval suite.

From that root, run `make eval-dashboard` to refresh the dashboard from saved reports. If the export fails, report the error and stop. If it succeeds, open the generated `tests/evals/results/dashboard.html` in the default browser using the platform's file opener, then report the absolute path.

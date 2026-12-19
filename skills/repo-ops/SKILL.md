---
name: repo-ops
description: >-
  Manual setup for Agentkit, shipping changes as a pull request, scanning code health with Desloppify, bootstrapping agentic repo config, and generating Makefile or pyproject.toml templates.
license: See references/desloppify/LICENSE (OSNL 0.2) for the Desloppify reference
disable-model-invocation: true
---

# Repo Ops Workflow Router

Only start on explicit request.

## Routing Table

| User Intent / Trigger | Reference File to Read |
| :--- | :--- |
| Finish installing Agentkit from Codex's Setup action or explicitly set up Agentkit on this machine | `references/install-agentkit.md` |
| Current changes are ready to go out as a pull request, from branch to green CI | `references/ship.md` |
| Codebase health scan, technical-debt assessment or systematic cleanup with Desloppify. For a scan or review, also consult the [command guide](references/desloppify/workflow.md) | `references/desloppify.md` |
| Set up or standardize agentic configuration in a project repository: instruction file, skills layout, local overrides | `references/repo-bootstrap.md` |
| Create or standardize a Makefile for a Python, MCP, Node.js/Electron or Java/Gradle project | `references/makefile-generator.md` |
| Create or standardize pyproject.toml for a Python library, service, MCP server or Electron backend | `references/pyproject-generator.md` |

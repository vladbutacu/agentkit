---
name: engineering
description: >-
  Use for implementation, debugging, code review, feedback, verification, releases, infrastructure, incidents, plans and branch work. Also use when designing or changing AI behavior, secure design, data integrity, concurrency, module boundaries or code hygiene.
metadata:
  opencode/autoinvoke: "true"
---

# Engineering Workflow Router

The first four rows are specialist disciplines. Apply matching rows during design, implementation, debugging or review, including when a risk emerges mid-task. Match the behavior at stake, even for a one-line fix. Skip them for incidental mentions, copy, formatting and local edits that leave those contracts intact. Read each once and keep the current workflow.

## Routing Table

| User Intent / Trigger | Reference File to Read |
| :--- | :--- |
| AI model, prompt, retrieval, agent tool or evaluator behavior | `references/ai-engineering.md` |
| Competing writes, partial updates, replayed side effects, data migrations, multi-store consistency or concurrent work with shared state | `references/data-integrity.md` |
| Changing module ownership or dependencies, consolidating rules, reviewing type boundaries or removing suspected dead code | `references/architecture-hygiene.md` |
| Changing access controls, trust boundaries, exposed services or how untrusted input reaches a protected operation | `references/secure-design.md` |
| Assessing release blockers, rollout and rollback | `references/release-readiness.md` |
| Planning and verifying an infrastructure or deployment change | `references/infrastructure-change.md` |
| Triaging an ongoing incident and verifying recovery | `references/incident-response.md` |
| Implementing or changing behavior, fixing a bug with a test, or any code change that alters behavior | `references/tdd.md` |
| Reviewing code in a pull request, merge request, commit or local diff | `references/code-review.md` |
| Engineering work when the host has supplied no Agentkit mode context | `references/engineering-mode.md` |
| Asking for Agentkit session stats | `references/session-stats.md` |
| A bug, test failure or unexpected behavior, before proposing a fix | `references/debugging.md` |
| About to say work is done, fixed or passing, before committing or opening a pull request | `references/verification.md` |
| Review comments or feedback on your work arrived | `references/receiving-review.md` |
| Running an approved plan or its published tickets, task by task, inline or with subagents | `references/executing-plans.md` |
| Starting work on a branch or worktree, or finishing, merging or discarding one | `references/branch-hygiene.md` |

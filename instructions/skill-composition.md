# Skill composition

Several skills can apply to one task. Their kind decides how many run at once.

Agentkit's own skills are domain routers: `design`, `engineering`, `writing`, `inquiry`, `capabilities`, `repo-ops`, `frontend` and `vault`. Each router's `references/` holds the leaves, and the kinds below name leaves, not routers. A router never counts as a workflow. The leaf it routes to does.

| Kind | Active at once | Governs | References |
| --- | --- | --- | --- |
| Coordinator | One | Owns the feature record and selects the workflow for the current stage | `feature-work` |
| Workflow | One | Which steps run, and in what order | `brainstorming`, `writing-plans`, `executing-plans`, `frontend/workflow`, `desloppify`, `research`, `retro`, `ship`, `vault-dream` |
| Discipline | Any | A rule a step must satisfy before it ends | `tdd`, `debugging`, `verification`, `receiving-review` |
| Mode | Any | The size and form of each output | [Engineering mode](../skills/engineering/references/engineering-mode.md) for code, `prose` for text a person reads, `writing-for-agents` for text an agent reads |
| Tool | Any | One bounded job inside a step | `codebase-design`, `domain-modeling`, `to-tickets`, `release-notes`, `branch-hygiene`, `repo-bootstrap`, `makefile-generator`, `pyproject-generator`, `reuse`, `extraction`, `registry`, the vault references, including `vault-prune` |

The user's instructions and `AGENTS.md` come first. Below them, a workflow decides which steps run, a discipline decides when a step may end, and a mode decides how large each step's output is. A mode guides judgment and presentation within the requirements of the workflow and disciplines.

## Engineering mode inside the workflow

| Step | Engineering mode |
| --- | --- |
| `brainstorming`, laying out approaches | The first approach is the smallest that fully works, with one line on what it leaves out |
| `writing-plans` | Each task names the helper, library or pattern it reuses before it plans new code |
| `tdd`, green | The engineering mode sizes the change within the tests the discipline requires. |
| Reviews | Engineering review order: correct, safe, holds under load, tested, fast, lean |
| `verification` | Report the evidence, then material verification gaps and risks |

## Collisions

| Situation | Use |
| --- | --- |
| A change alters behavior | `tdd`: the test comes first |
| A change alters no behavior (a rename, a comment, a config value nothing reads, copy) | No new test |
| "Review this" outside a plan | Review the change and its connected code in engineering mode |
| Review inside an executed plan | `executing-plans`, with its fresh `blind-reviewer` per task |
| Work that alters behavior or ships a new surface is about to be reported done | `verification` owns the final gate and independent review |
| A tracked cleanup with a scored queue | `desloppify` |
| Complex feature work that meets the trigger in `instructions/global.md` | `feature-work` owns the scratch record and hands off to one workflow step at a time |
| New or unclear work, or pressure-testing an existing plan | `brainstorming` |
| Domain terms, a glossary or an architecture decision | `domain-modeling` |
| The task asks for an interface or boundary change | `codebase-design` picks the interface and engineering mode sizes the code behind it. Otherwise keep the structure the codebase has |
| UI work that falls below the feature-work trigger, including standalone polish and UI-only review | `frontend/workflow` leads |
| A complex feature includes UI work | `feature-work` selects the stage. Apply the relevant frontend steps within that stage. Engineering owns the project test gate |
| The user explicitly asks to ship or open a pull request | [Ship](../skills/repo-ops/references/ship.md). `branch-hygiene` covers merge, keep or discard when no pull request is wanted |
| A plan too big for one session or one implementer | `to-tickets`, after `writing-plans`; `executing-plans` then works the frontier and ticks each ticket's criteria |
| Creating or changing a skill | `writing-for-agents`, for wording, invocation and testing the skill against a baseline |
| A session that went wrong | `retro`, for evidence with `path:line` and setup changes |
| A research question | `vault-recall`, then `research` |
| Repeated deterministic work, or a finished workflow worth keeping as reusable code | `reuse` before the work, `extraction` after it |

Claude Code's own `/code-review`, `/simplify` and `deep-research` run only when the user names them.

## Subagents

| Subagent | Dispatched by | What the separate context buys |
| --- | --- | --- |
| `blind-reviewer` | `prose` for its final review, `desloppify` for blind scoring, `vault-lint` for its judgement checks, `brainstorming` for a cold read of a design, `executing-plans` for each task, `verification` for the integrated review before a done claim | A judgement of the artifact against a rubric, made without the author's conversation and with read-only tools |
| `scout` | `research` for repository evidence, `retro` for session logs, `to-tickets` for the current state of the code, `vault-recall` for a wide search, `vault-prune` for claim checks across many notes, `vault-dream` for a long digest | Raw reads stay out of the caller's context, and only a cited summary returns |
| `web-researcher` | `research` for public sources | A standalone public question returns findings with source URLs |

`codebase-design` uses the host’s general-purpose agent.

Vibe installs the blind reviewer and implementer. Claude Code, Codex, Cursor, Kiro CLI and IDE, Kilo and OpenCode also receive both research roles. Claude Code’s plugin prefixes each name with `agentkit:`. The research workflow explains [how to scope the handoff and what the host may inherit](../skills/inquiry/references/research.md).

When dispatching an Agentkit role in Codex, set `agent_type` to its role name, such as `blind-reviewer` or `scout`. The installed role file supplies the configured model and reasoning effort. Explicit per-run settings follow Codex's precedence rules.

Where a subagent is missing, each calling skill says how to do the work without it.

On hosts with a context-bearing `SubagentStart` hook, Agentkit passes the active engineering mode to the subagent. Apply the skills that match the assigned task.

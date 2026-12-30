# Skill composition

Several skills can apply to one task. Their kind decides how many run at once.

Each router owns its triggers and exclusions. Select only matching leaves. A coordinator can switch workflows between stages. Compatible disciplines, modes and tools can accompany either. Use repo-ops only on explicit request and vault only when installed. Nested resources inherit the calling leaf's scope.

| Kind | Active at once | Governs | References |
| --- | --- | --- | --- |
| Coordinator | One | Selects the current stage | `design/feature-work` |
| Workflow | One | Orders steps | `audit/audit`, `design/brainstorming`, `design/writing-plans`, `engineering/executing-plans`, `frontend/workflow`, `inquiry/research`, `inquiry/retro`, `game-development/encounter`, `repo-ops/desloppify`, `repo-ops/ship`, `vault/vault-dream` |
| Discipline | Any | Constrains steps | `engineering/ai-engineering`, `engineering/architecture-hygiene`, `engineering/data-integrity`, `engineering/debugging`, `engineering/receiving-review`, `engineering/secure-design`, `engineering/tdd`, `engineering/verification`, `frontend/qa-gates`, `game-development/audio`, `game-development/physics`, `game-development/puzzles`, `game-development/rendering-3d`, `game-development/verification` |
| Mode | Any | Shapes output | `engineering/engineering-mode`, `writing/prose`, `writing/writing-for-agents` |
| Tool | Any | Handles one job | `capabilities/extraction`, `capabilities/registry`, `capabilities/reuse`, `design/codebase-design`, `design/domain-modeling`, `design/product-discovery`, `design/to-tickets`, `engineering/branch-hygiene`, `engineering/code-review`, `engineering/incident-response`, `engineering/infrastructure-change`, `engineering/release-readiness`, `engineering/session-stats`, `frontend/search-discovery`, `frontend/specialist-map`, `inquiry/data-analysis`, `repo-ops/install-agentkit`, `repo-ops/makefile-generator`, `repo-ops/pyproject-generator`, `repo-ops/repo-bootstrap`, `vault/vault-capture`, `vault/vault-lint`, `vault/vault-prune`, `vault/vault-recall`, `vault/vault-setup`, `writing/release-notes`, `writing/support-triage` |

The user's instructions and `AGENTS.md` come first. Below them, a workflow decides which steps run, a discipline decides when a step may end, and a mode decides how large each step's output is. A mode guides judgment and presentation within the requirements of the workflow and disciplines.

## Scope and fallback

Use the leaf's specific fallback where provided. Never describe a self-check as independent.

| Router | Exclude | If a specialist is unavailable |
| --- | --- | --- |
| audit | Unrequested edits and unrelated scopes | Inspect locally and report access gaps |
| capabilities | One-off commands | Check existing scripts directly |
| design | Routine changes with settled constraints | Compare alternatives locally and disclose missing review |
| engineering | Harmless mentions of technical subjects | Work inline and report missing independent checks |
| frontend | Backend work without visible impact | Use local guidance and mark missing visual evidence |
| inquiry | Questions the current code answers directly | Read accessible sources and cite gaps |
| game-development | Standalone music, static art, film-only shots and marketing animations | Replay available interactions and report missing player or device evidence |
| repo-ops | Implicit requests | Keep manual approval and stop before unavailable privileged steps |
| vault | Tasks without the optional vault | Report missing access and use available project evidence |
| writing | Routine acknowledgements and code comments | Review against the brief and disclose missing independence |

A read-only audit can use prevention checks to assess risk. Keep changes and setup in a separately authorized task.

| Route | Incompatible companions |
| --- | --- |
| `audit/audit` | `engineering/tdd`, `engineering/branch-hygiene`, `repo-ops/install-agentkit`, `repo-ops/repo-bootstrap` |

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
| A ticket-mode plan, the default for feature work | `to-tickets`, after `writing-plans`; `executing-plans` then works the frontier and ticks each ticket's criteria |
| Creating or changing a skill | `writing-for-agents`, for wording, invocation and testing the skill against a baseline |
| A session that went wrong | `retro`, for evidence with `path:line` and setup changes |
| A research question | `vault-recall`, then `research` |
| Repeated deterministic work, or a finished workflow worth keeping as reusable code | `reuse` before the work, `extraction` after it |

Claude Code's own `/code-review`, `/simplify` and `deep-research` run only when the user names them.

## Subagents

| Subagent | Dispatched by | What the separate context buys |
| --- | --- | --- |
| `implementer` | `executing-plans` for each ready ticket | A fresh context limited to the approved brief and assigned files |
| `blind-reviewer` | `prose` for its final review, `desloppify` for blind scoring, `vault-lint` for its judgement checks, `brainstorming` for a cold read of a design, `executing-plans` for each task, `verification` for the integrated review before a done claim | A judgement of the artifact against a rubric, made without the author's conversation and with read-only tools |
| `scout` | `research` for repository evidence, `retro` for session logs, `to-tickets` for the current state of the code, `vault-recall` for a wide search, `vault-prune` for claim checks across many notes, `vault-dream` for a long digest | Raw reads stay out of the caller's context, and only a cited summary returns |
| `web-researcher` | `research` for public sources | A standalone public question returns findings with source URLs |

`codebase-design` uses the host’s general-purpose agent.

Vibe installs the blind reviewer and implementer. Claude Code, Codex, Cursor, Kiro CLI and IDE, Kilo and OpenCode also receive both research roles. Claude Code’s plugin prefixes each name with `agentkit:`. The research workflow explains [how to scope the handoff and what the host may inherit](../skills/inquiry/references/research.md).

When dispatching an Agentkit role in Codex, set `agent_type` to its role name, such as `blind-reviewer` or `scout`. The installed role file supplies the configured model and reasoning effort. Explicit per-run settings follow Codex's precedence rules.

Where a subagent is missing, each calling skill says how to do the work without it.

On hosts with a context-bearing `SubagentStart` hook, Agentkit passes the active engineering mode to the subagent. Apply the skills that match the assigned task.

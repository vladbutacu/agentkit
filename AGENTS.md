# Working on agentkit

agentkit ships skills, subagents, global rules and an installer to Claude Code, Codex, Cursor, Kiro, Kilo, OpenCode and Mistral Vibe. This file is the rulebook for changing agentkit itself and is never installed. [`CONTRIBUTING.md`](CONTRIBUTING.md) owns the gate (`make test`), pull request titles, sign-off, releases and the paths the tools depend on.

## Shipped and internal

Everything a user's tools receive lives in the shipped paths. Everything else exists only to develop agentkit.

| Shipped | Internal |
| --- | --- |
| `instructions/` (`global.md` is the rulebook every tool gets, and the other files are guides it points to); selected files in `commands/` | `AGENTS.md` |
| Selected runtime files in `skills/`, `agents/`, `hooks/` and `features/`; `install.sh` and the package Makefile | `CONTRIBUTING.md`, `CHANGELOG.md`, `.github/`, `src/`, `tests/`, `tsconfig.json`, `package.json`, `package-lock.json` |
| `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/`, `.agents/plugins/` | `release-please-config.json`, `.release-please-manifest.json` |

- Directory names do not define the release boundary. Shipped roots can also contain authoring sources and tests. [`src/distribution/plugin-files.mts`](src/distribution/plugin-files.mts) lists copied files; [`src/distribution/stage-plugin.mts`](src/distribution/stage-plugin.mts) adds generated package files and applies package exclusions.
- A rule for agentkit's users goes in `instructions/global.md` or a skill. A rule for changing agentkit goes here.
- The repository root is a plugin root for local development. It has no `CLAUDE.md` because `claude plugin validate` warns about one there and Claude Code reads this file natively.
- Develop in a clone or worktree other than `~/.agentkit`. That clone is the live install, and its tools import `instructions/global.md` from it.

## Skills and subagents

- Skills are domain routers in `skills/<domain>/SKILL.md`, and the vault router is in `features/obsidian/vault/`. Each router routes to plain files in its `references/`, and no `SKILL.md` lives there. A router's description stays under 300 characters and lists the same files as `references/`. Scripts and templates sit under `<router>/scripts/<leaf>/` and `<router>/templates/<leaf>/`. `tests/installer/metadata.test.mts` checks all of it. [`instructions/skill-composition.md`](instructions/skill-composition.md) settles overlaps and lists which skills dispatch which subagent.
- A router whose only trigger is a person typing its name sets `disable-model-invocation: true`, and its `agents/openai.yaml` sets `allow_implicit_invocation: false` for Codex. Model-invoked routers have no `openai.yaml`. A manual-only leaf goes in `repo-ops`, and a model-invoked leaf never does.
- Subagents live in `agents/<name>.md`, in Claude Code's dialect, with `readonly: true` for Cursor and no `model`, so each runs on the dispatching session's model. Claude Code and Cursor load them from the native plugin. `src/installer/subagents.mts` renders copies for the other tools and for Claude Code and Cursor when they get linked skills. The metadata tests check the frontmatter.
- Add a subagent only for independent judgement, verbose output the caller does not need, a hard tool restriction or real parallel work. A skill that dispatches one says what to do when it is not installed.

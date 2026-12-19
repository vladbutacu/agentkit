# Working on agentkit

agentkit ships skills, subagents, global rules and an installer to Claude Code, Codex, Cursor, Freehand, Kilo, Kiro CLI, Kiro Crew, Kiro IDE, Mistral Vibe, OpenCode and Pi. This file is the rulebook for changing agentkit itself and is never installed. [`CONTRIBUTING.md`](CONTRIBUTING.md) owns the gate (`make test`), pull request titles, sign-off, releases and the paths the tools depend on.

## Shipped and internal

The built plugin lives in ignored `dist/`. The table lists its inputs and the files used only for development.

| Shipped | Internal |
| --- | --- |
| `instructions/` (`global.md` is the rulebook every tool gets, and the other files are guides it points to); selected files in `commands/` | `AGENTS.md` |
| Selected runtime files in `skills/`, `agents/`, `hooks/` and `features/` and the package Makefile | `CONTRIBUTING.md`, `CHANGELOG.md`, `.github/`, `src/`, `tests/`, `tsconfig.json`, `package.json`, `package-lock.json` |
| `.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/`, `.agents/plugins/` | `release-please-config.json`, `.release-please-manifest.json` |

- Directory names do not define the release boundary. Shipped roots can also contain authoring sources and tests. [`src/distribution/plugin-files.mts`](src/distribution/plugin-files.mts) lists copied files; [`src/distribution/stage-plugin.mts`](src/distribution/stage-plugin.mts) adds generated package files and applies package exclusions.
- A rule for agentkit's users goes in `instructions/global.md` or a skill. A rule for changing agentkit goes here.
- Install through npm only. Run `npm run build` and use `dist/` as the plugin root for local client tests. Edit authored inputs only. Keep compiled files out of Git. [The runtime inventory](src/distribution/runtime-inventory.mts) maps compiler outputs to package paths.
- Develop in a clone or worktree other than `~/.agentkit`. That directory is the live install, and its tools import `instructions/global.md` from it.

## Skills and subagents

- Skills are domain routers in `skills/<domain>/SKILL.md`, and the vault router is in `features/obsidian/vault/`. Each router routes to plain files in its `references/`, and no `SKILL.md` lives there. A router's description stays under 300 characters and lists the same files as `references/`. Scripts and templates sit under `<router>/scripts/<leaf>/` and `<router>/templates/<leaf>/`. `tests/installer/metadata.test.mts` checks all of it. [`instructions/skill-composition.md`](instructions/skill-composition.md) settles overlaps and lists which skills dispatch which subagent.
- A router whose only trigger is a person typing its name sets `disable-model-invocation: true`, and its `agents/openai.yaml` sets `allow_implicit_invocation: false` for Codex. Automatic routers may include OpenAI presentation metadata. Keep implicit invocation enabled. A manual-only leaf goes in `repo-ops`, and a model-invoked leaf never does.
- Subagents live in `agents/<name>.md`, in Claude Code's dialect, with `readonly: true` for Cursor and no `model`, so each runs on the dispatching session's model. Claude Code and Cursor load them from the native plugin. `src/installer/subagents.mts` renders copies for the other tools and for Claude Code and Cursor when they get linked skills. The metadata tests check the frontmatter.
- Add a subagent only for independent judgement, verbose output the caller does not need, a hard tool restriction or real parallel work. A skill that dispatches one says what to do when it is not installed.

# Agentkit

Shared skills, instructions, and subagents for coding tools. Agentkit Control is a local browser dashboard for setup, per-tool settings, updates, and activity.

[Install](#install) · [Supported tools](#supported-tools) · [Skills](#skills) · [Subagents](#subagents) · [Updates](#update-and-uninstall)

| Integrations | Analytics |
| :---: | :---: |
| [![Integrations listing each tool with its logo and status, with the Codex details panel open showing a hook trust alert, version, installation method, Vault, repair and remove](assets/agentkit-control-thumb.png)](assets/agentkit-control.png) | [![Analytics Overview with sample data: cards for active sessions, skill invocations and routing rate with change badges and sparklines, and a chart of active sessions per day by client](assets/agentkit-analytics-thumb.png)](assets/agentkit-analytics.png) |

## Install

Requires [Node.js 26.13.1 or later in the 26.x series](.node-version).

```sh
npx @vladbutacu/agentkit-control
```

Install through npm only. Setup verifies the official release archive and extracts it to `~/.agentkit`. If that directory contains a Git checkout, setup leaves it untouched. Choose an unused permanent directory with `npx @vladbutacu/agentkit-control --install-dir <directory>`. Remove any old client wiring before setting up the same tools again.

1. Approve startup during setup.
2. Open **Agentkit Control** from your operating system shortcut.
3. In **Integrations**, choose **Set up tools**.

**Analytics** shows activity stored on this computer. To open Control from a bookmark, choose **Remember this browser** in **Settings** first.

## Supported tools

Integrations shows which tools Control detects and which have Agentkit set up.

- Claude Code, Codex, Cursor, Freehand, and Kilo Code
- Kiro CLI, Kiro Crew, Kiro IDE, Mistral Vibe, OpenCode, and Pi

## Skills and subagents

### Skills

| Skill | Use it for |
| --- | --- |
| [Engineering](skills/engineering/SKILL.md) | Implement, debug, review and verify changes, with targeted checks for AI behavior, data integrity and code structure |
| [Design](skills/design/SKILL.md) | Define requirements, architecture, and plans |
| [Frontend](skills/frontend/SKILL.md) | Build and review user interfaces |
| [Game development](skills/game-development/SKILL.md) | Build and playtest 2D and 3D games, tune mechanics and integrate game audio |
| [Audit](skills/audit/SKILL.md) | Review a repository from product behavior and architecture through security, AI, packaging and operations, with evidence and prevention checks |
| [Inquiry](skills/inquiry/SKILL.md) | Investigate questions across sources |
| [Writing](skills/writing/SKILL.md) | Write and edit documentation, copy, and release notes |
| [Capabilities](skills/capabilities/SKILL.md) | Find and reuse tested commands |
| [Repo Ops](skills/repo-ops/SKILL.md) | Ship changes, configure repositories, and generate project files |

### Subagents

- [Blind reviewer](agents/blind-reviewer.md) evaluates an artifact against a rubric.
- [Implementer](agents/implementer.md) completes a bounded implementation task.
- [Scout](agents/scout.md) finds and summarizes evidence in local files.
- [Web researcher](agents/web-researcher.md) researches public sources and cites them.

Pi loads Agentkit as a Pi package when `pi` is on PATH, and gets skill and agent links otherwise. Pi runs the subagents through the [pi-subagents](https://github.com/nicobailon/pi-subagents) package, and the web researcher also needs [pi-web-access](https://github.com/nicobailon/pi-web-access). Set `PI_CODING_AGENT_DIR` to the same profile for installation, updates and removal.

## Runtime and optional features

[Vault](features/obsidian/vault/SKILL.md) gives one tool access to shared Obsidian notes and can run a nightly maintenance job.

<a id="assisted-setup"></a>

For shared Kiro settings or the nightly Vault job, ask your coding agent to run the **Agentkit setup** workflow from your existing installation and review the proposed settings with you.

## Update and uninstall

- **Update** in Control’s **Settings**. Updates use verified release archives. Git checkouts cannot update through Control.
- **Remove Control** with **Remove Control service** in **Settings**. This removes the dashboard service and shortcut.
- **Remove Agentkit from coding tools** by running `node hooks/runtime/install.mjs --uninstall` from the Agentkit installation directory.

## Local configuration and development

Machine settings live in `~/.config/agentkit/AGENTS.local.md`. Contributors can [build and test the plugin](CONTRIBUTING.md#build-the-plugin) in `dist/`. GitHub source archives omit the runnable scripts.

[MIT license](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)

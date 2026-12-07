# agentkit

[![CI](https://github.com/VladButacu/agentkit/actions/workflows/ci.yml/badge.svg)](https://github.com/VladButacu/agentkit/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/VladButacu/agentkit)](https://github.com/VladButacu/agentkit/releases)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/VladButacu/agentkit/badge)](https://scorecard.dev/viewer/?uri=github.com/VladButacu/agentkit)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Install](#install) · [Supported tools](#supported-tools) · [Skills and subagents](#skills-and-subagents) · [Runtime and features](#runtime-and-optional-features) · [Update and uninstall](#update-and-uninstall)

<img src="assets/distribution.svg" alt="One Agentkit setup shares skills, instructions, and subagents across Codex, Claude Code, Cursor, Kiro, Kilo Code, and OpenCode." width="740">

## Install

Requires **Git and Node.js 26.13.1 or newer within Node.js 26** on macOS, Linux, or Windows. Make `node` available on your coding tools' PATH. Archive installs use `tar` for extraction and updates.

The full installer registers the native plugin where available and sets up instructions, subagents, and optional integrations for the tools you choose. If you already added Agentkit in Codex, use **Setup** on the plugin page to finish installing the companion files.

**Ask your coding agent** with this prompt.

```text
Set up Agentkit using https://github.com/VladButacu/agentkit#install. Reuse my existing official release at its permanent path if present. For a fresh install, download agentkit.tar.gz from https://github.com/VladButacu/agentkit/releases/latest and extract it directly into a new ~/.agentkit directory. If that path is occupied by something else, ask me where to install it. Run --status from the permanent directory, ask each returned question once, and reuse answers I already gave. Summarize the choices, including daily updates, before asking me to approve the install. Apply run_with from the same directory.
```

**Install manually** by downloading `agentkit.tar.gz` from the [latest release](https://github.com/VladButacu/agentkit/releases/latest). Run the commands from your download directory for a first install. If `~/.agentkit` already exists, see [Update and uninstall](#update-and-uninstall). For Git installs, check out a stable release tag in a dedicated checkout and run the installer there.

**macOS or Linux**

```sh
mkdir "$HOME/.agentkit" &&
  tar -xzf agentkit.tar.gz --strip-components 1 -C "$HOME/.agentkit" &&
  sh "$HOME/.agentkit/install.sh"
```

**Windows (PowerShell)**

```powershell
$agentkitInstall = Join-Path $HOME .agentkit
New-Item -ItemType Directory -Path $agentkitInstall -ErrorAction Stop | Out-Null
tar.exe -xzf agentkit.tar.gz --strip-components 1 -C $agentkitInstall
if ($LASTEXITCODE -ne 0) { throw "Agentkit archive extraction failed." }
node (Join-Path $agentkitInstall hooks/runtime/install.mjs)
```

Add `--auto-update` to the installer command to enable daily updates for an extracted release or a clean Git checkout at a stable release tag.

<details>
<summary>Agentkit Control with npm</summary>

For a published Control release, run `npx @vladbutacu/agentkit-control` with the Node.js version in [`.node-version`](.node-version). The bootstrap verifies the official GitHub release and asks before registering the login service. You can open Control from its operating system shortcut afterward, including on a computer with no coding tools set up.

Control checks for new releases by default when you open the dashboard and periodically while it is visible. Available updates appear in Integrations and Settings.

If you already installed Agentkit, [update it](#update-and-uninstall) to a release that includes Control before running the bootstrap. Use [assisted setup](#assisted-setup) to configure the shared Vault and nightly dream or both Kiro integrations together.

</details>

<a id="assisted-setup"></a>
<details>
<summary>Install choices and wizard for agents</summary>

Put the release in its permanent install directory first. From there, run `sh install.sh --status` or, on Windows, `node hooks\runtime\install.mjs --status`. This preview leaves installed configuration and installer state unchanged. When Codex is selected, model discovery uses a temporary home to check available models. The preview returns the next question as JSON with `step`, `question`, `options`, and the answer `flag`. The `free_text` and `multiple` fields tell you which answers to accept.

1. Pass choices the user already gave as flags. Ask each question when `--status` returns it.
2. Rerun `--status` with all answers supplied as flags until `step` is `done`.
3. Summarize the choices and get the user's agreement. Run the installer with the flags in `run_with` from the same directory.

Without `--status`, the installer stops and prints the first unanswered question. Ask the user and rerun with its flag. The installer remembers answers and asks once about a new plugin added by an update.

When Codex is selected, the wizard asks which model and reasoning effort Agentkit's named subagents should use. These preferences apply only to Agentkit roles. Each can be set to `inherit` independently during reconfiguration.

| Choice | Flags |
| --- | --- |
| Optional plugins and features | `--plugins desloppify,obsidian`, `all`, or `none` |
| Nightly Obsidian dream | `--dream codex --dream-model <id or default> --dream-time 03:00` or `--dream none`. The wizard offers installed CLIs. A user can enter `--dream-command '<command>'` directly. Agents leave this flag to the user. |
| Existing `AGENTS.md` or `CLAUDE.md` | Pass `--instructions` with `keep`, `append`, or `replace`. Rewrites are backed up. |
| Install for specific tools | `--tools codex,claude` |
| Codex Agentkit subagent model | `--codex-subagent-model <id>` or `--codex-subagent-model inherit` |
| Codex Agentkit subagent reasoning effort | `--codex-subagent-effort <effort>` or `--codex-subagent-effort inherit` |
| Automatic updates for an archive or release checkout | `--auto-update` or `--no-auto-update` |

</details>

<details>
<summary>Native delivery and plugin-only installs</summary>

For native delivery, the installer registers the package as a local marketplace and installs `agentkit@agentkit` in Claude Code and Codex. Cursor gets a managed copy at `~/.cursor/plugins/local/agentkit`. Run **Developer: Reload Window** in Cursor.

Each tool uses its own discovery path. The installer migrates Agentkit’s older links from `~/.agents/skills` and preserves skills you installed there separately. Use `--delivery links` to install into each tool’s skill directory. Keep the package at a permanent path.

Native setup moves an existing registration from the official Agentkit marketplace to the installed release so its updates stay in sync.

In the ChatGPT desktop app, restart after registering a new marketplace. In Codex, open the Plugins Directory and select the local **Agentkit** source. **Setup** can complete a plugin-only installation using the same release directory. If prompted, review the hooks in **Settings → Hooks**, then start a new chat.

For a plugin-only install, extract to `~/.agentkit` and register the package with the host.

```sh
# Claude Code
claude plugin marketplace add "$HOME/.agentkit"
claude plugin install agentkit@agentkit

# Codex
codex plugin marketplace add "$HOME/.agentkit"
codex plugin add agentkit@agentkit
```

For Cursor, place the extracted package at `~/.cursor/plugins/local/agentkit` and reload the window.

</details>

## Supported tools

All listed tools receive skills. Native delivery depends on the installer settings above.

| Tool | Skill delivery | Also included |
| --- | --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/logos/codex-dark.svg"><img src="assets/logos/codex.svg" width="24" height="24" alt=""></picture> **Codex** | Native plugin | Instruction file, subagents |
| <img src="assets/logos/claude-code.svg" width="24" height="24" alt=""> **Claude Code** | Native plugin | Instruction file, update hook, subagents |
| <img src="assets/logos/opencode.svg" width="24" height="24" alt=""> **OpenCode** | Skill links | Plugin paths, subagents |
| <img src="assets/logos/cursor.svg" width="24" height="24" alt=""> **Cursor** | Native plugin | Subagents |
| <img src="assets/logos/kilo-code.svg" width="24" height="24" alt=""> **Kilo Code** | Skill links | Subagents |
| <img src="assets/logos/kiro.svg" width="24" height="24" alt=""> **Kiro IDE** | Skill links | Subagents |
| <img src="assets/logos/kiro.svg" width="24" height="24" alt=""> **Kiro CLI** | Skill links | Instruction file, subagents, custom agent |
| <img src="assets/logos/kiro-crew.svg" width="24" height="24" alt=""> **Kiro Crew** | Extra skill paths |  |
| **[Freehand](https://github.com/microsoft/FreeHand)** | Skill links | Instruction file |
| **Mistral Vibe** | Skill links | Instruction file, blind-reviewer and implementer subagents |

Use `--tools freehand` to install for Freehand alone. If you set `FREEHAND_HOME`, use the same profile for installation, manual updates, and removal. Run `freehand skills` to check discovery.

<details>
<summary>Files, settings, and backups created by the installer</summary>

| Item | Where |
| --- | --- |
| Skills | Native plugin paths, host-specific skill directories such as `~/.codex/skills`, `~/.config/opencode/skills`, `~/.freehand/skills`, and `~/.vibe/skills`, and Kiro Crew's `extra_paths`. |
| Subagents | Host formats in `~/.codex/agents`, `~/.kiro/agents`, `~/.config/opencode/agents`, `~/.config/kilo/agents`, and `~/.vibe/agents`. Claude Code and Cursor use their native plugin or their own `agents` directory. Each runs on the caller's model. |
| Instructions | Marked import in `~/.claude/CLAUDE.md`, copies in `~/.codex/AGENTS.md`, `~/.freehand/AGENTS.md`, and `~/.vibe/AGENTS.md`, and a `file://` resource in Kiro CLI's agent spec. |
| Plugins | Native in Claude Code and Codex. Cursor uses a managed local plugin. OpenCode and Kilo Code use their own plugin adapters. Third-party checkouts live in `~/.local/share/agentkit/plugins/`. |
| Installer state | `delivery.json`, `checkouts.json`, and `backups/` under `~/.local/state/agentkit/`. |
| Hooks and settings | Git installs use a daily Claude Code update check from the install directory. Disable it in `~/.claude/settings.json`. The installer also clears Claude skill overrides that hide agentkit skills. |
| Optional setup | The Desloppify installer uses Python for an isolated environment if the CLI is missing. The Obsidian feature schedules the nightly dream and removes legacy vault lifecycle hooks. |

Skill links use symlinks on macOS and Linux and junctions on Windows. If links are unavailable, the installer copies skills and refreshes them on each run. No admin rights are needed.

The installer backs up files it rewrites and reports anything that needs your attention as `PENDING`.

</details>

## Skills and subagents

Each skill opens the reference that fits the request. Name **repo-ops** explicitly to run it.

| Skill | Use it for |
| --- | --- |
| [Engineering](skills/engineering/SKILL.md) | Test-first changes, debugging, verification, reviews, and branch work |
| [Design](skills/design/SKILL.md) | Design decisions, module boundaries, planning, and tickets |
| [Audit](skills/audit/SKILL.md) | Read-only repository audits for bugs, security risks, test gaps, and slow or unnecessary code |
| [Writing](skills/writing/SKILL.md) | Prose, agent instructions, and release notes |
| [Inquiry](skills/inquiry/SKILL.md) | Source-backed research and session retrospectives |
| [Frontend](skills/frontend/SKILL.md) | UI implementation, specialist guidance, and QA |
| [Capabilities](skills/capabilities/SKILL.md) | Finding, testing, and maintaining reusable commands |
| [Repo ops](skills/repo-ops/SKILL.md) | Shipping, repository setup, and configuration generators |

[Blind reviewer](agents/blind-reviewer.md) judges an artifact against a rubric. [Scout](agents/scout.md) reads local files and cites paths and lines. [Web researcher](agents/web-researcher.md) searches public sources and cites URLs. Both research roles run in the selected host, including Codex and Cursor. Vibe installs only the blind reviewer and implementer.

Native roles may inherit workspace context or additional tools. See the [research workflow and isolation limits](skills/inquiry/references/research.md) before researching from a private workspace. For an enforced read-only review in Codex, follow [Independent review](skills/engineering/references/verification.md#independent-review).

## Runtime and optional features

| Feature | How to use it |
| --- | --- |
| Engineering mode | Starts in `full`. Use `/engineering-mode <lite\|full\|ultra\|off>` to change it for the session. |
| Session stats | Use the Agentkit band in Claude Code or OpenCode v2. In Codex CLI, configure native fields with `/statusline` or ask “show Agentkit stats” after trusting the hooks. |
| Local activity dashboard | See which Agentkit skills, commands, and subagents are used in Claude Code, Codex, and Cursor. Compare manual and agent-selected skill use and inspect session activity. |
| Repository audit | In Codex, type `$` and select **audit**. In Claude Code, use `/agentkit:audit` or the band’s **Audit** button with the plugin, or `/audit` with linked skills. Name a folder or package to narrow the read-only report. |
| Desloppify | Select it during install to use its CLI with the [repo-ops Desloppify workflow](skills/repo-ops/references/desloppify.md). |
| Obsidian vault | Select `obsidian` to get [vault skills](features/obsidian/vault/SKILL.md) and the nightly dream. |

<details>
<summary>Open the local activity dashboard</summary>

- **Claude Code:** Select **Dashboard** in the Agentkit band. The band is available with the native plugin.
- **Cursor:** Select **Agentkit** in the editor status bar or run **Agentkit: Open Dashboard** from the Command Palette. The installer adds the companion extension. Reload Cursor after installing.
- **Codex:** In the Agentkit project, choose **Open Agentkit dashboard** from the top bar’s actions menu. In another project, add a local environment action that runs `node "$HOME/.agentkit/hooks/telemetry/dashboard.mjs" --open` if Agentkit is installed there.
- **Terminal:** From the Agentkit package, run `node hooks/telemetry/dashboard.mjs --open`. Both shortcuts open Analytics inside Agentkit Control. Use `--open-control` to open Overview. Running without flags prints an Analytics address and keeps the local server running in the terminal.

Collection starts automatically when the host runs Agentkit's hooks. Events stay in `~/.local/state/agentkit/telemetry/` or under `$XDG_STATE_HOME` when set. History is kept indefinitely by default and survives uninstall. Open the dashboard's **Settings** to set or remove a day limit. Saving a limit removes older activity.

Claude Code reports manual and agent-selected skill use through its invocation hooks. Codex records deliberate router activations once per skill per turn. Codex and Cursor also report identifiable manual selections and some skill-file reads. The dashboard separates skill-file reads, reference reads, and confirmed invocations. Routing rate uses invocations recorded with reference tracking enabled and matches reads of the same skill’s references in the same session and date range. Plugin versions are grouped by local session. Events contain counts, timing, and operation metadata. Prompts, command arguments, full shell commands, tool input and output, and filesystem paths stay out of the store.

</details>

<details>
<summary>Host hooks and third-party plugins</summary>

- Cursor runs engineering mode at session start and prompt submission. Kiro CLI 3.1+ and Kiro IDE 1.4.121+ use startup, prompt, and post-compaction hooks. Cursor and Kiro lack a subagent-start injection hook. Kilo applies the mode when it builds context, including child sessions and compaction.
- If an older Claude Code or Codex install still loads `ponytail@ponytail`, disable it when switching to Agentkit's mode and stats. The installer preserves the old entry because it cannot identify how it was installed.
- The [plugin manifest](hooks/runtime/plugins/manifest.json) and [schema](hooks/runtime/plugins/manifest.schema.json) define third-party integrations. A checkout follows upstream unless `ref` pins it. Resolved commits are in `~/.local/state/agentkit/checkouts.json`. Native plugins update through their host marketplace.

</details>

<details>
<summary>Vault layout and nightly dream</summary>

The vault is a separate Git repository of Markdown files, at `~/knowledge` unless `AGENTS.local.md` names another path. Its `AGENTS.md` explains the conventions. Agents read it on demand and use the Obsidian CLI for backlinks and link-safe renames when Obsidian is running.

| Area | Contents |
| --- | --- |
| `Home.md` | Start page and **Needs you** queue. Tick `approved` to accept an item or delete it to reject it. The optional Homepage plugin opens this file on launch. |
| `00 Inbox/` | Notes and proposals waiting for approval |
| `10 Notes/` and `20 Categories/` | Knowledge and its category hubs |
| `30 Clippings/` and `40 Daily/` | Sources and daily notes that agents leave alone |
| `90 System/` | Templates, views, attachments, agent log, and archives |

The nightly dream reads digests from Claude Code, Codex, and Kiro, applies approved changes and files missed notes. The OS scheduler starts it and each run uses the selected model's credits. Choose `claude`, `codex`, `opencode`, `kilo`, `kiro-cli`, or `cursor`. A custom headless command receives the prompt through `{prompt}` or as its last argument. The log is `~/.local/state/agentkit/vault/dream.log`. See [vault setup](features/obsidian/vault/references/vault-setup.md) and [dream behavior](features/obsidian/vault/references/vault-dream.md).

</details>

## Update and uninstall

**Update a full install** by running `node "$HOME/.agentkit/hooks/runtime/install.mjs" --update` from outside the install directory. Substitute your install path if you used a different one. Both extracted releases and Git installs update in place. Agentkit checks the new release before replacing files and refreshes the native plugins, instructions, and subagents for your installed tools using your saved choices. Keep machine settings in [local configuration](#local-configuration-and-development) so the updater can verify the installed release.

**Enable automatic updates** by running the installer with `--auto-update`. Agentkit checks for a new release at 04:00 local time and updates the tools you installed. Run the installer with `--no-auto-update` to disable the job. Reload Cursor after an update. In Codex, review changed hooks if prompted.

**Upgrade an older archive install** if its installer does not recognize archive updates. Extract the new release separately, move the old directory aside as a backup, put the new directory at the same path, and run its installer with `--refresh-native`.

If an interrupted manual update leaves the release directory missing, run the updater using the sibling backup and original install path. For the default install, run `node "$HOME/.agentkit.agentkit-previous/hooks/runtime/install.mjs" --update --recover-archive "$HOME/.agentkit"`. A scheduled update does this recovery on its next run.

**Update a plugin-only install** through your host. For a local marketplace, replace the release package at the same path and rerun the [plugin install command](#install) for your host. In Codex, **Setup** adopts the existing plugin into a full install with optional automatic updates.

**Uninstall** with `node hooks/runtime/install.mjs --uninstall` from the install directory. This removes installer-managed files and plugins, including Cursor's managed copy. Your own files stay in place. If you accepted `replace` for an instruction file, the installed file is removed and your original remains in the backups folder. For a plugin-only install, use the host's uninstall command, such as `claude plugin uninstall agentkit`.

## Local configuration and development

- **Machine-specific notes.** Put cluster names, budgets, and similar settings in `~/.config/agentkit/AGENTS.local.md`. Agents read it where present. The installer moves an existing `AGENTS.local.md` from the install directory to that path.
- **Development.** Keep the checkout separate from the release you use in your tools. Test in a throwaway session with `claude --plugin-dir <checkout>` or run `make test`. The installer warns when a Git checkout is outside a release tag.
- **Contributing.** Use [the pinned Node version](.node-version), then run `npm ci --ignore-scripts` before `make test`. Run `npm run build:runtime` after changing a shipped TypeScript entry point. Use `npm run package -- <new-directory>` to build the operational package. See [CONTRIBUTING.md](CONTRIBUTING.md) for PRs, sign-off, and releases.

## License

[MIT](LICENSE). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and the licenses shipped with adapted skills.

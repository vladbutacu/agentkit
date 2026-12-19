# Security

## Reporting a vulnerability

Report a vulnerability privately through a [GitHub security advisory](https://github.com/VladButacu/agentkit/security/advisories/new). Do not open a public issue for it.

Include what you found, how to reproduce it, and what an attacker could do with it.

## What happens next

- You get an acknowledgement within 3 working days.
- Within 10 working days you get an assessment: whether it is a vulnerability, how severe it is, and the plan to fix it.
- The fix ships in a patch release. The advisory is published with the release, crediting you unless you ask not to be named.
- Please keep the report private until the fix is released, or for 90 days after your report, whichever comes first.

Only the latest release receives security fixes.

## What agentkit does on your machine

The installer writes skill links (symlinks, or directory junctions on Windows), a marked agentkit block in the Codex and Claude Code instruction files, and JSON config for the supported tools it detects. The npm bootstrap verifies the release archive from GitHub. Selected third-party plugins in `hooks/runtime/plugins/manifest.json` may require Git. With the Obsidian feature it also schedules `vault-dream.mjs` through the Node runtime, once a night, with permission to edit files in your vault.

Control, scheduled updates and scheduled dreams run code from the installed release. See [Update and uninstall](README.md#update-and-uninstall) to remove Control and client integrations. The installer never disables an enabled plugin, never replaces files it does not own, asks before changing an instruction file you wrote, and backs up every file it rewrites to `~/.local/state/agentkit/backups/`.

# Makefile Generator

The templates in `templates/makefile-generator/` define the generated targets.

## Project types

| Type | Package manager | Use case | Carries |
|------|-----------------|----------|---------|
| `python-library` | UV | PyPI packages, shared libraries | docs, build, publish |
| `python-service` | UV | FastAPI services, workers | docker-build, run |
| `mcp-server` | UV + private index | Model Context Protocol servers | index auth, docker-build, run |
| `python-service-db` | UV + Alembic | Services with database migrations | revision, upgrade, downgrade, docker-build |
| `electron-frontend` | npm | Electron UI applications | dev, build per platform |
| `electron-backend` | UV + PyInstaller | Python backends for Electron apps | compile-backend, install per platform |
| `java-gradle` | Gradle | JVM projects, plugins | shadow-jar, update. macOS only: the JDK fallback and the Gradle install use Homebrew |

## Generation

Use the [shared generation workflow](generators/workflow.md) with `makefile` and output `Makefile`. Use the meanings below for the placeholders the renderer lists.

| Placeholder | Ask for |
|-------------|---------|
| `GIT_HOST` | The Git host selected in the shared workflow. |
| `GIT_HOST_NAME` | For `other` only: the host's display name, such as `Acme Git`. |
| `GIT_TOKEN_VAR` | For `other` only: the environment variable that holds the access token, such as `ACME_TOKEN`. |
| `GIT_TOKEN_HINT` | For `other` only: what the token is, to finish "Set it to ...", such as `an Acme access token with read access`. |
| `SERVICE_SLUG`, `LIBRARY_NAME`, `APP_NAME`, `PLUGIN_SLUG` | The project slug. It names Docker images and build output, so use lowercase with hyphens. |
| `VENV_PROMPT` | A short name for the shell prompt, such as `ms` for management-service. |
| `SERVICE_PORT`, `API_PORT`, `MCP_PORT`, `METRICS_PORT` | Each port the service listens on. |

The generated Makefile also reads `VENV` (default `.venv`), which is a variable, not a placeholder. A container sets it, such as `make VENV=/app/.venv`.

The `mcp-server` Makefile passes the host token to `docker-build` as the Docker secret `git_token`, so the project's Dockerfile must mount `id=git_token`.

## Reviewing a template change

These rules apply when someone edits a file in `templates/makefile-generator/`. Each one protects a behaviour the generated Makefiles depend on.

- `SHELL := /bin/bash` and `.DEFAULT_GOAL := help`: the `help` target and the pipelines in later targets need bash, and a bare `make` should show the targets rather than run one.
- A `##` comment on every target: the `help` target builds its list from those comments.
- Every `.PHONY` target listed: a directory or file with a target's name would otherwise stop the target from running.
- `|| { echo "..."; exit 1; }` on each command that can fail: otherwise make reports success after a failed install or test.
- `VENV ?= .venv`: the variable can be overridden from the environment or the command line, so a container can set its own venv path. A fixed or environment-specific path would ignore that.
- `test` depends on the lockfile check and the dev install, then runs format, lint and pytest in that order: a test run against a stale lockfile would test the wrong dependencies, and a lint pass after tests would miss files the tests changed.
- Host names, token variables and issue suffixes live only in `templates/git-hosts.json`. A template that needs one uses its `GIT_*` placeholder, so a new host is one entry in that file.

## Verify the output

From the project, run `make -n help` for the final Makefile or `make -n -f <path> help` for a preview file. Correct any errors before finishing.

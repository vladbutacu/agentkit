# pyproject.toml Generator

The templates in `templates/pyproject-generator/` define the build, lint, test, and coverage settings.

## Project types

| Type | Build system | Use case | Carries |
|------|--------------|----------|---------|
| `python-library` | hatchling | PyPI packages, shared libraries | hatch version and sdist, mypy |
| `python-service` | setuptools | FastAPI services, workers | package discovery |
| `mcp-server` | setuptools | Model Context Protocol servers | private index, API and metrics ports |
| `python-service-db` | setuptools | Services with database (Alembic) | private index |
| `electron-backend` | hatchling | Python backends for Electron apps | macOS and Windows dependency groups, pyright |

## Generation

Use the [shared generation workflow](generators/workflow.md) with `pyproject` and output `pyproject.toml`. Use the meanings below for the placeholders the renderer lists.

| Placeholder | Ask for |
|-------------|---------|
| `PROJECT_NAME` | The distribution name, such as `my-service`. |
| `PACKAGE_NAME` | The import name, lowercase with underscores, such as `my_service`. |
| `VERSION` | The starting version, such as `0.1.0`. |
| `DESCRIPTION` | One line describing the project. |
| `MAINTAINER_NAME`, `MAINTAINER_EMAIL` | The maintainer. |
| `HOMEPAGE_URL` | The project's web address, without a trailing slash, such as `https://example.com/acme/tool`. The bug tracker link is `HOMEPAGE_URL` plus `ISSUES_SUFFIX`, and `python-library` also builds its repository link as `HOMEPAGE_URL.git`. |
| `GIT_HOST` | The Git host selected in the shared workflow. Used by every type except `electron-backend`. |
| `ISSUES_SUFFIX` | For `other` only: the path appended to `HOMEPAGE_URL` for the bug tracker, such as `/issues`. Used by every type except `electron-backend`. |
| `DOCUMENTATION_URL` | The documentation site. Used by `python-library` only. |
| `LICENSE` | The license text, such as `MIT` or `Proprietary`. Used by `python-library` only. |
| `LICENSE_CLASSIFIER` | The trove license classifier without the `License :: ` prefix, such as `Other/Proprietary License`. Used by `mcp-server` only. |
| `PYTHON_VERSION` | The lowest version the library supports, such as `3.12`. The file requires `>=` that version and lists it as a classifier. Used by `python-library` only. |
| `PYTHON_CONSTRAINT` | The version range, such as `~=3.12.10` or `>=3.12,<3.13`. Used by every type except `python-library`. |
| `PRIVATE_INDEX_NAME`, `PRIVATE_INDEX_URL`, `PRIVATE_PACKAGE` | The private registry and the package it serves. Used by `mcp-server` and `python-service-db`. |
| `API_PORT`, `MCP_PORT`, `METRICS_PORT` | The ports the server listens on. Used by `mcp-server`. |

The coverage threshold is not a value. Each template sets `fail_under` for its type (see below).
## Coverage thresholds

| Project type | Default `fail_under` |
|--------------|----------------------|
| `python-library` | 60% |
| `mcp-server` | 75% |
| `python-service` and `python-service-db` | 90% |
| `electron-backend` | 65% |

These are starting points that every project of a type shares, so the numbers mean the same across the team. Keep them unless the project has a recorded reason to differ, and record that reason in the project's own docs.

## Reviewing a template change

These rules apply when someone edits a file in `templates/pyproject-generator/`. Each one protects a behaviour the generated projects depend on.

- The build backend matches the type: services use setuptools because their package is discovered from `app/`, and libraries use hatchling because it builds the wheel and sdist from the version file.
- Runtime and dev dependencies sit in separate groups: installing production dependencies with `--no-dev` must not pull in test tooling.
- The pytest `asyncio_mode` is `strict`: async tests then need an explicit marker, so a test is never silently skipped or run in the wrong loop.
- The ruff ignore list is short and each entry is an intentional team choice: a broad ignore hides the rule for every file in the project.
- Host names and issue suffixes live only in `templates/git-hosts.json`. A template uses the `ISSUES_SUFFIX` placeholder, so a new host is one entry in that file.

## Verify the output

For a generated project file with a `uv.lock`, run `uv lock --check` in the project. For a preview file or a project without a lockfile, parse the rendered file with `python3 -c "import sys, tomllib; tomllib.load(open(sys.argv[1], 'rb'))" <path>`. Correct any errors before finishing.

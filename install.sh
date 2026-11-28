#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
if ! command -v node >/dev/null 2>&1 || ! node "$repo/hooks/runtime/check-node.mjs" >/dev/null 2>&1; then
    requirement=$(cat "$repo/.node-version")
    # Older make update checks out the release before invoking this launcher.
    if [ "$#" -eq 0 ] && [ "${MAKELEVEL:-0}" -gt 0 ] && [ -z "${GIT_DIR:-}${GIT_WORK_TREE:-}${GIT_COMMON_DIR:-}" ] &&
       [ -d "$repo/.git" ] && [ "$(git -C "$repo" rev-parse --show-toplevel 2>/dev/null)" = "$repo" ] &&
       ! git -C "$repo" symbolic-ref -q HEAD >/dev/null 2>&1 &&
       git -C "$repo" describe --tags --exact-match HEAD >/dev/null 2>&1 &&
       previous=$(git -C "$repo" rev-parse --verify 'HEAD@{1}' 2>/dev/null) &&
       git -C "$repo" cat-file -e "$previous:scripts/install.py" 2>/dev/null &&
       git -C "$repo" checkout --quiet --detach "$previous"; then
        echo "Restored the previous Agentkit revision." >&2
    fi
    echo "Install Node.js $requirement or a newer release in the same major version before installing Agentkit." >&2
    exit 1
fi
exec node "$repo/hooks/runtime/install.mjs" "$@"

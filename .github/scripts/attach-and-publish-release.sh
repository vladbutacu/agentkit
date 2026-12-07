#!/usr/bin/env bash
set -euo pipefail

gh release view "$RELEASE_TAG" --json body --jq .body | node src/installer/updates/control-release-scope-check.mts

draft="$(gh release view "$RELEASE_TAG" --json isDraft --jq .isDraft)"
uploaded="$(gh release view "$RELEASE_TAG" --json assets --jq 'any(.assets[]; .name == "agentkit.tar.gz" and .state == "uploaded")')"
if [[ "$uploaded" != true ]]; then
  if [[ "$draft" != true ]]; then
    echo "Release $RELEASE_TAG was published without agentkit.tar.gz." >&2
    exit 1
  fi
  npm run package -- "$RUNNER_TEMP/agentkit"
  tar -czf "$RUNNER_TEMP/agentkit.tar.gz" -C "$RUNNER_TEMP" agentkit
  gh release upload "$RELEASE_TAG" "$RUNNER_TEMP/agentkit.tar.gz" --clobber
fi
if [[ "$draft" == true ]]; then
  gh release edit "$RELEASE_TAG" --draft=false
fi

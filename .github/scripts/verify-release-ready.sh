#!/usr/bin/env bash
set -euo pipefail

version="$(gh api "repos/$GITHUB_REPOSITORY/contents/.release-please-manifest.json" \
  --header 'Accept: application/vnd.github.raw+json' --jq '.["."]')"
ready="$(gh release view "v$version" --repo "$GITHUB_REPOSITORY" --json isDraft,assets \
  --jq '.isDraft == false and any(.assets[]; .name == "agentkit.tar.gz" and .state == "uploaded")')"
if [[ "$ready" != true ]]; then
  echo "Release v$version must be published with agentkit.tar.gz before proposing another release." >&2
  exit 1
fi

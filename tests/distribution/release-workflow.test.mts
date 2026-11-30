import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Release Please creates a draft for the packaged release", () => {
  const config = JSON.parse(readFileSync(new URL("../../release-please-config.json", import.meta.url), "utf8"));
  assert.equal(config.packages["."].draft, true);
});

test("release runs serialize through publishing so the next run sees the published tag", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.match(workflow, /^concurrency:\n  group: release\n  cancel-in-progress: false$/m);
});

test("Release Please proposes changes only after the current release is published", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const draftJob = workflow.split("\n  attach-package:")[0];
  const proposalJob = workflow.split("\n  propose-release:")[1];
  assert.match(draftJob ?? "", /skip-github-pull-request: true/);
  assert.ok(proposalJob);
  assert.match(proposalJob, /needs: \[release-please, attach-package\]/);
  assert.match(proposalJob, /needs\.attach-package\.result == 'success' \|\| needs\.attach-package\.result == 'skipped'/);
  assert.match(proposalJob, /permissions:\n      contents: read/);
  assert.match(proposalJob, /uses: actions\/checkout@[0-9a-f]+[^\n]*\n        with:\n          persist-credentials: false/);
  assert.match(proposalJob, /- name: Verify current release is published\n        env:\n          GH_TOKEN: \$\{\{ steps\.app-token\.outputs\.token \}\}\n        run: bash \.github\/scripts\/verify-release-ready\.sh\n      - uses: googleapis\/release-please-action/);
  const script = readFileSync(new URL("../../.github/scripts/verify-release-ready.sh", import.meta.url), "utf8");
  const stub = [
    '#!/usr/bin/env bash',
    'gh() {',
    '  if [ "$1" = api ]; then',
    '    [ "$2" = "repos/$GITHUB_REPOSITORY/contents/.release-please-manifest.json" ] || return 98',
    '    echo 1.2.3; return 0',
    '  fi',
    '  if [ "$1" = release ] && [ "$2" = view ]; then',
    '    [ "$3" = "v1.2.3" ] || return 97',
    '    [ "$DRAFT" = false ] && [ "$UPLOADED" = true ] && echo true || echo false',
    '    return 0',
    '  fi',
    '  return 99',
    '}',
  ].join("\n");
  const run = (DRAFT: string, UPLOADED: string) => spawnSync("bash", ["-e", "-c", `${stub}\n${script}`], {
    encoding: "utf8", env: { ...process.env, DRAFT, UPLOADED, GITHUB_REPOSITORY: "owner/repo" },
  });
  assert.equal(run("false", "true").status, 0);
  const draft = run("true", "true");
  assert.equal(draft.status, 1);
  assert.match(draft.stderr, /must be published with agentkit\.tar\.gz/);
  const missingArchive = run("false", "false");
  assert.equal(missingArchive.status, 1);
  assert.match(missingArchive.stderr, /must be published with agentkit\.tar\.gz/);
});

test("the release job publishes only after the archive is attached", { skip: process.platform === "win32" }, () => {
  const script = readFileSync(new URL("../../.github/scripts/attach-and-publish-release.sh", import.meta.url), "utf8");
  const mock = [
    'npm() { echo build; }',
    'tar() { echo archive; }',
    'gh() {',
    '  case "$2" in',
    '    view) if [ "$5" = isDraft ]; then echo "$DRAFT"; else echo "$UPLOADED"; fi ;;',
    '    upload) echo upload; [ "$UPLOAD_FAILS" != true ] && { [ "$STARTER" != true ] || [ "$5" = --clobber ]; } ;;',
    '    edit) echo publish ;;',
    '    *) exit 99 ;;',
    '  esac',
    '}',
  ].join("\n");
  const run = (DRAFT: string, UPLOADED: string, UPLOAD_FAILS = "false", STARTER = "false") =>
    spawnSync("bash", ["-e", "-c", mock + "\n" + script], {
      encoding: "utf8",
      env: { ...process.env, DRAFT, UPLOADED, UPLOAD_FAILS, STARTER, RELEASE_TAG: "v0.18.1", RUNNER_TEMP: "/fixture" },
    });

  const created = run("true", "false");
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.stdout, "build\narchive\nupload\npublish\n");
  const uploadFailed = run("true", "false", "true");
  assert.equal(uploadFailed.status, 1);
  assert.equal(uploadFailed.stdout, "build\narchive\nupload\n");
  const interruptedUpload = run("true", "false", "false", "true");
  assert.equal(interruptedUpload.status, 0, interruptedUpload.stderr);
  assert.equal(interruptedUpload.stdout, "build\narchive\nupload\npublish\n");
  const retry = run("true", "true");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(retry.stdout, "publish\n");
  const incomplete = run("false", "false");
  assert.equal(incomplete.status, 1);
  assert.equal(incomplete.stdout, "");
});

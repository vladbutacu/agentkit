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
  assert.match(proposalJob, /name: Verify current release is published[\s\S]+skip-github-release: true/);
  assert.match(proposalJob, /gh release view "v\$version" --repo "\$GITHUB_REPOSITORY"/);
});

test("the release job publishes only after the archive is attached", { skip: process.platform === "win32" }, () => {
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const releaseStep = /        run: \|\n((?: {10}[^\n]*\n)+)/.exec(workflow)?.[1];
  assert.ok(releaseStep);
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
    spawnSync("bash", ["-e", "-c", mock + "\n" + releaseStep], {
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

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  checkControlReleases, readControlReleases, selectReleaseNotes,
} from "../../src/installer/updates/control-releases.mts";

test("release notes match known scopes and keep complete notes without valid metadata", () => {
  const markdown = "## Changes\n\n<!-- agentkit-scope: feature:vault -->\n### Vault\n\n- Vault fix\n\n<!-- agentkit-scope: tool:cursor -->\n### Cursor\n\n- Cursor fix";
  assert.equal(selectReleaseNotes(markdown, new Set(["feature:vault"])), "## Changes\n\n### Vault\n\n- Vault fix");
  const invalid = markdown.replace("tool:cursor", "tool:bogus");
  assert.equal(selectReleaseNotes(invalid, new Set(["feature:vault"])), invalid);
  assert.equal(selectReleaseNotes("## A security fix", new Set()), "## A security fix");
});

test("Control keeps previously checked notes through a network error and uses one cached check", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-control-releases-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = { repo: join(root, "agentkit"), state: join(root, "state") };
  mkdirSync(join(context.repo, ".codex-plugin"), { recursive: true });
  writeFileSync(join(context.repo, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "0.26.0" }));
  let requests = 0;
  let offline = false;
  const fetcher: typeof fetch = async (input, options) => {
    requests++;
    assert.match(String(input), /^https:\/\/api\.github\.com\/repos\/VladButacu\/agentkit\/releases\?/);
    assert.equal(options?.redirect, "error");
    if (offline) throw new Error("offline");
    return Response.json([
      { tag_name: "v0.29.0", immutable: false, draft: false, prerelease: false, body: "Future release" },
      { tag_name: "v0.28.0", immutable: true, draft: false, prerelease: false, body: "New features" },
      { tag_name: "v0.27.0", immutable: true, draft: false, prerelease: false, body: "Earlier fixes" },
      { tag_name: "v0.26.0", immutable: true, draft: false, prerelease: false, body: "Already installed" },
    ]);
  };
  const time = 1_800_000_000_000;
  const first = await checkControlReleases(context, { fetcher, now: time });
  assert.equal(first.latest, "0.28.0");
  assert.deepEqual(first.releases, [
    { version: "0.28.0", markdown: "New features" },
    { version: "0.27.0", markdown: "Earlier fixes" },
  ]);
  assert.equal((await checkControlReleases(context, { fetcher, now: time + 1_000 })).latest, "0.28.0");
  assert.equal(requests, 1);
  const nextCheck = time + 60 * 60 * 1_000;
  assert.equal((await checkControlReleases(context, { fetcher, now: nextCheck })).checkedAt, nextCheck);
  assert.equal(requests, 2);
  offline = true;
  const cached = await checkControlReleases(context, { fetcher, now: nextCheck + 1_000, force: true });
  assert.equal(cached.checkedAt, nextCheck);
  assert.match(cached.error ?? "", /unavailable/);
  assert.deepEqual(cached.releases, first.releases);
  assert.deepEqual(readControlReleases(context), cached);
});

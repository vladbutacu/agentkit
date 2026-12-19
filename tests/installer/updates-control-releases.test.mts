import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  checkControlReleases, configureControlReleasePolicy, controlInstalledVersion, getControlReleasePolicy, isReleasePolicy,
  readControlRecord, readControlReleases, selectReleaseNotes, validReleaseNotesScope,
} from "../../src/installer/updates/control-releases.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import { controlContext, sandboxHome } from "./updates-fixture.mts";

const posix = process.platform === "win32" ? { skip: "needs shell-script service managers" } : {};
const cache = (state: string, value: unknown) => writeFileSync(join(state, "control-release-cache.json"), JSON.stringify(value));
const entry = (version: string, extra: Record<string, unknown> = {}) => ({
  tag_name: `v${version}`, immutable: true, draft: false, prerelease: false, body: `Notes ${version}`, ...extra,
});
const page = (entries: unknown[]): Response => Response.json(entries);

test("control records ignore oversized, non-file, malformed and non-object content", (t) => {
  const { root } = controlContext(t);
  const file = join(root, "record.json");
  assert.deepEqual(readControlRecord(file), {});
  writeFileSync(file, '{"a":1}');
  assert.deepEqual(readControlRecord(file), { a: 1 });
  for (const text of ["not json", "[1]", "null", "7"]) {
    writeFileSync(file, text);
    assert.deepEqual(readControlRecord(file), {}, text);
  }
  writeFileSync(file, " ".repeat(2 * 1024 * 1024 + 1));
  assert.deepEqual(readControlRecord(file), {});
  mkdirSync(join(root, "folder"));
  assert.deepEqual(readControlRecord(join(root, "folder")), {});
});

test("an unreadable control record is an error rather than an empty one", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const { root } = controlContext(t);
  const file = join(root, "record.json");
  writeFileSync(file, "{}");
  chmodSync(file, 0o000);
  t.after(() => { try { chmodSync(file, 0o600); } catch { /* removed already */ } });
  assert.throws(() => readControlRecord(file), /EACCES/);
});

test("the installed version comes only from an Agentkit manifest with a valid version", (t) => {
  const kit = controlContext(t);
  assert.equal(controlInstalledVersion(kit.context.repo), "0.26.0");
  const manifest = join(kit.context.repo, ".codex-plugin", "plugin.json");
  for (const text of ['{"name":"other","version":"0.26.0"}', '{"name":"agentkit","version":9}', '{"name":"agentkit","version":"0.26"}', "{}"]) {
    writeFileSync(manifest, text);
    assert.equal(controlInstalledVersion(kit.context.repo), null, text);
  }
  assert.equal(controlInstalledVersion(join(kit.root, "missing")), null);
});

test("cached notes are filtered to newer valid releases and clipped", (t) => {
  const kit = controlContext(t);
  cache(kit.context.state, {
    checkedAt: 5, attemptedAt: 6, error: "old failure",
    releases: [{ version: "0.28.0", markdown: "x".repeat(150_000) }, { version: "0.27.0", markdown: "ok" }, { version: "0.26.0", markdown: "installed" },
      { version: "bad", markdown: "no" }, { version: "0.29.0", markdown: 5 }, "junk", null],
  });
  const result = readControlReleases(kit.context);
  assert.deepEqual(result.releases.map((release) => release.version), ["0.28.0", "0.27.0"]);
  assert.equal(result.releases[0]!.markdown.length, 100_000);
  assert.equal(result.latest, "0.28.0");
  assert.equal(result.checkedAt, 5);
  assert.equal(result.error, "old failure");
  cache(kit.context.state, { checkedAt: "x", attemptedAt: Number.NaN, error: 5, releases: "none" });
  assert.deepEqual(readControlReleases(kit.context), { installed: "0.26.0", latest: null, policy: "check", checkedAt: null, error: null, releases: [] });
  writeFileSync(join(kit.context.repo, ".codex-plugin", "plugin.json"), "{}");
  cache(kit.context.state, { releases: [{ version: "0.28.0", markdown: "n" }] });
  assert.deepEqual(readControlReleases(kit.context).releases, []);
});

test("notes can be reduced to the scopes a person uses", (t) => {
  const kit = controlContext(t);
  const markdown = "Intro\n\n<!-- agentkit-scope: core -->\nCore\n\n<!-- agentkit-scope: tool:codex, feature:vault -->\nBoth\n\n<!-- agentkit-scope: tool:pi -->\nPi";
  cache(kit.context.state, { releases: [{ version: "0.27.0", markdown }] });
  assert.equal(readControlReleases(kit.context, new Set(["tool:codex"])).releases[0]!.markdown, "Intro\n\nCore\n\nBoth");
  assert.equal(readControlReleases(kit.context, new Set(["tool:pi"])).releases[0]!.markdown, "Intro\n\nCore\n\nPi");
  assert.equal(readControlReleases(kit.context, new Set()).releases[0]!.markdown, "Intro\n\nCore");
  assert.equal(readControlReleases(kit.context).releases[0]!.markdown, markdown);
  assert.equal(validReleaseNotesScope("<!-- agentkit-scope: core -->"), true);
  assert.equal(validReleaseNotesScope("<!-- agentkit-scope: nonsense -->"), false);
  assert.equal(validReleaseNotesScope("<!-- agentkit-scope core -->"), false);
  assert.equal(validReleaseNotesScope("no markers"), true);
  assert.equal(selectReleaseNotes("<!-- agentkit-scope: nonsense -->\nx", new Set()), "<!-- agentkit-scope: nonsense -->\nx");
});

test("the release policy is a closed set stored per installation", (t) => {
  const kit = controlContext(t);
  assert.deepEqual(["manual", "check", "automatic", "other", 3, null].map(isReleasePolicy), [true, true, true, false, false, false]);
  assert.equal(getControlReleasePolicy(kit.context), "check");
  writeFileSync(join(kit.context.state, "control-release-policy.json"), '{"policy":"manual"}');
  assert.equal(getControlReleasePolicy(kit.context), "manual");
  writeFileSync(join(kit.context.state, "control-release-policy.json"), '{"policy":"other"}');
  assert.equal(getControlReleasePolicy(kit.context), "check");
});

test("changing the policy between manual and check only writes the choice", (t) => {
  const kit = controlContext(t);
  const sandbox = sandboxHome(t);
  assert.equal(configureControlReleasePolicy(kit.context, "check").policy, "check");
  assert.equal(configureControlReleasePolicy(kit.context, "manual").policy, "manual");
  assert.equal(JSON.parse(readFileSync(join(kit.context.state, "control-release-policy.json"), "utf8")).policy, "manual");
  assert.deepEqual(sandbox.serviceCalls(), []);
});

test("changing the policy waits for any other Agentkit change and says so", (t) => {
  const kit = controlContext(t);
  const held = acquireWriterLock(kit.context.state);
  assert.ok(held);
  try {
    assert.throws(() => configureControlReleasePolicy(kit.context, "manual"), /already running/);
    assert.equal(getControlReleasePolicy(kit.context), "check");
  } finally { held.release(); }
});

test("automatic updates schedule a daily job through the operating system and manual removes it", posix, (t) => {
  const kit = controlContext(t);
  const sandbox = sandboxHome(t);
  writeFileSync(join(kit.context.repo, ".agentkit-package"), "agentkit\n");
  assert.equal(configureControlReleasePolicy(kit.context, "automatic").policy, "automatic");
  assert.ok(sandbox.serviceCalls().length > 0);
  assert.equal(getControlReleasePolicy(kit.context), "automatic");
  const before = sandbox.serviceCalls().length;
  assert.equal(configureControlReleasePolicy(kit.context, "automatic").policy, "automatic");
  assert.equal(sandbox.serviceCalls().length, before);
  assert.equal(configureControlReleasePolicy(kit.context, "manual").policy, "manual");
  assert.ok(sandbox.serviceCalls().length > before);
});

test("release notes are fetched page by page until the installed release, then cached", async (t) => {
  const kit = controlContext(t);
  const urls: string[] = [];
  const first = Array.from({ length: 20 }, (_, index) => entry(`0.${60 - index}.0`));
  const second = [entry("0.40.0"), entry("0.26.0"), entry("0.25.0")];
  const fetcher: typeof fetch = async (input, init) => {
    urls.push(String(input));
    assert.equal(init?.redirect, "error");
    return page(urls.length === 1 ? first : second);
  };
  const result = await checkControlReleases(kit.context, { fetcher, now: 1_000 });
  assert.equal(urls.length, 2);
  assert.match(urls[1]!, /page=2$/);
  assert.equal(result.releases.length, 21);
  assert.equal(result.latest, "0.60.0");
  assert.equal(result.checkedAt, 1_000);
  assert.equal(result.error, null);
  // Within the hour the cache answers; force asks again.
  assert.equal((await checkControlReleases(kit.context, { fetcher, now: 1_000 + 3_599_000 })).releases.length, 21);
  assert.equal(urls.length, 2);
  await checkControlReleases(kit.context, { fetcher: async () => page([entry("0.27.0")]), now: 1_000 + 3_600_001 });
  assert.deepEqual(readControlReleases(kit.context).releases.map((release) => release.version), ["0.27.0"]);
  await checkControlReleases(kit.context, { fetcher: async () => page([entry("0.28.0")]), now: 1_001, force: true });
  assert.equal(readControlReleases(kit.context).latest, "0.28.0");
});

test("releases that are not immutable stable tags are skipped and missing notes become empty", async (t) => {
  const kit = controlContext(t);
  const result = await checkControlReleases(kit.context, { now: 1, fetcher: async () => page([
    entry("0.30.0", { immutable: false }), entry("0.31.0", { draft: true }), entry("0.32.0", { prerelease: true }),
    entry("0.33.0", { tag_name: "0.33.0" }), entry("0.34.0", { tag_name: "vbad" }), null, "text", entry("0.35.0", { body: null }),
    entry("0.36.0", { tag_name: 7 }),
  ]) });
  assert.deepEqual(result.releases, [{ version: "0.35.0", markdown: "" }]);
});

test("every kind of failed check keeps the last good notes and reports one gentle error", async (t) => {
  const kit = controlContext(t);
  await checkControlReleases(kit.context, { now: 1, fetcher: async () => page([entry("0.27.0")]) });
  const unavailable = "Release information is unavailable. Showing the last successful check.";
  const failures: (() => Response | Promise<Response>)[] = [
    () => new Response("down", { status: 503 }), () => new Response(null), () => Response.json({ not: "an array" }),
    () => new Response("[" + "0,".repeat(1_100_000) + "0]"), () => { throw new Error("offline"); },
    () => new Response("not json"),
  ];
  let now = 2;
  for (const failure of failures) {
    const result = await checkControlReleases(kit.context, { now: now++, force: true, fetcher: async () => failure() });
    assert.equal(result.error, unavailable);
    assert.deepEqual(result.releases.map((release) => release.version), ["0.27.0"]);
    assert.equal(result.checkedAt, 1);
  }
  const recovered = await checkControlReleases(kit.context, { now: 100, force: true, fetcher: async () => page([entry("0.28.0")]) });
  assert.equal(recovered.error, null);
});

test("a history longer than the supported window or the cache limit is refused", async (t) => {
  const kit = controlContext(t);
  let calls = 0;
  const endless: typeof fetch = async () => {
    const number = calls++;
    return page(Array.from({ length: 20 }, (_, index) => entry(`1.${number}.${index}`)));
  };
  assert.match((await checkControlReleases(kit.context, { fetcher: endless, now: 1, force: true })).error ?? "", /unavailable/);
  assert.equal(calls, 10);
  const big = "x".repeat(100_000);
  const heavy: typeof fetch = async (input) => page(String(input).endsWith("page=1")
    ? Array.from({ length: 20 }, (_, index) => entry(`1.0.${index}`, { body: big }))
    : Array.from({ length: 5 }, (_, index) => entry(`1.1.${index}`, { body: big })));
  const result = await checkControlReleases(kit.context, { fetcher: heavy, now: 2, force: true });
  assert.match(result.error ?? "", /unavailable/);
  assert.deepEqual(result.releases, []);
});

test("concurrent checks share one request and nothing is requested without an installed release", async (t) => {
  const kit = controlContext(t);
  let requests = 0;
  const release = Promise.withResolvers<void>();
  const fetcher: typeof fetch = async () => { requests++; await release.promise; return page([entry("0.27.0")]); };
  const first = checkControlReleases(kit.context, { fetcher, now: 1 });
  const second = checkControlReleases(kit.context, { fetcher, now: 1 });
  assert.equal(first, second);
  release.resolve();
  assert.equal((await first).latest, "0.27.0");
  assert.equal(requests, 1);
  writeFileSync(join(kit.context.repo, ".codex-plugin", "plugin.json"), "{}");
  assert.equal((await checkControlReleases(kit.context, { fetcher, now: 99_999_999, force: true })).installed, null);
  assert.equal(requests, 1);
});

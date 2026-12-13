import assert from "node:assert/strict";
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  archiveBackup, archiveJournal, checkArchiveForUpdate, isArchiveInstall, updateArchive, type ArchiveSource,
} from "../../src/installer/updates/archive-update.mts";

type Update = Parameters<typeof updateArchive>[2];

function tree(root: string, version: string, extra: Record<string, string> = {}): string {
  const files: Record<string, string> = {
    ".agentkit-package": "agentkit\n",
    ".codex-plugin/plugin.json": JSON.stringify({ name: "agentkit", version }),
    "hooks/runtime/install.mjs": `// installer ${version}\n`,
    ...extra,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

function archives(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit updates archive ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const releases = join(root, "releases");
  const installed = join(root, "home", ".agentkit");
  const state = join(root, "state");
  mkdirSync(state, { recursive: true });
  tree(join(releases, "1.2.0"), "1.2.0");
  tree(join(releases, "1.2.1"), "1.2.1");
  cpSync(join(releases, "1.2.0"), installed, { recursive: true });
  const staged: string[] = [];
  const source: ArchiveSource = {
    latest: async () => ({ version: "1.2.1", digest: "fixture", size: 1 }),
    published: async (version: string) => ({ version, digest: "fixture", size: 1 }),
    stage: async ({ version }, directory) => {
      staged.push(version);
      const target = join(directory, "agentkit");
      cpSync(join(releases, version), target, { recursive: true });
      return target;
    },
  };
  const options = (extra: Partial<Update> = {}): Update => ({ source, validate: () => {}, refresh: () => 0, ...extra });
  const journal = archiveJournal(state, installed);
  const previous = archiveBackup(installed);
  const version = () => JSON.parse(readFileSync(join(installed, ".codex-plugin", "plugin.json"), "utf8")).version as string;
  return { root, releases, installed, state, source, staged, options, journal, previous, version,
    update: (extra: Partial<Update> = {}) => updateArchive(installed, state, options(extra)) };
}

function failFs<K extends "renameSync" | "rmSync">(t: TestContext, name: K, when: (path: string, call: number) => boolean,
  error: unknown = Object.assign(new Error(`${name} refused`), { code: "EACCES" })): void {
  const real = fs[name] as (...args: unknown[]) => unknown;
  let calls = 0;
  const stub = t.mock.method(fs, name, ((...args: unknown[]) => {
    if (when(String(args[0]), ++calls)) throw error;
    return real(...args);
  }) as never);
  syncBuiltinESMExports();
  t.after(() => { stub.mock.restore(); syncBuiltinESMExports(); });
}

test("only a real archive folder counts as an archive install", (t) => {
  const kit = archives(t);
  assert.equal(isArchiveInstall(kit.installed), true);
  assert.equal(isArchiveInstall(join(kit.root, "missing")), false);
  assert.equal(isArchiveInstall(join(kit.installed, ".agentkit-package")), false);
  mkdirSync(join(kit.installed, ".git"));
  assert.equal(isArchiveInstall(kit.installed), false);
  rmSync(join(kit.installed, ".git"), { recursive: true });
  writeFileSync(join(kit.installed, ".agentkit-package"), "something else\n");
  assert.equal(isArchiveInstall(kit.installed), false);
  rmSync(join(kit.installed, ".agentkit-package"));
  assert.equal(isArchiveInstall(kit.installed), false);
});

test("the update notice compares the installed archive with the latest published one", async (t) => {
  const kit = archives(t);
  assert.match(await checkArchiveForUpdate(kit.installed, kit.source), /^agentkit v1\.2\.1 available \(running v1\.2\.0\)\. Run: node '.*install\.mjs' --update$/);
  const same = { ...kit.source, latest: async () => ({ version: "1.2.0", digest: "x", size: 1 }) };
  assert.equal(await checkArchiveForUpdate(kit.installed, same), "");
  const broken = { ...kit.source, latest: async () => ({ version: "bad", digest: "x", size: 1 }) };
  await assert.rejects(checkArchiveForUpdate(kit.installed, broken), /Invalid Agentkit archive version/);
  await assert.rejects(checkArchiveForUpdate(join(kit.root, "missing"), kit.source), /Not an Agentkit release archive/);
});

test("the installed manifest must be a regular Agentkit manifest with a valid version", async (t) => {
  const kit = archives(t);
  const manifest = join(kit.installed, ".codex-plugin", "plugin.json");
  for (const [content, message] of [
    ["[]", /Invalid Agentkit archive manifest/], ['{"name":"other","version":"1.2.0"}', /Invalid Agentkit archive manifest/],
    ['{"name":"agentkit","version":5}', /Invalid Agentkit archive manifest/], ['{"name":"agentkit","version":"1.x"}', /Invalid Agentkit archive manifest/],
  ] as const) {
    writeFileSync(manifest, content);
    await assert.rejects(checkArchiveForUpdate(kit.installed, kit.source), message, content);
  }
  if (process.platform !== "win32") {
    const real = join(kit.root, "real.json");
    writeFileSync(real, '{"name":"agentkit","version":"1.2.0"}');
    rmSync(manifest);
    symlinkSync(real, manifest);
    await assert.rejects(checkArchiveForUpdate(kit.installed, kit.source), /must be a regular file/);
  }
});

test("a full update replaces the release, journals it and removes the backup afterwards", async (t) => {
  const kit = archives(t);
  const seen: string[] = [];
  const status = await kit.update({ tools: ["codex"], validate: (folder, tag) => { seen.push(tag, readFileSync(join(folder, ".agentkit-package"), "utf8")); },
    beforeApply: async () => { seen.push(`before:${existsSync(kit.journal)}`); },
    afterRefresh: async () => { seen.push(`after:${existsSync(kit.previous)}:${existsSync(kit.journal)}`); },
    refresh: (tools) => { seen.push(`refresh:${tools?.join(",")}:${existsSync(kit.previous)}`); return 0; } });
  assert.equal(status, 0);
  assert.equal(kit.version(), "1.2.1");
  assert.deepEqual(seen, ["v1.2.1", "agentkit\n", "before:false", "refresh:codex:true", "after:true:true"]);
  assert.equal(existsSync(kit.previous), false);
  assert.equal(existsSync(kit.journal), false);
  assert.deepEqual(readdirScratch(kit), []);
  assert.equal(await kit.update(), 0);
});

function readdirScratch(kit: ReturnType<typeof archives>): string[] {
  return fs.readdirSync(join(kit.installed, "..")).filter((name) => name.startsWith(".agentkit-"));
}

test("an update that is not newer, or that names a different reviewed release, changes nothing", async (t) => {
  const kit = archives(t);
  const same = { ...kit.source, latest: async () => ({ version: "1.2.0", digest: "x", size: 1 }) };
  assert.equal(await kit.update({ source: same }), 0);
  assert.equal(kit.version(), "1.2.0");
  await assert.rejects(kit.update({ target: "1.2.1", source: { ...kit.source, published: async () => ({ version: "1.2.2", digest: "x", size: 1 }) } }),
    /does not match the reviewed version/);
  assert.equal(kit.version(), "1.2.0");
  assert.equal(await kit.update({ target: "1.2.1" }), 0);
  assert.equal(kit.version(), "1.2.1");
});

test("reviewed updates use their own release lookup and callbacks", async (t) => {
  const kit = archives(t);
  const lookups: string[] = [];
  const source = { ...kit.source, published: async (version: string) => { lookups.push(version); return { version, digest: "x", size: 1 }; },
    latest: async () => { throw new Error("latest must not be consulted"); } };
  assert.equal(await kit.update({ source, target: "1.2.1", tools: ["pi"] }), 0);
  assert.deepEqual(lookups, ["1.2.1", "1.2.0"]);
});

test("the updater refuses to run from or keep state inside the installation", async (t) => {
  const kit = archives(t);
  const cwd = t.mock.method(process, "cwd", () => join(kit.installed, "hooks"));
  await assert.rejects(kit.update(), /outside the installation directory/);
  cwd.mock.mockImplementation(() => kit.previous);
  await assert.rejects(kit.update(), /outside the installation directory/);
  cwd.mock.restore();
  await assert.rejects(updateArchive(kit.installed, join(kit.installed, "state"), kit.options()), /state must be outside the installation/);
  await assert.rejects(updateArchive(kit.installed, join(kit.previous, "state"), kit.options()), /state must be outside the installation/);
  assert.equal(kit.version(), "1.2.0");
});

test("host selections are validated and required only when asked", async (t) => {
  const kit = archives(t);
  await assert.rejects(kit.update({ tools: ["bogus" as never] }), /Invalid Agentkit archive host selection/);
  await assert.rejects(kit.update({ requireTools: true }), /requires valid saved Agentkit host selections/);
  await assert.rejects(kit.update({ requireTools: true, tools: [] }), /requires valid saved Agentkit host selections/);
  assert.equal(await kit.update({ requireTools: true, tools: ["codex"] }), 0);
});

test("a failed host refresh leaves the journal and backup for a retry that finishes without restaging", async (t) => {
  const kit = archives(t);
  assert.equal(await kit.update({ tools: ["codex"], refresh: () => 9 }), 9);
  assert.ok(existsSync(kit.previous));
  const record = JSON.parse(readFileSync(kit.journal, "utf8"));
  assert.deepEqual(record.tools, ["codex"]);
  assert.equal(record.version, "1.2.1");
  const before = kit.staged.length;
  const events: string[] = [];
  assert.equal(await kit.update({ tools: ["claude"], beforeApply: async () => { events.push("before"); },
    refresh: (tools) => { events.push(`refresh:${tools?.join(",")}`); return 0; } }), 0);
  assert.deepEqual(events, ["before", "refresh:codex"]);
  assert.equal(kit.staged.length, before);
  assert.equal(existsSync(kit.previous), false);
  assert.equal(existsSync(kit.journal), false);
});

test("a pending update for another release blocks a different reviewed target", async (t) => {
  const kit = archives(t);
  assert.equal(await kit.update({ refresh: () => 3 }), 3);
  await assert.rejects(kit.update({ target: "1.2.2" }), /Finish the pending Agentkit update before selecting another release/);
  assert.equal(await kit.update({ target: "1.2.1" }), 0);
});

test("a journal left by a finished update does not block the next reviewed release", async (t) => {
  // The 1.2.0 update finished, but its journal stayed behind. No backup means nothing is pending.
  const kit = archives(t);
  writeFileSync(kit.journal, JSON.stringify({ version: "1.2.0", before: "a".repeat(64), after: "b".repeat(64), installer: "c".repeat(64) }));
  assert.equal(await kit.update({ target: "1.2.1" }), 0);
  assert.equal(kit.version(), "1.2.1");
  assert.equal(existsSync(kit.journal), false);
});

test("a pending update refuses to continue over local edits to either copy", async (t) => {
  const kit = archives(t);
  assert.equal(await kit.update({ refresh: () => 3 }), 3);
  writeFileSync(join(kit.installed, "added.txt"), "local edit");
  await assert.rejects(kit.update(), /Pending Agentkit archive update was locally modified/);
  rmSync(join(kit.installed, "added.txt"));
  writeFileSync(join(kit.installed, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "1.2.0" }));
  await assert.rejects(kit.update(), /Pending Agentkit archive update was locally modified/);
});

test("an interrupted swap that left only the backup restores it and updates again", async (t) => {
  const kit = archives(t);
  assert.equal(await kit.update({ refresh: () => 3 }), 3);
  rmSync(kit.installed, { recursive: true });
  writeFileSync(join(kit.previous, "added.txt"), "edit");
  await assert.rejects(kit.update(), /backup was locally modified/);
  rmSync(join(kit.previous, "added.txt"));
  assert.equal(await kit.update(), 0);
  assert.equal(kit.version(), "1.2.1");
  assert.equal(existsSync(kit.previous), false);
  assert.equal(existsSync(kit.journal), false);
});

test("an existing backup that Agentkit did not journal is never replaced", async (t) => {
  const kit = archives(t);
  mkdirSync(kit.previous);
  await assert.rejects(kit.update(), /Refusing to replace existing archive backup/);
  rmSync(kit.previous, { recursive: true });
  assert.equal(await kit.update({ refresh: () => 3 }), 3);
  rmSync(kit.journal);
  await assert.rejects(kit.update(), /Refusing to replace existing archive backup/);
  rmSync(kit.previous, { recursive: true });
  writeFileSync(kit.journal, "x");
  // A leftover journal with no backup is dropped before a fresh update.
  writeFileSync(kit.journal, JSON.stringify({ version: "1.2.1", before: "a".repeat(64), after: "b".repeat(64), installer: "c".repeat(64) }));
  assert.equal(await kit.update(), 0);
  assert.equal(existsSync(kit.journal), false);
});

test("a backup that is not an archive is not trusted even with a journal", async (t) => {
  const kit = archives(t);
  assert.equal(await kit.update({ refresh: () => 3 }), 3);
  rmSync(join(kit.previous, ".agentkit-package"));
  await assert.rejects(kit.update(), /Refusing to replace existing archive backup/);
});

test("recovery records must be small, well formed and match the shape Agentkit writes", async (t) => {
  const kit = archives(t);
  const hash = "a".repeat(64);
  const good = { version: "1.2.1", before: hash, after: hash, installer: hash };
  const bad: [string, unknown][] = [
    ["not json", "{ nope"], ["array", []], ["no version", { ...good, version: undefined }], ["numeric before", { ...good, before: 5 }],
    ["short hash", { ...good, after: "abc" }], ["uppercase hash", { ...good, installer: "A".repeat(64) }],
    ["bad tools", { ...good, tools: ["bogus"] }], ["bad version text", { ...good, version: "x.y" }],
  ];
  for (const [what, value] of bad) {
    writeFileSync(kit.journal, typeof value === "string" ? value : JSON.stringify(value));
    await assert.rejects(kit.update(), /Invalid Agentkit archive recovery record/, what);
  }
  writeFileSync(kit.journal, JSON.stringify({ ...good, padding: "x".repeat(2000) }));
  await assert.rejects(kit.update(), /Invalid Agentkit archive recovery record/);
  rmSync(kit.journal);
  mkdirSync(kit.journal);
  await assert.rejects(kit.update(), /Invalid Agentkit archive recovery record/);
  // A well formed record that no backup backs up is simply discarded.
  rmSync(kit.journal, { recursive: true });
  writeFileSync(kit.journal, JSON.stringify({ ...good, tools: ["codex"] }));
  assert.equal(await kit.update(), 0);
});

test("local edits to the installed release stop the update before anything is downloaded for it", async (t) => {
  const kit = archives(t);
  writeFileSync(join(kit.installed, "mine.txt"), "mine");
  await assert.rejects(kit.update(), /locally modified\. Move your changes out/);
  assert.equal(readFileSync(join(kit.installed, "mine.txt"), "utf8"), "mine");
  assert.equal(existsSync(kit.journal), false);
  assert.deepEqual(readdirScratch(kit), []);
});

test("an unexpected entry in a release stops the update", { skip: process.platform === "win32" }, async (t) => {
  const kit = archives(t);
  symlinkSync("elsewhere", join(kit.releases, "1.2.1", "link"));
  await assert.rejects(kit.update(), /Unexpected files in Agentkit release archive/);
  rmSync(join(kit.releases, "1.2.1", "link"));
  symlinkSync("elsewhere", join(kit.releases, "1.2.0", "link"));
  await assert.rejects(kit.update(), /locally modified/);
  assert.equal(kit.version(), "1.2.0");
});

test("a release that identifies itself as another version is rejected", async (t) => {
  const kit = archives(t);
  writeFileSync(join(kit.releases, "1.2.1", ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "1.2.2" }));
  await assert.rejects(kit.update(), /version does not match the release/);
  assert.equal(kit.version(), "1.2.0");
});

test("a failed validation or beforeApply hook leaves the installation untouched", async (t) => {
  const kit = archives(t);
  await assert.rejects(kit.update({ validate: () => { throw new Error("installer check failed"); } }), /installer check failed/);
  await assert.rejects(kit.update({ beforeApply: async () => { throw new Error("service stop failed"); } }), /service stop failed/);
  assert.equal(kit.version(), "1.2.0");
  assert.equal(existsSync(kit.journal), false);
  assert.equal(existsSync(kit.previous), false);
  assert.deepEqual(readdirScratch(kit), []);
});

test("the installation changing during preparation aborts the swap and keeps the journal for diagnosis", async (t) => {
  const kit = archives(t);
  await assert.rejects(kit.update({ beforeApply: async () => { writeFileSync(join(kit.installed, "late.txt"), "late"); } }),
    /changed while preparing the update/);
  assert.equal(kit.version(), "1.2.0");
  assert.equal(readFileSync(join(kit.installed, "late.txt"), "utf8"), "late");
  assert.equal(existsSync(kit.previous), false);
  rmSync(kit.journal);
  mkdirSync(kit.previous);
  await assert.rejects(kit.update(), /Refusing to replace existing archive backup/);
});

test("a journal that appears while the update is prepared is never overwritten", async (t) => {
  const kit = archives(t);
  await assert.rejects(kit.update({ beforeApply: async () => { writeFileSync(kit.journal, "someone else"); } }),
    /recovery record already exists/);
  assert.equal(readFileSync(kit.journal, "utf8"), "someone else");
  assert.equal(kit.version(), "1.2.0");
});

test("Windows skips the permission copy and ignores owner modes when hashing", async (t) => {
  const kit = archives(t);
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...original, value: "win32" });
  t.after(() => Object.defineProperty(process, "platform", original));
  assert.equal(await kit.update(), 0);
  assert.equal(kit.version(), "1.2.1");
});

test("a failure to publish the new release restores the old one and reports the cause", async (t) => {
  const kit = archives(t);
  failFs(t, "renameSync", (path) => path.endsWith(join("next", "agentkit")));
  await assert.rejects(kit.update(), /previous release was restored: .*renameSync refused/);
  assert.equal(kit.version(), "1.2.0");
  assert.equal(existsSync(kit.previous), false);
  assert.equal(existsSync(kit.journal), false);
});

test("a failed restore after a failed publication keeps every recovery artifact and reports both failures", async (t) => {
  const kit = archives(t);
  failFs(t, "renameSync", (path) => path.endsWith(join("next", "agentkit")) || path === kit.previous);
  await assert.rejects(kit.update(), (error: unknown) => error instanceof AggregateError && /rollback was incomplete/.test(error.message)
    && error.errors.length === 2);
  assert.ok(existsSync(kit.previous));
  assert.ok(existsSync(kit.journal));
});

test("a journal that cannot be removed after a failed publication is reported with its cause", async (t) => {
  const kit = archives(t);
  failFs(t, "renameSync", (path) => path.endsWith(join("next", "agentkit")));
  failFs(t, "rmSync", (path) => path === kit.journal);
  await assert.rejects(kit.update(), (error: unknown) => error instanceof AggregateError && /rollback was incomplete/.test(error.message));
  assert.equal(kit.version(), "1.2.0");
});

test("a backup edited after the swap is kept and named", async (t) => {
  const kit = archives(t);
  await assert.rejects(kit.update({ afterRefresh: async () => { writeFileSync(join(kit.previous, "edited.txt"), "x"); } }),
    /locally modified backup remains at/);
  assert.ok(existsSync(kit.previous));
  assert.ok(existsSync(kit.journal));
});

test("a journal that cannot be removed puts the backup back; a backup that cannot be put back is reported too", async (t) => {
  const kit = archives(t);
  failFs(t, "rmSync", (path) => path === kit.journal);
  await assert.rejects(kit.update(), /journal removal refused|rmSync refused/);
  assert.ok(existsSync(kit.previous));
  assert.ok(existsSync(kit.journal));
});

test("a journal and a backup that both cannot be restored raise one combined error", async (t) => {
  const kit = archives(t);
  failFs(t, "rmSync", (path) => path === kit.journal);
  const real = fs.renameSync;
  let armed = false;
  const stub = t.mock.method(fs, "renameSync", ((from: string, to: string) => {
    if (from.includes(".agentkit-cleanup-") && armed) throw Object.assign(new Error("restore refused"), { code: "EACCES" });
    if (to.includes(".agentkit-cleanup-")) armed = true;
    return real(from, to);
  }) as never);
  syncBuiltinESMExports();
  t.after(() => { stub.mock.restore(); syncBuiltinESMExports(); });
  await assert.rejects(kit.update(), (error: unknown) => error instanceof AggregateError && /Could not remove the archive recovery journal or restore its backup/.test(error.message));
});

test("a scratch cleanup failure is reported on its own after a successful update", async (t) => {
  const kit = archives(t);
  failFs(t, "rmSync", (path) => path.includes(".agentkit-update-"));
  await assert.rejects(kit.update(), (error: unknown) => error instanceof Error && !(error instanceof AggregateError)
    && /Could not remove Agentkit archive update scratch directory/.test(error.message));
});

test("a scratch cleanup failure is reported next to the update failure", async (t) => {
  const kit = archives(t);
  failFs(t, "rmSync", (path) => path.includes(".agentkit-update-"));
  await assert.rejects(kit.update({ validate: () => { throw new Error("validation failed"); } }),
    (error: unknown) => error instanceof AggregateError && /Could not remove Agentkit archive update scratch directory/.test(error.message)
      && error.errors.some((entry) => /validation failed/.test(String(entry))));
});

test("a release whose files are too large to verify is treated as unexpected content", async (t) => {
  const kit = archives(t);
  const huge = join(kit.releases, "1.2.1", "huge.bin");
  writeFileSync(huge, "");
  fs.truncateSync(huge, 129 * 1024 * 1024);
  await assert.rejects(kit.update(), /Unexpected files in Agentkit release archive/);
  assert.equal(kit.version(), "1.2.0");
});

test("a failed publication that raises a non-Error is still reported with its text", async (t) => {
  const kit = archives(t);
  failFs(t, "renameSync", (path) => path.endsWith(join("next", "agentkit")), "plain publication failure");
  await assert.rejects(kit.update(), /previous release was restored: plain publication failure/);
});

test("the official release source is used when none is injected", async (t) => {
  const kit = archives(t);
  const asset = { name: "agentkit.tar.gz", state: "uploaded", size: 42, digest: "sha256:" + "a".repeat(64) };
  const latest = t.mock.method(globalThis, "fetch", async () => Response.json({
    tag_name: "v1.2.0", immutable: true, draft: false, prerelease: false, assets: [asset],
  }));
  assert.equal(await updateArchive(kit.installed, kit.state, { validate: () => {}, refresh: () => 0 }), 0);
  assert.equal(latest.mock.callCount(), 1);
  assert.equal(kit.version(), "1.2.0");
});

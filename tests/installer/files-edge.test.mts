import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import type { PathLike, RmOptions } from "node:fs";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test, type TestContext } from "node:test";
import {
  filterHookGroups, InstallerFiles, InvalidJsonContentError, isLink, ManagedTargetConflict, present, readJson, readTargetSource,
  readText, ReportableError, resolved, skills, within,
} from "../../src/installer/files.mts";

const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");

function fixture(t: TestContext, dryRun = false) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agentkit files edge ")));
  t.after(() => {
    mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(home, { recursive: true, force: true });
  });
  const writer = new InstallerFiles(home, join(home, "repo"), join(home, "state"), join(home, "data"), dryRun);
  const source = join(home, "repo", "source");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "# Source\n");
  const log = mock.method(console, "log", () => {});
  return { home, writer, source, log };
}

test("JSON and text readers report missing files, damaged JSON and wrong shapes", { skip: process.platform === "win32" && "relies on POSIX file modes to make a file unreadable" }, (t) => {
  const { home } = fixture(t);
  assert.deepEqual(readJson(join(home, "missing.json")), {});
  writeFileSync(join(home, "ok.json"), '{"a":1}');
  assert.deepEqual(readJson(join(home, "ok.json")), { a: 1 });
  writeFileSync(join(home, "bad.json"), "{nope");
  assert.throws(() => readJson(join(home, "bad.json")), (error: unknown) =>
    error instanceof InvalidJsonContentError && error.name === "InvalidJsonContentError" && error.cause instanceof SyntaxError && error.message.includes("bad.json"));
  writeFileSync(join(home, "list.json"), "[1]");
  assert.throws(() => readJson(join(home, "list.json")), (error: unknown) => error instanceof InvalidJsonContentError && error.cause instanceof TypeError);
  // A folder is not "missing": the real failure is reported.
  assert.throws(() => readJson(home), (error: NodeJS.ErrnoException) => error.code === "EISDIR");
  assert.throws(() => readJson(join(home, "ok.json", "inside")), (error: NodeJS.ErrnoException) => error.code === "ENOTDIR");
  writeFileSync(join(home, "crlf.txt"), "a\r\nb\rc\n");
  assert.equal(readText(join(home, "crlf.txt")), "a\nb\nc\n");
});

test("path helpers tell links, missing paths and containment apart", (t) => {
  const { home } = fixture(t);
  const link = join(home, "link");
  symlinkSync(home, link, "dir");
  assert.equal(isLink(link), true);
  assert.equal(isLink(home), false);
  assert.equal(isLink(join(home, "nothing")), false);
  assert.equal(present(link), true);
  assert.equal(present(join(home, "nothing")), false);
  assert.equal(resolved(link), realpathSync(home));
  assert.equal(resolved(join(home, "nothing")), join(home, "nothing"));
  assert.equal(within(join(home, "a"), home), true);
  assert.equal(within(home, home), true);
  assert.equal(within(join(home, ".."), home), false);
  assert.equal(within(tmpdir(), join(home, "a")), false);
  assert.deepEqual(skills(join(home, "nothing")), {});
  mkdirSync(join(home, "skills", "b"), { recursive: true });
  mkdirSync(join(home, "skills", "a"), { recursive: true });
  mkdirSync(join(home, "skills", "empty"));
  writeFileSync(join(home, "skills", "a", "SKILL.md"), "x");
  writeFileSync(join(home, "skills", "b", "SKILL.md"), "x");
  writeFileSync(join(home, "skills", "loose.txt"), "x");
  assert.deepEqual(Object.keys(skills(join(home, "skills"))), ["a", "b"]);
  assert.deepEqual(skills(join(home, "skills", "loose.txt")), {});
});

test("hook groups keep unrelated entries and drop groups that become empty", () => {
  const mine = { command: "mine" };
  const other = { command: "other" };
  const remove = (hook: unknown) => hook === mine;
  assert.deepEqual(filterHookGroups(["text", null, { matcher: "x" }, { hooks: "no" }], remove), ["text", null, { matcher: "x" }, { hooks: "no" }]);
  const untouched = { hooks: [other] };
  assert.deepEqual(filterHookGroups([untouched, { hooks: [mine] }, { name: "g", hooks: [mine, other] }], remove),
    [untouched, { name: "g", hooks: [other] }]);
  assert.ok(new ManagedTargetConflict("/x") instanceof ReportableError);
  assert.match(new ManagedTargetConflict("/x").message, /Refusing to replace existing content: \/x/);
});

test("installer state files have fixed names and are not written on a dry run", (t) => {
  const { writer, home } = fixture(t);
  writer.writeStateJson("delivery.json", { a: 1 });
  assert.deepEqual(readJson(join(home, "state", "delivery.json")), { a: 1 });
  for (const name of ["../x.json", "Upper.json", "a.json\n", "a.txt", "1a.json", "a/b.json", ""]) {
    assert.throws(() => writer.writeStateJson(name, {}), /Invalid installer state file/);
  }
  const dry = new InstallerFiles(home, home, join(home, "dry-state"), join(home, "data"), true);
  dry.writeStateJson("delivery.json", {});
  dry.writeStateJson("not valid", {});
  assert.equal(existsSync(join(home, "dry-state")), false);
});

test("writes refuse links and non-files, skip unchanged content and name what they change", (t) => {
  const { writer, home, log } = fixture(t);
  const target = join(home, "config.json");
  writer.writeJson(target, { a: 1 });
  assert.equal(log.mock.calls.length, 1);
  writer.writeJson(target, { a: 1 });
  writer.writeText(target, `${JSON.stringify({ a: 1 }, null, 2)}\n`);
  assert.equal(log.mock.calls.length, 1);
  // A native file is never replaced through a link.
  const link = join(home, "linked.json");
  symlinkSync(target, link);
  assert.throws(() => writer.writeText(link, "x"), /Refusing to rewrite symlinked native configuration/);
  assert.throws(() => writer.writeJson(link, { a: 1 }, home), /symlinked native configuration/);
  const state = join(home, "state");
  mkdirSync(state, { recursive: true });
  symlinkSync(target, join(state, "link.json"));
  assert.throws(() => writer.writeStateJson("link.json", {}), /symlinked installer state/);
  mkdirSync(join(state, "dir.json"));
  assert.throws(() => writer.writeStateJson("dir.json", {}), /Expected a regular installer state file/);
  mkdirSync(join(home, "folder.txt"));
  assert.throws(() => writer.writeText(join(home, "folder.txt"), "x"), /Expected a regular native configuration file/);
});

test("native files outside the home are only written below a configured root with a root-scoped backup", (t) => {
  const { writer, home } = fixture(t);
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "agentkit outside ")));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const target = join(outside, "settings.json");
  writeFileSync(target, "before\n");
  assert.throws(() => writer.writeText(target, "after\n"), /Cannot back up native configuration outside the home/);
  assert.throws(() => writer.writeText(target, "after\n", join(home, "elsewhere")), /outside its configured root/);
  writer.writeText(target, "after\n", outside);
  assert.equal(readFileSync(target, "utf8"), "after\n");
  const backups = readdirSync(writer.backup, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith("settings.json"));
  assert.equal(backups.length, 1);
  assert.match(backups[0]!, /^external/);
  assert.equal(readFileSync(join(writer.backup, backups[0]!), "utf8"), "before\n");
  // A file created inside the home is backed up under its home-relative name.
  writeFileSync(join(home, "inside.txt"), "one");
  writer.writeText(join(home, "inside.txt"), "two");
  assert.equal(readFileSync(join(writer.backup, "inside.txt"), "utf8"), "one");
  // The first backup is kept when a file changes twice in one run.
  writer.writeText(join(home, "inside.txt"), "three");
  assert.equal(readFileSync(join(writer.backup, "inside.txt"), "utf8"), "one");
  assert.equal(readFileSync(join(home, "inside.txt"), "utf8"), "three");
});

test("a dry run reports changes without making them", (t) => {
  const { writer, home, source, log } = fixture(t, true);
  const target = join(home, "dry.txt");
  writeFileSync(target, "old");
  writer.writeText(target, "new");
  assert.equal(readFileSync(target, "utf8"), "old");
  assert.deepEqual(log.mock.calls.map((call) => call.arguments[0]), [`Update ${target}`]);
  writer.removeFile(target);
  assert.ok(existsSync(target));
  writer.syncManagedTarget(join(home, "skills", "s"), source);
  assert.equal(existsSync(join(home, "skills")), false);
  const real = new InstallerFiles(home, join(home, "repo"), join(home, "state"), join(home, "data"));
  real.syncManagedTarget(join(home, "skills", "s"), source);
  writer.removeOwned(join(home, "skills", "s"));
  assert.ok(isLink(join(home, "skills", "s")));
  writer.removeOwned(join(home, "skills", "nothing"));
});

test("files are removed on request and only owned links and copies are removed as managed targets", (t) => {
  const { writer, home, source } = fixture(t);
  const file = join(home, "gone.txt");
  writeFileSync(file, "x");
  writer.removeFile(file, home);
  assert.equal(existsSync(file), false);
  assert.throws(() => writer.removeFile(file, join(home, "elsewhere")), /outside its configured root/);
  assert.throws(() => writer.removeFile(file), /ENOENT/);

  const linked = join(home, "skills", "linked");
  const copied = join(home, "skills", "copied");
  const foreign = join(home, "skills", "foreign");
  writer.syncManagedTarget(linked, source);
  writer.syncManagedTarget(copied, source, "copy");
  mkdirSync(foreign);
  writeFileSync(join(foreign, "note.txt"), "mine");
  assert.equal(isLink(linked), true);
  assert.equal(isLink(copied), false);
  assert.equal(readTargetSource(copied), realpathSync(source));
  assert.equal(readTargetSource(foreign), undefined);
  assert.equal(writer.owned(linked), true);
  assert.equal(writer.owned(copied), true);
  assert.equal(writer.owned(foreign), false);
  assert.equal(writer.owned(join(home, "skills", "nothing")), false);
  for (const target of [linked, copied, foreign]) writer.removeOwned(target);
  assert.deepEqual(readdirSync(join(home, "skills")), ["foreign"]);
  assert.equal(readFileSync(join(foreign, "note.txt"), "utf8"), "mine");
});

test("managed targets are replaced in place, refreshed only when needed and never over foreign content", (t) => {
  const { writer, home, source, log } = fixture(t);
  const target = join(home, "skills", "s");
  writer.syncManagedTarget(target, source);
  const afterFirst = log.mock.calls.length;
  writer.syncManagedTarget(target, source);
  assert.equal(log.mock.calls.length, afterFirst);
  const other = join(home, "repo", "other");
  mkdirSync(other, { recursive: true });
  writer.syncManagedTarget(target, other);
  assert.equal(readTargetSource(target), realpathSync(other));
  writer.syncManagedTarget(target, other, "copy");
  assert.equal(isLink(target), false);
  writer.syncManagedTarget(target, other, "copy");
  assert.equal(log.mock.calls.some((call) => String(call.arguments[0]).startsWith("Copy ")), true);
  rmSync(target, { recursive: true });
  mkdirSync(target);
  assert.throws(() => writer.syncManagedTarget(target, source), ManagedTargetConflict);
  assert.throws(() => writer.syncManagedTargets(join(home, "skills"), { s: source }), ManagedTargetConflict);
  writer.removeFile(join(home, "repo", "source", "SKILL.md"), home);
});

test("publishing a managed target restores the previous content when the replacement fails", (t) => {
  const { writer, home, source } = fixture(t);
  const target = join(home, "skills", "s");
  writer.syncManagedTarget(target, source, "copy");
  const original = fs.renameSync;
  const publishFailure = new Error("publish denied");
  let renames = 0;
  mock.method(fs, "renameSync", (from: PathLike, to: PathLike) => {
    if (++renames === 2) throw publishFailure;
    return original(from, to);
  });
  syncBuiltinESMExports();
  assert.throws(() => writer.syncManagedTarget(target, source, "copy"), (error: unknown) => error === publishFailure);
  assert.equal(readFileSync(join(target, "SKILL.md"), "utf8"), "# Source\n");
  assert.equal(readTargetSource(target), realpathSync(source));

  // When the previous content cannot be restored either, the backup stays and both failures are reported.
  renames = 0;
  const restoreFailure = new Error("restore denied");
  mock.restoreAll();
  mock.method(fs, "renameSync", (from: PathLike, to: PathLike) => {
    renames++;
    if (renames === 2) throw publishFailure;
    if (renames === 3) throw restoreFailure;
    return original(from, to);
  });
  syncBuiltinESMExports();
  assert.throws(() => writer.syncManagedTarget(target, source, "copy"), (error: unknown) =>
    error instanceof AggregateError && error.errors[0] === publishFailure && error.errors[1] === restoreFailure &&
    /The backup remains at/.test(error.message));
  const staging = readdirSync(join(home, "skills")).filter((name) => name.startsWith(".agentkit-"));
  assert.equal(staging.length, 1);
  assert.ok(existsSync(join(home, "skills", staging[0]!, "previous")));
});

test("staging cleanup failures are reported with the failure they follow", (t) => {
  const { writer, home, source } = fixture(t);
  const originalRemove = fs.rmSync;
  const cleanupFailure = new Error("cleanup denied");
  const failStaging = () => mock.method(fs, "rmSync", (path: PathLike, options?: RmOptions) => {
    if (String(path).includes(".agentkit-")) throw cleanupFailure;
    return originalRemove(path, options);
  });
  const target = join(home, "skills", "s");
  failStaging();
  syncBuiltinESMExports();
  // Publishing worked but the staging folder stays behind.
  assert.throws(() => writer.syncManagedTarget(target, source), (error: Error) =>
    /Could not clean staging directory .* after publishing/.test(error.message) && error.cause === cleanupFailure);
  assert.throws(() => writer.writeText(join(home, "a.txt"), "x"), (error: Error) =>
    /Could not clean staging directory .* after publishing/.test(error.message) && error.cause === cleanupFailure);
  // Both the operation and the cleanup failed.
  const failure = new Error("link denied");
  mock.method(fs, "symlinkSync", () => { throw Object.assign(failure, { code: "EIO" }); });
  syncBuiltinESMExports();
  assert.throws(() => writer.syncManagedTarget(join(home, "skills", "t"), source), (error: unknown) =>
    error instanceof AggregateError && error.errors[0] === failure && error.errors[1] === cleanupFailure &&
    /Could not publish .* or clean staging directory/.test(error.message));
  // A failed write with a working cleanup reports the write failure alone.
  mock.restoreAll();
  syncBuiltinESMExports();
  for (const name of readdirSync(home).filter((entry) => entry.startsWith(".agentkit-"))) rmSync(join(home, name), { recursive: true, force: true });
  const writeFailure = new Error("rename denied");
  mock.method(fs, "renameSync", () => { throw writeFailure; });
  syncBuiltinESMExports();
  assert.throws(() => writer.writeText(join(home, "b.txt"), "x"), (error: unknown) => error === writeFailure);
  assert.equal(readdirSync(home).some((name) => name.startsWith(".agentkit-")), false);
});

test("a managed target that appears while it is being published is never replaced", (t) => {
  const { writer, home, source } = fixture(t);
  const target = join(home, "skills", "s");
  const original = fs.symlinkSync;
  mock.method(fs, "symlinkSync", (from: PathLike, to: PathLike, type?: string) => {
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, "mine.txt"), "mine");
    return original(from, to, type as never);
  });
  syncBuiltinESMExports();
  assert.throws(() => writer.syncManagedTarget(target, source), ManagedTargetConflict);
  assert.equal(readFileSync(join(target, "mine.txt"), "utf8"), "mine");
});

test("Windows links skills as junctions", (t) => {
  const { writer, home, source } = fixture(t);
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  Object.defineProperty(process, "platform", { value: "win32", configurable: true });
  const original = fs.symlinkSync;
  const types: unknown[] = [];
  mock.method(fs, "symlinkSync", (target: PathLike, path: PathLike, type?: string) => {
    types.push(type);
    return original(target, path, "dir");
  });
  syncBuiltinESMExports();
  writer.syncManagedTarget(join(home, "skills", "s"), source);
  assert.deepEqual(types, ["junction"]);
});

test("a path with no existing ancestor cannot be resolved", { skip: process.platform === "win32" && "relies on POSIX roots; every Windows path has a drive" }, (t) => {
  const { writer } = fixture(t);
  const original = fs.lstatSync;
  mock.method(fs, "lstatSync", (path: PathLike, options?: unknown) => (String(path) === "/" ? undefined : original(path, options as never)));
  syncBuiltinESMExports();
  assert.throws(() => writer.validateNativeParent("/missing-agentkit-root/x/y", "/missing-agentkit-root"), /Cannot resolve path/);
  assert.ok(lstatSync);
});

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { createHash } from "node:crypto";
import {
  hasApprovedInbox, isApproved, publish, safePathOn, safeVaultPath, takeSnapshot, withVaultLock, type Publication,
} from "../../features/obsidian/scripts/vault-publication.mts";

const LOG = "90 System/log.md";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** A live vault, the snapshot taken from it, and the working copy a dream edits. */
function scene(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), "agentkit publication "));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "live");
  const baseline = join(base, "baseline");
  const work = join(base, "work");
  mkdirSync(root);
  const put = (folder: string, file: string, text: string) => {
    const path = join(folder, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const read = (folder: string, file: string) => readFileSync(join(folder, file), "utf8");
  const publication: Publication = { root, id: "run1", groups: [], completed: [] };
  const saved: string[][] = [];
  const save = () => { saved.push([...publication.completed]); };
  return {
    base, root, baseline, work, publication, saved,
    live: (file: string, text: string) => put(root, file, text),
    dream: (file: string, text: string) => put(work, file, text),
    read, snapshot: () => takeSnapshot(root, baseline, work),
    publish: (onSave: () => void = save) => publish(publication, baseline, work, onSave),
  };
}

test("only plain relative vault paths are safe, and Windows also rejects separators and colons", () => {
  for (const good of ["a.md", "a/b.md", "10 Notes/x y.md"]) assert.equal(safeVaultPath(good), true, good);
  for (const bad of [7, null, "", "/abs", "a//b", "./a", "a/../b", "a/.", ".git/config", "a/.git", ".agentkit-dream-x/y", "a\0b"]) {
    assert.equal(safeVaultPath(bad), false, String(bad));
  }
  assert.equal(safePathOn("a\\b", "linux"), true);
  assert.equal(safePathOn("a\\b", "win32"), false);
  assert.equal(safePathOn("c:name", "win32"), false);
  assert.equal(safePathOn("fine/name", "win32"), true);
});

test("approval needs a direct inbox note with approved set to true", (t) => {
  const { root, live } = scene(t);
  assert.equal(hasApprovedInbox(root), false);
  live("00 Inbox/Yes.md", "---\napproved: true\n---\n");
  live("00 Inbox/No.md", "---\napproved: false\n---\n");
  live("00 Inbox/nested/Deep.md", "---\napproved: true\n---\n");
  live("00 Inbox/note.txt", "---\napproved: true\n---\n");
  assert.equal(isApproved(root, "00 Inbox/Yes.md"), true);
  for (const path of ["00 Inbox/No.md", "00 Inbox/nested/Deep.md", "00 Inbox/note.txt", "00 Inbox/Absent.md", "10 Notes/Yes.md", "00 Inbox"]) {
    assert.equal(isApproved(root, path), false, path);
  }
  assert.equal(hasApprovedInbox(root), true);
  rmSync(join(root, "00 Inbox/Yes.md"));
  assert.equal(hasApprovedInbox(root), false);
  const odd = scene(t);
  odd.live("00 Inbox", "a file, not a folder");
  assert.equal(hasApprovedInbox(odd.root), false);
});

test("the vault lock runs one action at a time and reports other failures unchanged", (t) => {
  const { base } = scene(t);
  const state = join(base, "state", "deeper");
  assert.equal(withVaultLock(state, () => "done"), "done");
  const other = new DatabaseSync(join(state, "dream-lock.sqlite"));
  other.exec("BEGIN IMMEDIATE");
  try {
    assert.throws(() => withVaultLock(state, () => "never"), /Another vault dream command is running\./);
  } finally {
    other.close();
  }
  assert.equal(withVaultLock(state, () => "again"), "again");
  const damaged = join(base, "damaged");
  mkdirSync(damaged);
  writeFileSync(join(damaged, "dream-lock.sqlite"), "this is not a database file, only text padding".repeat(20));
  assert.throws(() => withVaultLock(damaged, () => "never"), (error: Error) => !/Another vault dream/.test(error.message));
  assert.throws(() => withVaultLock(state, () => { throw new Error("action failed"); }), /action failed/);
});

test("a snapshot copies notes but leaves out Git data, recovery folders and links", (t) => {
  const { root, live, baseline, work, read, snapshot } = scene(t);
  live("10 Notes/A.md", "a");
  live(".git/config", "private");
  live(".agentkit-dream-old/x.previous", "private");
  symlinkSync(join(root, "10 Notes/A.md"), join(root, "link.md"));
  snapshot();
  for (const folder of [baseline, work]) {
    assert.equal(read(folder, "10 Notes/A.md"), "a");
    assert.deepEqual(readdirSync(folder).sort(), ["10 Notes"]);
  }
});

test("a dream's new, changed and deleted files are published, and the log is appended once", (t) => {
  const s = scene(t);
  s.live("keep.md", "keep");
  s.live("change.md", "before");
  s.live("delete.md", "bye");
  s.live(LOG, "old\n");
  s.snapshot();
  s.dream("change.md", "after");
  s.dream("deep/er/new.md", "new");
  rmSync(join(s.work, "delete.md"));
  s.dream(LOG, "old\n\n## Run\n");
  s.dream(".git/ignored", "x");
  s.publish();
  assert.equal(s.read(s.root, "keep.md"), "keep");
  assert.equal(s.read(s.root, "change.md"), "after");
  assert.equal(s.read(s.root, "deep/er/new.md"), "new");
  assert.ok(!existsSync(join(s.root, "delete.md")));
  assert.ok(!existsSync(join(s.root, ".git")));
  assert.equal(s.read(s.root, LOG), "old\n\n## Run\n<!-- agentkit dream run1 -->\n");
  assert.ok(!existsSync(join(s.root, ".agentkit-dream-run1")));
  assert.deepEqual(s.publication.completed.sort(), [LOG, "change.md", "deep/er/new.md", "delete.md"].sort());
  assert.equal(s.saved.length, 4);
  s.publish();
  assert.equal(s.read(s.root, LOG).match(/agentkit dream run1/g)?.length, 1);
});

test("the log gets the right spacing whatever the live log ends with", (t) => {
  const cases: [string, string][] = [["", "## A\n"], ["x\n\n", "x\n\n## A\n"], ["x\n", "x\n\n## A\n"], ["x", "x\n\n## A\n"]];
  for (const [index, [live, expected]] of cases.entries()) {
    const s = scene(t);
    s.publication.id = `spacing${index}`;
    s.snapshot();
    s.dream(LOG, "## A\n");
    s.live(LOG, live);
    s.publish();
    assert.equal(s.read(s.root, LOG), `${expected}<!-- agentkit dream spacing${index} -->\n`);
  }
});

test("a log that does not extend the old log is refused, and a first log is created", (t) => {
  const s = scene(t);
  s.live(LOG, "history\n");
  s.snapshot();
  s.dream(LOG, "rewritten\n");
  assert.throws(() => s.publish(), /only append to 90 System\/log\.md/);
  const fresh = scene(t);
  fresh.snapshot();
  fresh.dream(LOG, "# Log\n");
  fresh.publish();
  assert.equal(fresh.read(fresh.root, LOG), "# Log\n<!-- agentkit dream run1 -->\n");
});

test("a file the owner changed during the dream stays, other files still publish, and the failure is reported", (t) => {
  const s = scene(t);
  s.live("mine.md", "base");
  s.live("other.md", "base");
  s.live("gone.md", "base");
  s.snapshot();
  s.dream("mine.md", "dream");
  s.dream("other.md", "dream");
  s.dream("added.md", "dream");
  rmSync(join(s.work, "gone.md"));
  s.live("mine.md", "owner");
  s.live("gone.md", "owner");
  s.live("added.md", "owner made one too");
  assert.throws(() => s.publish(), (error: Error) =>
    /Vault file changed during the dream: mine\.md/.test(error.message) &&
    /gone\.md/.test(error.message) && /added\.md/.test(error.message));
  assert.equal(s.read(s.root, "mine.md"), "owner");
  assert.equal(s.read(s.root, "other.md"), "dream");
  assert.equal(s.read(s.root, "gone.md"), "owner");
  assert.deepEqual(s.publication.completed, ["other.md"]);
  assert.ok(existsSync(join(s.root, ".agentkit-dream-run1")), "the recovery folder stays for the retry");
});

test("a file already holding the dream's text counts as published", (t) => {
  const s = scene(t);
  s.live("same.md", "base");
  s.snapshot();
  s.dream("same.md", "dream");
  s.live("same.md", "dream");
  s.publish();
  assert.equal(s.read(s.root, "same.md"), "dream");
});

test("a dream that makes a link or other special file is refused", (t) => {
  if (process.platform === "win32") return;
  const s = scene(t);
  s.snapshot();
  symlinkSync(join(s.root), join(s.work, "loop.md"));
  assert.throws(() => s.publish(), /unsupported vault file: loop\.md/);
});

test("a path whose parent or target is not the expected kind is refused", (t) => {
  const s = scene(t);
  s.snapshot();
  s.dream("dir/file.md", "new");
  s.dream("plain/leaf.md", "new");
  s.dream("folder.md", "new");
  s.live("dir", "a file where the dream expects a folder");
  mkdirSync(join(s.root, "folder.md"));
  assert.throws(() => s.publish(), (error: Error) =>
    /Vault path changed during the dream: dir\/file\.md/.test(error.message) &&
    /Vault path changed during the dream: folder\.md/.test(error.message));
  assert.equal(s.read(s.root, "plain/leaf.md"), "new");
});

test("the recovery folder must be a real folder and must be empty to finish", (t) => {
  const s = scene(t);
  s.snapshot();
  s.dream("a.md", "a");
  if (process.platform !== "win32") {
    mkdirSync(join(s.base, "elsewhere"));
    symlinkSync(join(s.base, "elsewhere"), join(s.root, ".agentkit-dream-run1"));
    assert.throws(() => s.publish(), /Expected a real vault publication directory/);
    rmSync(join(s.root, ".agentkit-dream-run1"));
  }
  s.publish();
  const leftover = scene(t);
  leftover.snapshot();
  leftover.dream("a.md", "a");
  leftover.live(".agentkit-dream-run1/unrelated.txt", "keep me");
  assert.throws(() => leftover.publish(), /Review and move the remaining vault recovery files/);
  assert.equal(leftover.read(leftover.root, ".agentkit-dream-run1/unrelated.txt"), "keep me");
});

test("a recovery folder that is a file blocks finishing", (t) => {
  const s = scene(t);
  s.snapshot();
  s.live(".agentkit-dream-run1", "a file");
  assert.throws(() => s.publish(), /Review and move the remaining vault recovery files/);
});

test("output that changes between the check and the copy is refused", (t) => {
  const s = scene(t);
  s.live("a.md", "base");
  s.live("b.md", "base");
  s.snapshot();
  s.dream("a.md", "A");
  s.dream("b.md", "B");
  const sabotage = () => { writeFileSync(join(s.work, "b.md"), "changed after hashing"); writeFileSync(join(s.work, "a.md"), "changed after hashing"); };
  assert.throws(() => s.publish(sabotage), /Dream output changed during publication/);
  assert.equal(s.read(s.root, "a.md"), "A");
  assert.equal(s.read(s.root, "b.md"), "base");
});

test("a retry skips completed files, removes their leftovers and checks their recovery copies", (t) => {
  const s = scene(t);
  s.live("done.md", "base");
  s.live("todo.md", "base");
  s.snapshot();
  s.dream("done.md", "dream");
  s.dream("todo.md", "dream");
  s.live("done.md", "dream");
  s.publication.completed.push("done.md");
  const folder = join(s.root, ".agentkit-dream-run1");
  mkdirSync(folder);
  writeFileSync(join(folder, `${sha("done.md")}.previous`), "base");
  writeFileSync(join(folder, `${sha("done.md")}.next`), "staged");
  s.publish();
  assert.equal(s.read(s.root, "todo.md"), "dream");
  assert.ok(!existsSync(folder));
  const bad = scene(t);
  bad.live("done.md", "base");
  bad.snapshot();
  bad.dream("done.md", "dream");
  bad.publication.completed.push("done.md");
  mkdirSync(join(bad.root, ".agentkit-dream-run1"));
  writeFileSync(join(bad.root, ".agentkit-dream-run1", `${sha("done.md")}.previous`), "somebody else's text");
  assert.throws(() => bad.publish(), /Review the vault recovery file/);
});

const APPROVED = "---\nkind: proposal\napproved: true\n---\n";
const INBOX_A = "00 Inbox/A.md";
const INBOX_B = "00 Inbox/B.md";

/** A vault with approved proposals A and B that the dream consumes while it edits x, y and z. */
function approvals(t: TestContext, record?: unknown, groups: string[][] = []) {
  const s = scene(t);
  for (const name of [INBOX_A, INBOX_B]) s.live(name, APPROVED);
  for (const name of ["x.md", "y.md", "z.md"]) s.live(name, "base");
  s.snapshot();
  for (const name of [INBOX_A, INBOX_B]) rmSync(join(s.work, name));
  for (const name of ["x.md", "y.md", "z.md"]) s.dream(name, "dream");
  if (record !== undefined) s.dream(".agentkit-dream-approvals.json", typeof record === "string" ? record : JSON.stringify(record));
  s.publication.groups = groups;
  return s;
}

test("without a record every changed file belongs to the consumed approvals' group", (t) => {
  const s = approvals(t);
  s.publish();
  for (const name of ["x.md", "y.md", "z.md"]) assert.equal(s.read(s.root, name), "dream");
  assert.ok(!existsSync(join(s.root, INBOX_A)) && !existsSync(join(s.root, INBOX_B)));
});

test("a record ties each approval to its own files so unrelated edits publish alone", (t) => {
  const s = approvals(t, { [INBOX_A]: ["x.md"], [INBOX_B]: ["x.md", "y.md"] });
  s.live("x.md", "owner edit");
  assert.throws(() => s.publish(), /Vault file changed during the dream: x\.md/);
  assert.equal(s.read(s.root, "z.md"), "dream");
  assert.equal(s.read(s.root, "y.md"), "base");
  assert.ok(existsSync(join(s.root, INBOX_A)) && existsSync(join(s.root, INBOX_B)));
});

test("approval groups recorded earlier win over the file, and a record may omit an approval", (t) => {
  const earlier = approvals(t, { [INBOX_A]: ["y.md"], [INBOX_B]: ["z.md"] }, [[INBOX_A, "x.md"]]);
  earlier.publish();
  assert.equal(earlier.read(earlier.root, "x.md"), "dream");
  const partial = approvals(t, { [INBOX_A]: ["x.md"], elsewhere: ["y.md"] });
  partial.publish();
  assert.equal(partial.read(partial.root, "y.md"), "dream");
});

test("approval records that are not objects of safe path lists are refused", (t) => {
  const cases: [unknown, RegExp][] = [
    ["[1]", /Expected an object mapping approved proposals/],
    ["null", /Expected an object mapping approved proposals/],
    ["7", /Expected an object mapping approved proposals/],
    [{ [INBOX_A]: "x.md" }, /Invalid related paths for approved proposal: 00 Inbox\/A\.md/],
    [{ [INBOX_A]: ["../x.md"] }, /Invalid related paths/],
    [{ [INBOX_A]: [LOG] }, /Invalid related paths/],
    ["{not json", /JSON|Expected property name/],
  ];
  for (const [record, message] of cases) {
    const s = approvals(t, record);
    assert.throws(() => s.publish(), message, String(record));
    assert.equal(s.read(s.root, "x.md"), "base");
  }
});

test("an approval record that is a folder is refused", (t) => {
  const s = approvals(t);
  mkdirSync(join(s.work, ".agentkit-dream-approvals.json"));
  assert.throws(() => s.publish(), /Expected a regular dream approval record/);
});

test("files in one approval group publish writes first, approvals last, and stop at an owner edit", (t) => {
  const s = approvals(t);
  const order: string[] = [];
  s.publish(() => { order.push(s.publication.completed.at(-1) ?? ""); });
  assert.deepEqual(order.slice(0, 3).sort(), ["x.md", "y.md", "z.md"]);
  assert.deepEqual(order.slice(3).sort(), [INBOX_A, INBOX_B]);
});

test("a file edited by the owner mid-group stops that group before it is applied", (t) => {
  const s = approvals(t);
  let touched = false;
  const edit = () => {
    if (touched) return;
    touched = true;
    for (const name of ["x.md", "y.md", "z.md"]) if (!s.publication.completed.includes(name)) s.live(name, "owner mid-run");
  };
  assert.throws(() => s.publish(edit), /Vault file changed during the dream/);
  assert.ok(existsSync(join(s.root, INBOX_A)));
});

test("a failure while recording progress puts a deleted file back", (t) => {
  const s = scene(t);
  s.live("gone.md", "keep me");
  s.snapshot();
  rmSync(join(s.work, "gone.md"));
  assert.throws(() => s.publish(() => { throw new Error("state not saved"); }), /state not saved/);
  assert.equal(s.read(s.root, "gone.md"), "keep me");
  assert.ok(!existsSync(join(s.root, ".agentkit-dream-run1", `${sha("gone.md")}.previous`)));
});

test("recovery copies of an interrupted run are restored, kept, or discarded as the live file allows", (t) => {
  const prepare = (live: string | undefined, backup: string) => {
    const s = scene(t);
    s.live("n.md", "base");
    s.snapshot();
    s.dream("n.md", "dream");
    if (live === undefined) rmSync(join(s.root, "n.md")); else s.live("n.md", live);
    const folder = join(s.root, ".agentkit-dream-run1");
    mkdirSync(folder);
    const path = join(folder, `${sha("n.md")}.previous`);
    writeFileSync(path, backup);
    return { s, path };
  };
  const missing = prepare(undefined, "somebody's text");
  assert.throws(() => missing.s.publish(), /Vault file changed during the dream: n\.md/);
  assert.equal(missing.s.read(missing.s.root, "n.md"), "somebody's text");
  assert.ok(!existsSync(missing.path));
  const present = prepare("different live", "somebody's text");
  assert.throws(() => present.s.publish(), /Vault file changed during the dream: n\.md/);
  assert.equal(present.s.read(present.s.root, "n.md"), "different live");
  assert.ok(existsSync(present.path));
  const same = prepare("somebody's text", "somebody's text");
  assert.throws(() => same.s.publish(), /Vault file changed during the dream: n\.md/);
  assert.ok(!existsSync(same.path));
});

test("a recovery path that is not a regular file is refused", (t) => {
  const s = scene(t);
  s.live("n.md", "base");
  s.snapshot();
  s.dream("n.md", "dream");
  const folder = join(s.root, ".agentkit-dream-run1");
  mkdirSync(join(folder, `${sha("n.md")}.previous`), { recursive: true });
  assert.throws(() => s.publish(), /Expected a regular file/);
});

test("a record may name files the dream did not change", (t) => {
  const s = approvals(t, { [INBOX_A]: ["untouched.md"], [INBOX_B]: ["x.md"] });
  s.publish();
  assert.equal(s.read(s.root, "x.md"), "dream");
  assert.ok(!existsSync(join(s.root, "untouched.md")));
});

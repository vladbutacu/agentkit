import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { ARCHIVE, INBOX, NOTES, properties } from "../../features/obsidian/scripts/vault.mjs";
import { applyApproved, archive, candidates } from "../../features/obsidian/scripts/vault-prune.mjs";

const today = new Date(2026, 10, 18);

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit vault prune "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (name: string, text: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const note = (name: string, updated: string, body = "Text.\n", folder = NOTES) =>
    write(join(folder, `${name}.md`), `---\ndescription: d\nupdated: ${updated}\n---\n${body}`);
  const proposal = (name: string, target: string, approved = true, action = "archive") =>
    write(join(INBOX, `${name}.md`), `---\ndescription: Superseded\nkind: proposal\naction: ${action}\ntarget: "[[${target}]]"\napproved: ${approved}\n---\n`);
  return { root, write, note, proposal };
}

test("older notes appear with age and orphan status, and reviewed, fresh, inbox and archived notes are excluded", (t) => {
  const { root, note, write } = fixture(t);
  note("Linked", "2026-01-01");
  note("Lonely", "2026-01-01");
  note("Hub", "2026-11-01", "See [[Linked]] and [[Linked#part|alias]].");
  note("Draft", "2026-01-01", undefined, INBOX);
  note("Retired", "2026-01-01", undefined, ARCHIVE);
  note("Checked", "2026-01-01\nreviewed: 2026-11-10");
  const bare = write(join(NOTES, "Bare.md"), "No frontmatter.\n");
  utimesSync(bare, today, today);
  const found = candidates(root, today);
  assert.deepEqual(found.map(({ note, orphan, age_days }) => ({ note, orphan, age_days })), [
    { note: "Linked", orphan: false, age_days: 321 }, { note: "Lonely", orphan: true, age_days: 321 },
  ]);
});

test("missing paths flag even fresh notes unless reviewed within 30 days", (t) => {
  const { root, note } = fixture(t);
  const gone = "/no-such-dir-zq/script.py";
  const body = `Run \`${gone}\` or \`~/no-such-dir-zq/x.sh\`; POST \`/v1/responses\`.\n`;
  note("Paths", "2026-11-01", body);
  note("Checked", "2026-11-01\nreviewed: 2026-11-17", body);
  note("Recheck", "2026-11-01\nreviewed: 2026-10-01", body);
  note("Routes", "2026-11-01", "POST `/v1/responses` or `/v1/chat/completions`.\n");
  assert.deepEqual(candidates(root, today).map(({ note, missing_paths }) => ({ note, missing_paths })), [
    { note: "Paths", missing_paths: [gone, "~/no-such-dir-zq/x.sh"] },
    { note: "Recheck", missing_paths: [gone, "~/no-such-dir-zq/x.sh"] },
  ]);
});

test("an archive keeps note metadata and adds frontmatter for bare notes", (t) => {
  const { root, note, write } = fixture(t);
  const source = note("Old", "2026-01-01");
  const target = archive(root, source, today, "Replaced by [[New]]");
  assert.equal(target, join(root, ARCHIVE, "Old.md"));
  assert.ok(!existsSync(source));
  assert.deepEqual(properties(target).archived, ["2026-11-18"]);
  assert.deepEqual(properties(target).archived_reason, ["Replaced by New"]);
  assert.deepEqual(properties(target).description, ["d"]);
  assert.ok(readFileSync(target, "utf8").endsWith("---\nText.\n"));
  const bare = archive(root, write(join(NOTES, "Bare.md"), "Just text.\n"), today, "");
  assert.deepEqual(properties(bare).archived, ["2026-11-18"]);
  assert.ok(readFileSync(bare, "utf8").endsWith("Just text.\n"));
});

test("an archive refuses to overwrite a note even when the target already exists", (t) => {
  const { root, note, write } = fixture(t);
  const source = note("Old", "2026-01-01");
  const existing = write(join(ARCHIVE, "Old.md"), "earlier\n");
  assert.throws(() => archive(root, source, today, ""), { code: "EEXIST" });
  assert.ok(existsSync(source));
  assert.equal(readFileSync(existing, "utf8"), "earlier\n");
});

test("only an approved archive proposal for an exact, unique notes-folder target is applied", (t) => {
  const { root, note, proposal } = fixture(t);
  note("Old", "2026-01-01");
  note("Draft", "2026-01-01", undefined, INBOX);
  const approved = proposal("Archive Old", "Old");
  const pending = [
    proposal("Waiting", "Old", false),
    proposal("Merge", "Old", true, "merge"),
    proposal("Missing", "Nowhere"),
    proposal("Archive Draft", "Draft"),
    proposal("Wildcard", "*"),
  ];
  assert.deepEqual(applyApproved(root), new Set([`${INBOX}/Archive Old.md`, `${NOTES}/Old.md`, `${ARCHIVE}/Old.md`]));
  assert.ok(!existsSync(approved));
  pending.forEach((path) => assert.ok(existsSync(path)));
  assert.deepEqual(properties(join(root, ARCHIVE, "Old.md")).archived_reason, ["Superseded"]);
});

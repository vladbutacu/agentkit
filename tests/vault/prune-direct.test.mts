import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { ARCHIVE, CATEGORIES, INBOX, NOTES } from "../../features/obsidian/scripts/vault.mts";
import { applyApproved, archive, candidates } from "../../features/obsidian/scripts/vault-prune.mts";

const script = fileURLToPath(new URL("../../features/obsidian/scripts/vault-prune.mts", import.meta.url));
const today = new Date(2026, 10, 18);
const DAY = 86_400_000;

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit prune direct "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (name: string, text: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  return { root, write };
}

test("note dates accept compact, ISO and ISO-week forms and reject impossible ones", (t) => {
  const { root, write } = fixture(t);
  const age = (iso: string) => (Date.parse("2026-11-18") - Date.parse(iso)) / DAY;
  const cases: [string, number | undefined][] = [
    ["20260105", age("2026-01-05")],
    ["2026-01-06", age("2026-01-06")],
    ["2026-W02", age("2026-01-05")],
    ["2026W02-3", age("2026-01-07")],
    ["2026-02-30", undefined],
    ["0000-01-01", undefined],
    ["2026-W02-8", undefined],
    ["2026-W00", undefined],
    ["2026-W54", undefined],
    ["2025-W53", undefined],
    ["0000-W05", undefined],
    ["not a date", undefined],
  ];
  const fallback = new Date(2026, 0, 1);
  cases.forEach(([value], index) => {
    const path = write(`${NOTES}/n${String(index).padStart(2, "0")}.md`, `---\nupdated: ${value}\n---\nText\n`);
    utimesSync(path, fallback, fallback);
  });
  const found = candidates(root, today);
  assert.deepEqual(found.map(({ note, age_days }) => [note, age_days]),
    cases.map(([, expected], index) => [`n${String(index).padStart(2, "0")}`, expected ?? 321])
      .sort((left, right) => (right[1] as number) - (left[1] as number) || String(left[0]).localeCompare(String(right[0]))));
});

test("candidates read categories, the inbox and Home for links, and honour a custom age and recent reviews", (t) => {
  const { root, write } = fixture(t);
  write(`${NOTES}/Linked by home.md`, "---\nupdated: 2026-01-01\n---\n");
  write(`${NOTES}/Linked by category.md`, "---\nupdated: 2026-01-01\n---\n");
  write(`${NOTES}/Linked by inbox.md`, "---\nupdated: 2026-01-01\n---\n");
  write("Home.md", "[[Linked by home]]\n");
  write(`${CATEGORIES}/Topic.md`, "[[Linked by category]]\n");
  write(`${INBOX}/Draft.md`, "[[Linked by inbox]]\n");
  write(`${NOTES}/Missing and reviewed.md`,
    "---\nupdated: 2026-11-01\nreviewed: 2026-11-10\n---\nSee `~/no-such-folder-zq/file.txt`\n");
  assert.deepEqual(candidates(root, today).map(({ note, orphan }) => [note, orphan]), [
    ["Linked by category", false], ["Linked by home", false], ["Linked by inbox", false],
  ]);
  assert.deepEqual(candidates(root, today, 400), []);
  assert.deepEqual(candidates(root, today, 10).map(({ note }) => note), [
    "Linked by category", "Linked by home", "Linked by inbox", "Missing and reviewed",
  ].filter((name) => name !== "Missing and reviewed"));
});

test("notes with equal age sort by name, and equal names keep a stable order", (t) => {
  const { root, write } = fixture(t);
  for (const name of ["b/Same", "a/Same", "Zed", "Alpha"]) write(`${NOTES}/${name}.md`, "---\nupdated: 2026-01-01\n---\n");
  assert.deepEqual(candidates(root, today).map(({ note }) => note), ["Alpha", "Same", "Same", "Zed"]);
});

test("archives add metadata to notes with or without frontmatter and any line ending", (t) => {
  const { root, write } = fixture(t);
  const plain = archive(root, write(`${NOTES}/Plain.md`, "Body\r\nmore\r\n"), today, "   ");
  assert.equal(readFileSync(plain, "utf8"), "---\narchived: 2026-11-18\n---\nBody\nmore\n");
  const quoted = archive(root, write(`${NOTES}/Quoted.md`, "---\r\nupdated: 2020-01-01\r\n---\r\nBody\r\n"), today,
    `[["Replaced" by 'New']]`);
  assert.equal(readFileSync(quoted, "utf8"),
    "---\nupdated: 2020-01-01\narchived: 2026-11-18\narchived_reason: \"'Replaced' by 'New'\"\n---\nBody\n");
  const open = archive(root, write(`${NOTES}/Open.md`, "---\nnever closed\n"), today, "x");
  assert.match(readFileSync(open, "utf8"), /^---\narchived: 2026-11-18\narchived_reason: "x"\n---\n---\nnever closed/);
  assert.equal(existsSync(join(root, NOTES, "Plain.md")), false);
});

test("approved proposals archive one matching note and skip unsafe or unapproved ones", (t) => {
  const { root, write } = fixture(t);
  const proposal = (name: string, extra: string, front = "kind: proposal\naction: archive\napproved: true") =>
    write(`${INBOX}/${name}.md`, `---\n${front}\ntarget: "[[${extra}]]"\ndescription: Old\n---\n`);
  write(`${NOTES}/Only.md`, "---\nupdated: 2026-01-01\n---\n");
  write(`${NOTES}/a/Twin.md`, "x");
  write(`${NOTES}/b/Twin.md`, "x");
  write(`${NOTES}/Guarded.md`, "x");
  write(`${NOTES}/Taken.md`, "x");
  write(`${ARCHIVE}/Taken.md`, "already archived");
  proposal("1 ok", "Only");
  proposal("2 twin", "Twin");
  proposal("3 absent", "Absent");
  proposal("4 guarded", "Guarded");
  proposal("5 taken", "Taken");
  proposal("6 not approved", "Only", "kind: proposal\naction: archive\napproved: false");
  proposal("7 wrong kind", "Only", "kind: note\naction: archive\napproved: true");
  proposal("8 wrong action", "Only", "kind: proposal\naction: merge\napproved: true");
  const recorded: string[][] = [];
  const touched = applyApproved(root, new Set([`${NOTES}/Guarded.md`]), (paths) => recorded.push(paths));
  assert.deepEqual([...touched].sort(), [`${INBOX}/1 ok.md`, `${NOTES}/Only.md`, `${ARCHIVE}/Only.md`].sort());
  assert.deepEqual(recorded, [[`${INBOX}/1 ok.md`, `${NOTES}/Only.md`, `${ARCHIVE}/Only.md`]]);
  assert.equal(applyApproved(root, new Set([`${NOTES}/Guarded.md`])).size, 0);
  assert.equal(readFileSync(join(root, ARCHIVE, "Taken.md"), "utf8"), "already archived");
});

test("a proposal without a target matches nothing, and an archive failure other than a clash surfaces", (t) => {
  const { root, write } = fixture(t);
  write(`${INBOX}/No target.md`, "---\nkind: proposal\naction: archive\napproved: true\n---\n");
  assert.equal(applyApproved(root).size, 0);
  if (process.platform === "win32") return;
  write(`${INBOX}/Real.md`, "---\nkind: proposal\naction: archive\napproved: true\ntarget: Locked\n---\n");
  write(`${NOTES}/Locked.md`, "x");
  mkdirSync(join(root, "90 System"), { recursive: true });
  if (process.getuid?.() === 0) return;
  chmodSync(join(root, "90 System"), 0o500);
  try {
    assert.throws(() => applyApproved(root), /EACCES/);
  } finally {
    chmodSync(join(root, "90 System"), 0o700);
  }
});

function cli(home: string, ...args: string[]) {
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, "config") };
  return spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8" });
}

test("the command line explains bad arguments and a missing vault", (t) => {
  const { root } = fixture(t);
  const usage = "usage: vault-prune.mjs candidates [--days N]";
  const help = cli(root, "--help");
  assert.deepEqual([help.status, help.stdout.trim()], [0, usage]);
  const unknown = cli(root, "--bogus");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option '--bogus'/);
  for (const args of [[], ["other"], ["candidates", "extra"], ["candidates", "--days", "abc"],
    ["candidates", "--days", "1.5"], ["candidates", "--days", "99999999999999999999"]]) {
    const result = cli(root, ...args);
    assert.deepEqual([result.status, result.stderr.trim()], [2, usage], args.join(" "));
  }
  const missing = cli(root, "candidates");
  assert.deepEqual([missing.status, missing.stderr.trim()], [1, "No knowledge vault found."]);
  mkdirSync(join(root, "knowledge", ".obsidian"), { recursive: true });
  writeFileSync(join(root, "knowledge", "AGENTS.md"), "# Rules\n");
  writeFileSync(join(root, "knowledge", "Home.md"), "x");
  mkdirSync(join(root, "knowledge", NOTES), { recursive: true });
  writeFileSync(join(root, "knowledge", NOTES, "Old.md"), "---\nupdated: 2000-01-01\n---\n");
  const listed = cli(root, "candidates", "--days", "+5");
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout).map((entry: { note: string }) => entry.note), ["Old"]);
});

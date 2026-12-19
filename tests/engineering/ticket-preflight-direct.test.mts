import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { main, runFeaturePreflight } from "../../src/engineering/ticket-preflight.mts";

const posix = process.platform !== "win32";
const NONE = "None (can start immediately)";
const ticket = (number: string, blocker = NONE, extra = "") =>
  `# ${number}: Change\n\n**What to build:** Deliver it.\n\n**Blocked by:** ${blocker}\n\n**Status:** Draft\n\n- [ ] It works.\n${extra}`;

function fixture(t: TestContext) {
  // The long form of the path: Windows temp folders can be 8.3 short names, which Git never prints.
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "agentkit preflight direct ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const folder = join(repo, ".scratch", "feature");
  const issues = join(folder, "issues");
  mkdirSync(issues, { recursive: true });
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git("init", "-q");
  const status = (design = "approved", tickets = "pending") =>
    `# Status\n\n**Design approval:** ${design}\n\n**Ticket approval:** ${tickets}\n`;
  writeFileSync(join(folder, "status.md"), status());
  writeFileSync(join(folder, "design.md"), "# Design\n\nThe design.\n");
  writeFileSync(join(folder, "plan.md"), "# Plan\n\nRun mode: tickets.\n");
  writeFileSync(join(issues, "01-first.md"), ticket("01"));
  const run = (mode: "capture" | "verify" = "verify", feature = ".scratch/feature") => runFeaturePreflight(feature, mode, repo);
  const approve = () => writeFileSync(join(folder, "status.md"), status("approved", "approved"));
  return { root, repo, folder, issues, git, status, run, approve };
}

test("the feature folder must be a plain .scratch/<feature> folder inside the checkout", (t) => {
  const { root, repo, folder, run } = fixture(t);
  writeFileSync(join(repo, ".scratch", "afile"), "x");
  mkdirSync(join(root, "outside"));
  for (const feature of [".", "..", "../outside", ".scratch", ".scratch/feature/issues", ".scratch/afile", join(root, "outside")]) {
    assert.throws(() => run("verify", feature), /canonical \.scratch\/<feature> directory/, feature);
  }
  assert.throws(() => run("verify", ".scratch/absent"), /ENOENT/);
  assert.deepEqual(run("capture", folder), { feature: ".scratch/feature", created: true });
});

test("a folder outside any Git checkout cannot be checked", (t) => {
  const { root } = fixture(t);
  const bare = join(root, "not-a-repo");
  mkdirSync(bare);
  assert.throws(() => runFeaturePreflight(".scratch/feature", "verify", bare), /cannot find the current Git checkout/);
});

test("a Git that cannot name its common directory is reported", { skip: !posix }, (t) => {
  const { root, run } = fixture(t);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), `#!/bin/sh\nif [ "$2" = --git-common-dir ]; then echo "no common dir" >&2; exit 1; fi\nexec "${real}" "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  const saved = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${saved}`;
  try {
    assert.throws(() => run(), /cannot identify the current Git repository: no common dir/);
  } finally {
    process.env.PATH = saved;
  }
});

test("status, design and plan files are required, readable and complete", (t) => {
  const { folder, run, status } = fixture(t);
  rmSync(join(folder, "status.md"));
  assert.throws(() => run(), /cannot read status\.md: .*ENOENT/);
  mkdirSync(join(folder, "status.md"));
  assert.throws(() => run(), /status\.md must be a regular file/);
  rmSync(join(folder, "status.md"), { recursive: true });
  writeFileSync(join(folder, "status.md"), "**Design approval:** approved\n");
  assert.throws(() => run(), /status\.md is missing \*\*Ticket approval:\*\*/);
  writeFileSync(join(folder, "status.md"), "**Ticket approval:** pending\n");
  assert.throws(() => run(), /status\.md is missing \*\*Design approval:\*\*/);
  writeFileSync(join(folder, "status.md"), `${status()}**Ticket approval:** pending\n`);
  assert.throws(() => run(), /exactly one \*\*Ticket approval:\*\* marker/);
  writeFileSync(join(folder, "status.md"), status());
  writeFileSync(join(folder, "design.md"), "  \n");
  assert.throws(() => run(), /design\.md is empty/);
  writeFileSync(join(folder, "design.md"), "# Design\n");
  writeFileSync(join(folder, "plan.md"), "# Plan\n\nRun mode: sequence.\n");
  assert.throws(() => run(), /plan\.md must declare `Run mode: tickets\.`/);
});

test("exactly one ticket folder inside the feature is read, and its tickets must be valid files", (t) => {
  const { folder, issues, run } = fixture(t);
  mkdirSync(join(folder, "tasks"));
  assert.throws(() => run(), /ambiguous ticket directories: issues and tasks/);
  rmSync(join(folder, "tasks"), { recursive: true });
  renameSync(issues, join(folder, "tasks"));
  assert.deepEqual(run("capture"), { feature: ".scratch/feature", created: true });
  renameSync(join(folder, "tasks"), issues);
  rmSync(join(folder, ".preflight.json"));
  rmSync(issues, { recursive: true });
  assert.throws(() => run(), /must contain an issues\/ or tasks\/ ticket directory/);
  mkdirSync(issues);
  assert.throws(() => run(), /ticket graph is invalid: no tickets found/);
  writeFileSync(join(issues, "01-first.md"), ticket("01", "07"));
  assert.throws(() => run(), /ticket graph is invalid: .*blocker 07 does not exist/);
});

test("a ticket folder that points outside the feature, or a ticket that is a link, is refused", { skip: !posix }, (t) => {
  const { root, folder, issues, run } = fixture(t);
  const outside = join(root, "outside-issues");
  mkdirSync(outside);
  writeFileSync(join(outside, "01-first.md"), ticket("01"));
  rmSync(issues, { recursive: true });
  symlinkSync(outside, issues);
  assert.throws(() => run(), /ticket directory must resolve inside the feature folder/);
  rmSync(issues);
  mkdirSync(issues);
  writeFileSync(join(folder, "real-ticket.txt"), ticket("01"));
  symlinkSync(join(folder, "real-ticket.txt"), join(issues, "01-first.md"));
  assert.throws(() => run(), /01-first\.md: ticket must be a regular file/);
});

test("capture needs design approval and a pending ticket approval, and repeats without change", (t) => {
  const { folder, run, status, approve } = fixture(t);
  writeFileSync(join(folder, "status.md"), status("pending", "pending"));
  assert.throws(() => run("capture"), /record design approval before snapshot capture/);
  writeFileSync(join(folder, "status.md"), status("approved", "approved"));
  assert.throws(() => run("capture"), /requires \*\*Ticket approval:\*\* pending/);
  writeFileSync(join(folder, "status.md"), status());
  assert.deepEqual(run("capture"), { feature: ".scratch/feature", created: true });
  assert.deepEqual(run("capture"), { feature: ".scratch/feature", created: false });
  approve();
  assert.deepEqual(run("verify"), { feature: ".scratch/feature", created: false });
});

test("verify needs a captured snapshot, both approvals, and the same approved scope", (t) => {
  const { folder, issues, run, status, approve } = fixture(t);
  assert.throws(() => run("verify"), /preflight snapshot is missing; capture it before presenting tickets with: ticket-execution\.mjs preflight \.scratch\/feature --snapshot/);
  run("capture");
  assert.throws(() => run("verify"), /Ticket approval:\*\* approved/);
  writeFileSync(join(folder, "status.md"), status("pending", "approved"));
  assert.throws(() => run("verify"), /Design approval:\*\* approved/);
  approve();
  assert.equal(run("verify").created, false);
  writeFileSync(join(folder, "design.md"), "# Design\n\nChanged.\n");
  assert.throws(() => run("verify"), /approved design changed since preflight/);
  writeFileSync(join(folder, "design.md"), "# Design\n\nThe design.\n");
  writeFileSync(join(folder, "plan.md"), "# Plan\n\nRun mode: tickets.\n\nMore.\n");
  assert.throws(() => run("verify"), /approved plan changed since preflight/);
  writeFileSync(join(folder, "plan.md"), "# Plan\n\nRun mode: tickets.\n");
  writeFileSync(join(issues, "01-first.md"), ticket("01", NONE, "- [ ] And more.\n"));
  assert.throws(() => run("verify"), /approved ticket scope changed since preflight/);
  writeFileSync(join(issues, "01-first.md"), ticket("01"));
  renameSync(issues, join(folder, "tasks"));
  assert.throws(() => run("verify"), /approved ticket directory changed since preflight/);
  renameSync(join(folder, "tasks"), issues);
  renameSync(folder, join(folder, "..", "moved"));
  assert.throws(() => run("verify", ".scratch/moved"), /feature folder moved within the checkout; use its recorded location/);
});

test("a changed scope cannot be captured over an existing snapshot, and a snapshot from another repository is refused", (t) => {
  const { folder, issues, run } = fixture(t);
  run("capture");
  writeFileSync(join(issues, "01-first.md"), ticket("01", NONE, "- [ ] Extra.\n"));
  assert.throws(() => run("capture"), /existing preflight snapshot does not match; after renewed approval, archive \.scratch\/feature\/\.preflight\.json before capturing a revised scope \(approved ticket scope changed since preflight\)/);
  writeFileSync(join(issues, "01-first.md"), ticket("01"));
  const receiptPath = join(folder, ".preflight.json");
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as Record<string, string>;
  writeFileSync(receiptPath, JSON.stringify({ ...receipt, repository_identity: "/somewhere/else/.git" }));
  assert.throws(() => run("capture"), /belongs to a different Git repository/);
  assert.throws(() => run("verify"), /belongs to a different Git repository/);
});

test("a receipt must be a readable, well formed file that only the current user owns", (t) => {
  const { folder, run } = fixture(t);
  run("capture");
  const receiptPath = join(folder, ".preflight.json");
  const good = readFileSync(receiptPath, "utf8");
  for (const text of ["{broken", "[]", "null", "7", JSON.stringify({ ...JSON.parse(good), version: 2 }),
    JSON.stringify({ ...JSON.parse(good), feature: 3 })]) {
    writeFileSync(receiptPath, text);
    assert.throws(() => run("verify"), /preflight receipt (is unreadable|has an unsupported format)/, text);
  }
  writeFileSync(receiptPath, good);
  linkSync(receiptPath, join(folder, "second-name"));
  assert.throws(() => run("verify"), /regular file owned by the current user/);
  rmSync(join(folder, "second-name"));
  rmSync(receiptPath);
  mkdirSync(receiptPath);
  assert.throws(() => run("verify"), /regular file owned by the current user/);
});

test("the command line prints what it did and what blocked it", (t) => {
  const { repo, approve } = fixture(t);
  const saved = process.cwd();
  const lines: string[] = [];
  const errors: string[] = [];
  const log = console.log;
  const error = console.error;
  console.log = (...parts: unknown[]) => { lines.push(parts.join(" ")); };
  console.error = (...parts: unknown[]) => { errors.push(parts.join(" ")); };
  process.chdir(repo);
  try {
    assert.equal(main(["preflight", ".scratch/feature", "--snapshot"]), 0);
    assert.equal(main(["preflight", ".scratch/feature", "--snapshot"]), 0);
    assert.equal(main(["preflight", ".scratch/feature"]), 1);
    approve();
    assert.equal(main(["preflight", ".scratch/feature"]), 0);
    for (const args of [[], ["other", "x"], ["preflight"], ["preflight", "x", "--other"], ["preflight", "x", "--snapshot", "y"]]) {
      assert.equal(main(args), 2, args.join(" "));
    }
  } finally {
    process.chdir(saved);
    console.log = log;
    console.error = error;
  }
  assert.deepEqual(lines, [
    "Feature preflight snapshot captured: .scratch/feature",
    "Feature preflight snapshot matches: .scratch/feature",
    "Feature preflight passed: .scratch/feature",
  ]);
  assert.match(errors[0] ?? "", /^Feature preflight blocked: .*Ticket approval:\*\* approved/);
  assert.equal(errors.filter((line) => line.startsWith("usage: ticket-execution.mjs preflight")).length, 5);
});

test("both preflight paths bind a sparse graph and reject ambiguous receipts", (t) => {
  const { folder, issues, run, approve } = fixture(t);
  const late = join(issues, "100-late.md");
  const extra = join(issues, "104-extra.md");
  const approved = ticket("100", "01", "**Integrate after:** 103\n**Priority:** P1\n");
  writeFileSync(late, approved);
  writeFileSync(join(issues, "103-next.md"), ticket("103"));
  assert.equal(run("capture").created, true);
  approve();
  writeFileSync(late, approved.replace("Draft", "Complete").replace("[ ]", "[x]") + "\n**Done:** Accepted.\n");
  assert.equal(run().created, false);
  function blocked() {
    for (const mode of ["capture", "verify"] as const) assert.throws(() => run(mode), /scope changed|graph is invalid/);
  }
  for (const changed of [approved.replace("01", NONE), approved.replace("P1", "P0"), approved.replace("It works", "It fails"),
    approved.replace("**Integrate after:** 103\n", ""), approved + "**Status:** Draft\n",
    approved + "\n**Done:** Accepted.\n- [ ] Added scope\n", approved + "\n**Done:** Accepted.\n**Blocked by:** 103\n"]) {
    writeFileSync(late, changed);
    blocked();
  }
  rmSync(late);
  blocked();
  writeFileSync(late, approved);
  writeFileSync(extra, ticket("104"));
  blocked();
  rmSync(extra);
  renameSync(late, join(issues, "100-renamed.md"));
  blocked();
  renameSync(join(issues, "100-renamed.md"), late);
  const receipt = join(folder, ".preflight.json");
  const original = readFileSync(receipt, "utf8");
  assert.equal(original[0], "{");
  for (const field of ['"version":2,', '"unknown":1,']) {
    writeFileSync(receipt, "{" + field + original.slice(1));
    assert.throws(() => run(), /receipt/);
  }
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runCommand } from "../../src/engineering/ticket-execution-command.mts";

test("the shipped ticket preflight imports when the standalone validator artifact is absent", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit ticket preflight import "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runtime = join(root, "hooks", "runtime", "ticket-execution.mjs");
  mkdirSync(join(root, "hooks", "runtime"), { recursive: true });
  copyFileSync(new URL("../../dist/hooks/runtime/ticket-execution.mjs", import.meta.url), runtime);
  const partial = await import(pathToFileURL(runtime).href) as typeof import("../../src/engineering/ticket-preflight.mjs");
  assert.equal(typeof partial.runFeaturePreflight, "function");
});

test("an empty preflight invocation prints usage and returns a usage error", (t) => {
  const { repo } = preflightFixture(t);
  const entry = new URL("../../src/engineering/ticket-preflight.mts", import.meta.url);
  const result = runCommand([process.execPath, fileURLToPath(entry)], { cwd: repo });
  assert.equal(result.exitCode, 2);
  assert.equal(result.stderr, "usage: ticket-execution.mjs preflight <feature-folder> [--snapshot]\n");
  assert.equal(result.stdout, "");
});

function preflightFixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "agentkit preflight "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const folder = join(repo, ".scratch", "feature");
  const issues = join(folder, "issues");
  mkdirSync(issues, { recursive: true });
  const result = runCommand(["git", "init", "-q", repo], { cwd: root });
  assert.equal(result.exitCode, 0, result.stderr);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** pending\n\n[Design](design.md) [Plan](plan.md) [Tickets](issues/)\n");
  writeFileSync(join(folder, "design.md"), "# Approved design\n\nThe approved behavior.\n");
  writeFileSync(join(folder, "plan.md"), "# Plan\n\nRun mode: tickets.\n");
  const ticket = join(issues, "01-first.md");
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  const added = runCommand(["git", "add", ".scratch/feature"], { cwd: repo });
  assert.equal(added.exitCode, 0, added.stderr);
  const committed = runCommand(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "approved feature fixture"], { cwd: repo });
  assert.equal(committed.exitCode, 0, committed.stderr);
  // The authored source counts toward coverage; the generated bundle is checked by its own test below.
  const entry = new URL("../../src/engineering/ticket-preflight.mts", import.meta.url);
  const preflight = (cwd = repo, feature = ".scratch/feature", snapshot = false) => runCommand(
    [process.execPath, fileURLToPath(entry), "preflight", feature, ...(snapshot ? ["--snapshot"] : [])], { cwd },
  );
  return { root, repo, folder, issues, ticket, preflight };
}

test("preflight requires a captured proposal and explicit ticket approval", (t) => {
  const { folder, preflight } = preflightFixture(t);
  const missing = preflight();
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /snapshot.*missing/i);

  const captured = preflight(undefined, undefined, true);
  assert.equal(captured.exitCode, 0, captured.stderr);
  assert.match(captured.stdout, /^Feature preflight snapshot captured:/);
  const pending = preflight();
  assert.equal(pending.exitCode, 1);
  assert.match(pending.stderr, /ticket approval/i);

  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const repeatedSnapshot = preflight(undefined, undefined, true);
  assert.equal(repeatedSnapshot.exitCode, 0, repeatedSnapshot.stderr);
  assert.match(repeatedSnapshot.stdout, /snapshot matches/i);
  const result = preflight();
  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stdout, /^Feature preflight passed:/);
  assert.equal(result.stderr, "");
});

test("preflight blocks missing approvals and changed approved acceptance criteria", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  const missing = preflight();
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /ticket approval/i);

  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  assert.equal(preflight().exitCode, 0);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] A different accepted behavior works.\n");
  const changed = preflight();
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved ticket scope changed/i);
  const attemptedRefresh = preflight(undefined, undefined, true);
  assert.equal(attemptedRefresh.exitCode, 1);
  assert.match(attemptedRefresh.stderr, /existing.*snapshot|archive/i);
});

test("preflight rejects a scope change before first check and never silently recreates a removed receipt", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n\n**Constraints:**\nThe complete response stays under the saved budget.\n");
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const changed = preflight();
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved ticket scope changed/i);

  unlinkSync(join(folder, ".preflight.json"));
  const missing = preflight();
  assert.equal(missing.exitCode, 1);
  assert.match(missing.stderr, /snapshot.*missing/i);
  const unsafeRefresh = preflight(undefined, undefined, true);
  assert.equal(unsafeRefresh.exitCode, 1);
  assert.match(unsafeRefresh.stderr, /requires.*Ticket approval.*pending/i);
});

test("preflight rejects missing artifacts, invalid dependencies, and ticket heading or summary edits", (t) => {
  const { folder, ticket, issues, preflight } = preflightFixture(t);
  const design = join(folder, "design.md");
  const plan = join(folder, "plan.md");
  const originalDesign = readFileSync(design, "utf8");
  const originalPlan = readFileSync(plan, "utf8");
  unlinkSync(design);
  assert.equal(preflight().exitCode, 1);
  writeFileSync(design, originalDesign);
  writeFileSync(plan, "# Plan\n\nRun mode: inline.\n");
  assert.equal(preflight(undefined, undefined, true).exitCode, 1);
  writeFileSync(plan, originalPlan);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");

  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** 99\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  const invalid = preflight();
  assert.equal(invalid.exitCode, 1);
  assert.match(invalid.stderr, /ticket graph is invalid/i);
  writeFileSync(ticket, "# 01: Renamed change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  assert.equal(preflight().exitCode, 1);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver a revised behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n");
  assert.equal(preflight().exitCode, 1);
  assert.equal(existsSync(issues), true);
});

test("preflight receipt ignores checkbox progress and appended Done completion block", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Complete\n\n- [x] The accepted behavior works.\n\n**Done:** implementation returned.\n");
  const result = preflight();
  assert.equal(result.exitCode, 0, result.stderr);
  assert.match(result.stdout, /^Feature preflight passed:/);
});

test("preflight rejects acceptance criteria that appear after the Done marker", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n**Done:** implementation returned.\n\n- [ ] The only acceptance criterion works.\n");
  const result = preflight(undefined, undefined, true);
  assert.equal(result.exitCode, 1);
  assert.match(result.stderr, /ticket graph is invalid/i);
  assert.match(result.stderr, /needs at least one acceptance criterion/i);
  assert.equal(existsSync(join(folder, ".preflight.json")), false);
});

test("preflight fingerprints literal checkbox text inside the ticket body", (t) => {
  const { folder, ticket, preflight } = preflightFixture(t);
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n\nThe literal token [x] is part of this requirement.\n");
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  writeFileSync(ticket, "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] The accepted behavior works.\n\nThe literal token [ ] is part of this requirement.\n");
  const changed = preflight();
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved ticket scope changed/i);
});

test("preflight keeps the version one fingerprint for ordered multi-ticket scopes", (t) => {
  const { folder, issues, preflight } = preflightFixture(t);
  const secondTicket = "# 02: Second change\n\n**What to build:** Deliver the second behavior.\n\n**Blocked by:** 01\n\n**Status:** Draft\n\n- [ ] The second accepted behavior works.\n";
  writeFileSync(join(issues, "02-second.md"), secondTicket);
  const result = preflight(undefined, undefined, true);
  assert.equal(result.exitCode, 0, result.stderr);
  const receipt = JSON.parse(readFileSync(join(folder, ".preflight.json"), "utf8")) as { ticket_fingerprint: string };
  const scope = [
    { file: "01-first.md", text: "# 01: First change\n\n**What to build:** Deliver the first behavior.\n\n**Blocked by:** None (can start immediately)\n\n\n- [ ] The accepted behavior works.\n" },
    { file: "02-second.md", text: "# 02: Second change\n\n**What to build:** Deliver the second behavior.\n\n**Blocked by:** 01\n\n\n- [ ] The second accepted behavior works.\n" },
  ];
  const expected = createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  assert.equal(receipt.ticket_fingerprint, expected);
});

test("preflight checks the original receipt before accepting the feature in a sibling worktree", (t) => {
  const { root, repo, folder, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  const sibling = join(root, "sibling");
  const result = runCommand(["git", "worktree", "add", "-q", "-b", "preflight-sibling", sibling, "HEAD"], { cwd: repo });
  assert.equal(result.exitCode, 0, result.stderr);
  const moved = join(sibling, ".scratch", "feature");
  cpSync(join(folder, ".preflight.json"), join(moved, ".preflight.json"));
  writeFileSync(join(moved, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const checked = preflight(sibling);
  assert.equal(checked.exitCode, 0, checked.stderr);
  writeFileSync(join(moved, "design.md"), "# Changed design\n");
  const changed = preflight(sibling);
  assert.equal(changed.exitCode, 1);
  assert.match(changed.stderr, /approved design changed/i);
});

test("preflight only accepts canonical scratch folders and rejects a symlinked receipt", (t) => {
  const { root, repo, folder, preflight } = preflightFixture(t);
  const outside = join(repo, "other-feature");
  cpSync(folder, outside, { recursive: true });
  const wrongLocation = preflight(repo, "other-feature");
  assert.equal(wrongLocation.exitCode, 1);
  assert.match(wrongLocation.stderr, /canonical \.scratch/);

  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const receipt = join(folder, ".preflight.json");
  const target = join(root, "receipt-target");
  writeFileSync(target, "preserve this file\n");
  unlinkSync(receipt);
  symlinkSync(target, receipt);
  const blocked = preflight();
  assert.equal(blocked.exitCode, 1);
  assert.match(blocked.stderr, /regular file owned by the current user/);
  assert.equal(readFileSync(target, "utf8"), "preserve this file\n");
});

test("preflight contenders observe the held receipt lock and serialize snapshot creation", async (t) => {
  const { repo, folder } = preflightFixture(t);
  const entry = fileURLToPath(new URL("../../src/engineering/ticket-preflight.mts", import.meta.url));
  const receipt = join(folder, ".preflight.json");
  const lock = `${receipt}.node-lock`;
  const token = randomUUID();
  const owner = `${lock}.${token}`;
  writeFileSync(owner, `${process.pid} ${token}`, { flag: "wx", mode: 0o600 });
  linkSync(owner, lock);
  const children: ReturnType<typeof spawn>[] = [];
  const candidates = new Set<string>();
  const run = () => {
    const child = spawn(process.execPath, [entry, "preflight", ".scratch/feature", "--snapshot"], { cwd: repo });
    children.push(child);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (data: string) => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", (data: string) => { stderr += data; });
    const closed = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    });
    let timeout: NodeJS.Timeout;
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("Preflight contender exceeded its deadline")), 10_000);
      timeout.unref();
    });
    return Promise.race([closed, deadline]).finally(() => clearTimeout(timeout!));
  };
  const contenders = [run(), run()];
  try {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      for (const name of readdirSync(folder)) {
        if (name.startsWith(`${basename(lock)}.`) && !name.startsWith(`${basename(lock)}.reap-`)) candidates.add(join(folder, name));
      }
      if (candidates.size === 3) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(candidates.size, 3, "both child contenders should create owner files while the test holds the lock");
    assert.equal(existsSync(receipt), false, "neither contender should publish before the lock is released");
    unlinkSync(lock);
    unlinkSync(owner);
    const results = await Promise.all(contenders);
    assert.deepEqual(results.map((result) => result.code), [0, 0], results.map((result) => result.stderr).join("\n"));
    const output = results.map((result) => result.stdout).join("\n");
    assert.match(output, /snapshot captured/i);
    assert.match(output, /snapshot matches/i);
    assert.equal(JSON.parse(readFileSync(receipt, "utf8")).version, 1);
    writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
    const verified = runCommand([process.execPath, entry, "preflight", ".scratch/feature"], { cwd: repo });
    assert.equal(verified.exitCode, 0, verified.stderr);
  } finally {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    }
    await Promise.all(children.map((child) => new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      const timeout = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 1_000);
      child.once("close", () => { clearTimeout(timeout); resolve(); });
    })));
    for (const path of candidates) if (existsSync(path)) unlinkSync(path);
    if (existsSync(lock)) unlinkSync(lock);
    if (existsSync(owner)) unlinkSync(owner);
  }
});

test("preflight rejects symlinked status, design and plan artifacts", (t) => {
  if (process.platform === "win32") t.skip("Windows symlink creation requires elevated privileges");
  const { root, folder, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  for (const name of ["status.md", "design.md", "plan.md"]) {
    const path = join(folder, name);
    const original = readFileSync(path, "utf8");
    const target = join(root, `${name}.target`);
    writeFileSync(target, original);
    unlinkSync(path);
    symlinkSync(target, path);
    const blocked = preflight();
    assert.equal(blocked.exitCode, 1, name);
    assert.match(blocked.stderr, /must be a regular file/i, name);
    unlinkSync(path);
    writeFileSync(path, original);
  }
});

test("preflight requires exactly one design and ticket approval marker", (t) => {
  const { folder, preflight } = preflightFixture(t);
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const duplicateDesign = preflight();
  assert.equal(duplicateDesign.exitCode, 1);
  assert.match(duplicateDesign.stderr, /exactly one.*Design approval/i);
  writeFileSync(join(folder, "status.md"), "# Feature status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n\n**Ticket approval:** pending\n");
  const conflictingTickets = preflight();
  assert.equal(conflictingTickets.exitCode, 1);
  assert.match(conflictingTickets.stderr, /exactly one.*Ticket approval/i);
});

test("the generated bundle that installations run gives the same preflight answers", (t) => {
  const { repo } = preflightFixture(t);
  const bundle = fileURLToPath(new URL("../../dist/hooks/runtime/ticket-execution.mjs", import.meta.url));
  const run = (...args: string[]) => runCommand([process.execPath, bundle, "preflight", ".scratch/feature", ...args], { cwd: repo });
  assert.equal(run().exitCode, 1);
  const captured = run("--snapshot");
  assert.deepEqual([captured.exitCode, captured.stdout], [0, "Feature preflight snapshot captured: .scratch/feature\n"]);
});

test("source and bundled readers agree on a sparse forward integration edge and a mixed cycle", (t) => {
  const { repo, issues, folder, ticket } = preflightFixture(t);
  const original = readFileSync(ticket, "utf8");
  writeFileSync(ticket, original + "**Integrate after:** 100\n");
  const late = join(issues, "100-last.md");
  const end = original.replace("# 01:", "# 100:");
  writeFileSync(late, end);
  function check(expected: number, snapshot = false) {
    for (const [path, ...args] of [
      ["skills/design/scripts/to-tickets/validate-tickets.mts", issues],
      ["dist/skills/design/scripts/to-tickets/validate-tickets.mjs", issues],
      ["src/engineering/ticket-preflight.mts", "preflight", ".scratch/feature", ...(snapshot ? ["--snapshot"] : [])],
      ["dist/hooks/runtime/ticket-execution.mjs", "preflight", ".scratch/feature", ...(snapshot ? ["--snapshot"] : [])],
    ] as const) {
      const file = fileURLToPath(new URL("../../" + path, import.meta.url));
      const result = runCommand([process.execPath, file, ...args], { cwd: repo });
      const output = result.stdout + result.stderr;
      assert.equal(result.exitCode, expected, path + " " + output);
      if (expected) assert.match(output, /01 -> 100 -> 01/, path);
      else if (args[0] === issues) assert.match(output, /2 ticket\(s\) OK/, path);
    }
  }
  check(0, true);
  writeFileSync(join(folder, "status.md"), "**Design approval:** approved\n**Ticket approval:** approved\n");
  check(0);
  writeFileSync(late, end.replace("None (can start immediately)", "01"));
  check(1);
});

test("resume rechecks changed evidence while preserving equivalent history and unknown work", (t) => {
  const { root, repo, folder, ticket, preflight } = preflightFixture(t);
  const git = (...args: string[]) => {
    const result = runCommand(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: repo });
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  };
  const entry = fileURLToPath(new URL("../../src/engineering/ticket-preflight.mts", import.meta.url));
  const run = (expected: string, context = "node test | v26 | fixture", file = "code.txt", cwd = repo, id = "01") =>
    runCommand([process.execPath, entry, "evidence", ".scratch/feature", id, expected, context, file, "deleted.txt"], { cwd });
  assert.equal(preflight(undefined, undefined, true).exitCode, 0);
  writeFileSync(join(folder, "status.md"), "**Design approval:** approved\n**Ticket approval:** approved\n");
  const code = join(repo, "code.txt");
  writeFileSync(code, "accepted\n");
  git("add", "code.txt");
  git("commit", "-qm", "accepted");
  const captured = run("record");
  assert.equal(captured.exitCode, 0, captured.stderr);
  const digest = captured.stdout.trim();
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(run(digest).exitCode, 0);
  assert.match(run(digest, undefined, code).stderr, /checkout-relative/);
  assert.equal(run(digest, undefined, "./code.txt").exitCode, 0);
  assert.equal(run(digest, undefined, join(root, "outside")).exitCode, 1);
  const shipped = fileURLToPath(new URL("../../dist/hooks/runtime/ticket-execution.mjs", import.meta.url));
  const compare = () => runCommand([process.execPath, shipped, "evidence", ".scratch/feature", "01", digest,
    "node test | v26 | fixture", "code.txt", "deleted.txt"], { cwd: repo });
  assert.equal(compare().exitCode, 0);
  writeFileSync(join(repo, "deleted.txt"), "untracked restoration");
  assert.match(compare().stderr, /recheck/);
  unlinkSync(join(repo, "deleted.txt"));
  assert.equal(run("").exitCode, 1);
  assert.equal(run(digest, "changed environment").exitCode, 1);
  assert.equal(run(digest, "").exitCode, 1);
  assert.equal(run(digest, undefined, "../outside").exitCode, 1);
  assert.equal(run(digest, undefined, ".scratch").exitCode, 1);
  assert.equal(run(digest, undefined, undefined, repo, "02").exitCode, 1);
  const interrupted = spawnSync(process.execPath, [entry, "evidence", ".scratch/feature", "01", digest, "check", "code.txt"],
    { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_INDEX_FILE: code } });
  assert.equal(interrupted.status, 1);
  assert.match(interrupted.stderr, /cannot verify staged content/);
  const head = git("rev-parse", "HEAD");
  git("commit", "--amend", "-qm", "equivalent change");
  assert.notEqual(git("rev-parse", "HEAD"), head);
  assert.equal(run(digest).exitCode, 0);
  const other = join(root, "sibling");
  git("worktree", "add", "-q", "--detach", other, "HEAD");
  cpSync(folder, join(other, ".scratch", "feature"), { recursive: true });
  assert.match(run(digest, undefined, undefined, other).stderr, /recheck/);
  writeFileSync(code, "unknown local edit\n");
  assert.match(run(digest).stderr, /recheck/);
  assert.equal(readFileSync(code, "utf8"), "unknown local edit\n");
  git("add", "code.txt");
  writeFileSync(code, "accepted\n");
  assert.match(run(digest).stderr, /recheck/);
  git("add", "code.txt");
  git("revert", "--no-edit", "HEAD");
  assert.match(run(digest).stderr, /recheck/);
  writeFileSync(ticket, readFileSync(ticket, "utf8").replace("accepted behavior", "other behavior"));
  assert.match(run(digest).stderr, /scope changed/);
});

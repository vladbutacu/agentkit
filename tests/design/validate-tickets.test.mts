import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readTicketMarkdown, validateTickets } from "../../src/engineering/ticket-schema.mts";

const validator = fileURLToPath(new URL(
  "../../skills/design/scripts/to-tickets/validate-tickets.mts", import.meta.url,
));
const first = "01-schema.md";
const second = "02-api.md";
const none = "None (can start immediately)";

function ticket(number: string, blockers = none, body = "- [ ] Criterion one"): string {
  return `# ${number}: Example

**What to build:** the end-to-end behaviour.

**Blocked by:** ${blockers}

**Status:** ready-for-agent

${body}
`;
}

test("accepts completed blockers, skips other Markdown, and distinguishes and/or from a path", () => {
  assert.deepEqual(validateTickets({
    [first]: ticket("01", none, "- [x] Handles create and/or update").replace("ready-for-agent", "done"),
    [second]: ticket("02", "01"),
    "README.md": "# Feature notes\n",
  }).problems, []);
});

test("rejects a mismatch, missing sections, code fences and file paths", () => {
  const broken = "# 02: Wrong heading\n\nCheck src/billing/invoice.py\n\n```python\nx = 1\n```";
  assert.deepEqual(validateTickets({ [first]: broken }).problems, [
    "01-schema.md: heading number 02 does not match file number 01",
    "01-schema.md: missing **Status:** line",
    "01-schema.md: needs at least one acceptance criterion as '- [ ] ...'",
    "01-schema.md: contains a file path: src/billing/invoice.py",
    "01-schema.md: contains a code fence; tickets describe behaviour, not code",
    "01-schema.md: missing **Blocked by:** line",
  ]);
  assert.deepEqual(validateTickets({ [first]: ticket("01").replace(/^# .+\n/, "") }).problems, [
    "01-schema.md: heading must be '# NN: title'",
  ]);
});

test("requires an acceptance criterion before the Done marker and returns that approved body", () => {
  const text = `${ticket("01")}\n**Done:** implemented.\n\nTested in the fixture.\n`;
  const result = validateTickets({ [first]: text });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.tickets, [{ id: "01", name: first, body: ticket("01"), blockers: [], integrateAfter: [], priority: undefined }]);
  assert.match(validateTickets({ [first]: text + "- [ ] Added scope" }).problems.join(" "), /precede/);
  const missing = validateTickets({ [first]: text.replace("- [ ] Criterion one\n", "") });
  assert.match(missing.problems.join("\n"), /needs at least one acceptance criterion/);
});

test("rejects empty lists, invalid, missing blockers", () => {
  assert.deepEqual(validateTickets({}).problems, ["no tickets found"]);
  assert.deepEqual(validateTickets({ [first]: ticket("01", "03"), "03-api.md": ticket("03", "Schema work") }).problems, [
    "03-api.md: blocker 'Schema work' must be a canonical ticket number",
  ]);
  for (const separator of [", ", " and ", "; "]) {
    assert.deepEqual(validateTickets({ [first]: ticket("01"), [second]: ticket("02", `01${separator}05`) }).problems, [
      "02-api.md: blocker 05 does not exist",
    ]);
  }
});

test("folder CLI reports skipped Markdown and exits according to ticket validity", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "agentkit-tickets-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, first), ticket("01").replaceAll("\n", "\r\n"));
  writeFileSync(join(folder, "README.md"), "# Notes\n");
  writeFileSync(join(folder, "notes.txt"), "Ignored\n");
  const pass = spawnSync(process.execPath, [validator, folder], { encoding: "utf8" });
  assert.equal(pass.status, 0);
  assert.equal(pass.stdout, "skipped README.md\n1 ticket(s) OK\n");
  writeFileSync(join(folder, first), ticket("01", "09"));
  const fail = spawnSync(process.execPath, [validator, folder], { encoding: "utf8" });
  assert.equal(fail.status, 1);
  assert.equal(fail.stdout, "skipped README.md\n01-schema.md: blocker 09 does not exist\n");
});

test("JSON snapshot mode validates the supplied text and rejects a malformed snapshot", () => {
  const run = (input: string) => spawnSync(process.execPath, [validator, "--snapshot"], { input, encoding: "utf8" });
  const result = run(JSON.stringify({ [first]: ticket("01", "09") }));
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    problems: ["01-schema.md: blocker 09 does not exist"],
    tickets: [],
  });
  const valid = run(JSON.stringify({
    [second]: ticket("02", "01"),
    "README.md": null,
    [first]: ticket("01"),
  }));
  assert.equal(valid.status, 0);
  assert.deepEqual(JSON.parse(valid.stdout), {
    problems: [],
    tickets: [
      { id: "01", name: first, body: ticket("01"), blockers: [], integrateAfter: [] },
      { id: "02", name: second, body: ticket("02", "01"), blockers: ["01"], integrateAfter: [] },
    ],
  });
  const separator = run(JSON.stringify({ [first]: ticket("01", `${none}\u202899`) }));
  assert.equal(separator.status, 0);
  assert.deepEqual(JSON.parse(separator.stdout), {
    problems: ["01-schema.md: blocker 'None (can start immediately)\u202899' must be a canonical ticket number"],
    tickets: [],
  });
  const unreadable = run(JSON.stringify({ [first]: null }));
  assert.equal(unreadable.status, 0);
  assert.deepEqual(JSON.parse(unreadable.stdout), {
    problems: ["01-schema.md: could not read as UTF-8"],
    tickets: [],
  });
  const malformed = run(JSON.stringify({ [first]: 42 }));
  assert.equal(malformed.status, 2);
  assert.match(malformed.stderr, /snapshot must map file names to strings/);
});

test("the command line prints its usage, rejects bad arguments and accepts -- before a folder", (t) => {
  const run = (...args: string[]) => spawnSync(process.execPath, [validator, ...args], { encoding: "utf8" });
  const usage = "usage: validate-tickets.mjs [-h] FOLDER";
  for (const flag of ["-h", "--help"]) {
    const help = run(flag);
    assert.deepEqual([help.status, help.stdout], [0, `${usage}\n\nCheck local tickets against the to-tickets template.\n`]);
  }
  for (const args of [[], ["a", "b"], ["-x"], ["--", "a", "b"], ["--snapshot", "extra"]]) {
    const result = run(...args);
    assert.deepEqual([result.status, result.stderr.trim()], [2, usage], args.join(" "));
  }
  const folder = mkdtempSync(join(tmpdir(), "agentkit-tickets-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, first), ticket("01"));
  const dashed = run("--", folder);
  assert.deepEqual([dashed.status, dashed.stdout], [0, "1 ticket(s) OK\n"]);
  const missing = run(join(folder, "absent"));
  assert.deepEqual([missing.status, missing.stdout], [1, "no tickets found\n"]);
});

test("snapshot mode rejects text that is not a JSON object of strings or nulls", () => {
  const run = (input: string) => spawnSync(process.execPath, [validator, "--snapshot"], { input, encoding: "utf8" });
  for (const input of ["{broken", "", '{"01-a.md":null,"01-a.md":null}']) {
    const result = run(input);
    assert.deepEqual([result.status, result.stderr.trim()], [2, "snapshot must be valid JSON"]);
  }
  for (const input of ["[]", "null", "7", '"text"']) {
    const result = run(input);
    assert.deepEqual([result.status, result.stderr.trim()], [2, "snapshot must map file names to strings or null"], input);
  }
});

test("a ticket with a NUL character is reported, and tickets are checked in file-name order", () => {
  assert.deepEqual(validateTickets({ [second]: ticket("02", "01"), [first]: `${ticket("01")}\0` }).problems, [
    "01-schema.md: contains a NUL character",
  ]);
});

test("reading a folder keeps unreadable tickets as null and treats a missing folder as empty", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "agentkit-tickets-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, first), ticket("01"));
  writeFileSync(join(folder, second), Buffer.from([0xff, 0xfe, 0x00]));
  mkdirSync(join(folder, "03-folder.md"));
  writeFileSync(join(folder, "notes.md"), "x");
  const skipped: string[] = [];
  assert.deepEqual(readTicketMarkdown(folder, (name) => skipped.push(name)), { [first]: ticket("01"), [second]: null, "03-folder.md": null });
  assert.deepEqual(skipped, ["notes.md"]);
  assert.deepEqual(readTicketMarkdown(folder), { [first]: ticket("01"), [second]: null, "03-folder.md": null });
  assert.deepEqual(readTicketMarkdown(join(folder, "absent")), {});
  assert.deepEqual(readTicketMarkdown(join(folder, first)), {});
  assert.match(validateTickets(readTicketMarkdown(folder)).problems.join("\n"), /02-api\.md: could not read as UTF-8/);
});

test("a folder that cannot be listed for another reason is an error", (t) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  const folder = mkdtempSync(join(tmpdir(), "agentkit-tickets-"));
  try {
    chmodSync(folder, 0o000);
    assert.throws(() => readTicketMarkdown(folder), /EACCES/);
  } finally {
    chmodSync(folder, 0o700);
    t.after(() => rmSync(folder, { recursive: true, force: true }));
  }
});

test("ready queues use reconciled evidence and reject unknown IDs or states", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "agentkit-ready-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, first), ticket("01").replace("ready-for-agent", "done"));
  writeFileSync(join(folder, second), ticket("02", "01"));
  const run = (input: string) => spawnSync(process.execPath, [validator, "--ready", folder], { input, encoding: "utf8" });
  assert.deepEqual(JSON.parse(run("{}").stdout), { implement: ["01"], integrate: [] });
  assert.deepEqual(JSON.parse(run('{"01":"completed"}').stdout), { implement: ["02"], integrate: ["01"] });
  for (const input of ["[]", "{", "null", '{"01":"done"}', '{"03":"integrated"}']) assert.equal(run(input).status, 2);
  writeFileSync(join(folder, first), ticket("01", "02"));
  assert.equal(run("{}").status, 1);
});

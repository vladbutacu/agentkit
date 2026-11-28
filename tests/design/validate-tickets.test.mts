import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkTickets } from "../../skills/design/scripts/to-tickets/validate-tickets.mjs";

const validator = fileURLToPath(new URL(
  "../../skills/design/scripts/to-tickets/validate-tickets.mjs", import.meta.url,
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
  assert.deepEqual(checkTickets({
    [first]: ticket("01", none, "- [x] Handles create and/or update").replace("ready-for-agent", "done"),
    [second]: ticket("02", "01"),
    "README.md": "# Feature notes\n",
    "1-example.md": "Not a ticket",
  }), []);
});

test("rejects a mismatch, missing sections, code fences and file paths", () => {
  const broken = "# 02: Wrong heading\n\nCheck src/billing/invoice.py\n\n```python\nx = 1\n```";
  assert.deepEqual(checkTickets({ [first]: broken }), [
    "01-schema.md: heading number 02 does not match file number 01",
    "01-schema.md: missing **Status:** line",
    "01-schema.md: needs at least one acceptance criterion as '- [ ] ...'",
    "01-schema.md: contains a file path: src/billing/invoice.py",
    "01-schema.md: contains a code fence; tickets describe behaviour, not code",
    "01-schema.md: missing **Blocked by:** line",
  ]);
  assert.deepEqual(checkTickets({ [first]: ticket("01").replace(/^# .+\n/, "") }), [
    "01-schema.md: heading must be '# NN: title'",
  ]);
});

test("rejects empty lists, numbering gaps and invalid, missing or out-of-order blockers", () => {
  assert.deepEqual(checkTickets({}), ["no tickets found"]);
  assert.deepEqual(checkTickets({ [first]: ticket("01", "03"), "03-api.md": ticket("03", "Schema work") }), [
    "ticket numbers must be consecutive from 01",
    "01-schema.md: blocker 03 must come before ticket 01",
    "03-api.md: blocker 'Schema work' must be a two-digit ticket number",
  ]);
  for (const separator of [", ", " and ", "; "]) {
    assert.deepEqual(checkTickets({ [first]: ticket("01"), [second]: ticket("02", `01${separator}05`) }), [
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
      { name: first, blockers: [] },
      { name: second, blockers: ["01"] },
    ],
  });
  const separator = run(JSON.stringify({ [first]: ticket("01", `${none}\u202899`) }));
  assert.equal(separator.status, 0);
  assert.deepEqual(JSON.parse(separator.stdout), {
    problems: ["01-schema.md: blocker 'None (can start immediately)\u202899' must be a two-digit ticket number"],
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

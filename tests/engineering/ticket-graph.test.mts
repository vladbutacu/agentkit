import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readiness, readTicketMarkdown, validateTickets } from "../../src/engineering/ticket-schema.mts";

function ticket(id: string, blockers = "None (can start immediately)", extra = "") {
  return `# ${id}: Example\n**Blocked by:** ${blockers}\n${extra}\n**Status:** ready-for-agent\n- [ ] Works\n`;
}

function inventory(ids: string[]) {
  return Object.fromEntries(ids.map((id) => [`${id}-example.md`, ticket(id)]));
}

test("every ID survives growth, gaps and integer precision boundaries", () => {
  const ids = Array.from({ length: 98 }, (_, i) => String(i + 1).padStart(2, "0"));
  function check() {
    const { tickets, problems } = validateTickets(inventory([...ids].reverse()));
    assert.deepEqual(problems, []);
    assert.deepEqual(tickets.map(({ name }) => name), ids.map((id) => `${id}-example.md`));
  }
  check();
  ids.push("99", "100");
  check();
  ids.splice(48, 1);
  ids.push("9007199254740992", "9007199254740993");
  check();
});

test("ticket-like names cannot disappear in a directory or snapshot", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ticket-names-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const files = { ...inventory(["01"]), "README.md": "# Notes" };
  for (const [file, text] of Object.entries(files)) writeFileSync(join(folder, file), text);
  const bad = ["00-x.md", "1-x.md", "001-x.md", "01-second.md", "100.MD", "101-.md", "102-x.txt", "103-a.md", "104-x.md", "105-x.md"];
  for (const name of bad) writeFileSync(join(folder, name), ticket("01"));
  writeFileSync(join(folder, "104-x.md"), "\0");
  writeFileSync(join(folder, "105-x.md"), Buffer.from([255]));
  mkdirSync(join(folder, "106-x.md"));
  const result = validateTickets(readTicketMarkdown(folder));
  assert.deepEqual(result.tickets, []);
  for (const name of [...bad, "106-x.md"]) assert.ok(result.problems.some((p) => p.startsWith(name)), name);
  assert.deepEqual(validateTickets(files).problems, []);
});

test("hard blockers follow the graph in stable order, including disconnected cycles", () => {
  const valid = { "02-work.md": ticket("02", "100"), ...inventory(["08", "100"]) };
  assert.deepEqual(validateTickets(valid).problems, []);
  const invalid = {
    ...valid,
    "11-a.md": ticket("11", "21"),
    "21-b.md": ticket("21", "11"),
    "22-c.md": ticket("22", "22"),
    "23-d.md": ticket("23", "08 and 08, 12"),
    "24-e.md": ticket("24", "08", "**Blocked by:** 11"),
  };
  const result = validateTickets(invalid);
  assert.deepEqual(result.tickets, []);
  assert.deepEqual(result, validateTickets(Object.fromEntries(Object.entries(invalid).reverse())));
  const errors = result.problems.join("\n");
  for (const pattern of [/11 -> 21 -> 11/, /22 -> 22/, /duplicate blocker 08/, /12 does not exist/, /duplicate .*Blocked by/]) {
    assert.match(errors, pattern);
  }
});

test("integration edges permit earlier implementation and require integrated predecessors", () => {
  const edges = { "09": "72, 84", "12": "73", "30": "85", "33": "90", "40": "88", "60": "74" };
  const predecessors = ["72", "73", "74", "84", "85", "88", "90"];
  const files = {
    ...inventory(predecessors),
    ...Object.fromEntries(Object.entries(edges).map(([id, after]) =>
      [`${id}-change.md`, ticket(id, undefined, `**Integrate after:** ${after}`)])),
    "100-next.md": ticket("100", "09", "**Priority:** P0"),
    "101-fast.md": ticket("101", undefined, "**Priority:** P1"),
  };
  const graph = validateTickets(files);
  assert.deepEqual(graph.problems, []);
  const changes = ["09", "12", "30", "33", "40", "60"];
  assert.deepEqual(readiness(graph.tickets, new Map()), { implement: ["101", ...changes, ...predecessors], integrate: [] });
  const evidence = new Map<string, "completed" | "integrated">(changes.map((id) => [id, "completed"]));
  assert.deepEqual(readiness(graph.tickets, evidence), { implement: ["100", "101", ...predecessors], integrate: [] });
  evidence.set("100", "completed");
  for (const id of predecessors) evidence.set(id, "integrated");
  assert.deepEqual(readiness(graph.tickets, evidence).integrate, changes);
  evidence.set("09", "integrated");
  assert.deepEqual(readiness(graph.tickets, evidence).integrate, ["100", ...changes.slice(1)]);
});

test("rejects conflicting, missing, repeated and cyclic integration edges and invalid priority", () => {
  const files = { "01-a.md": ticket("01", "02"), "02-b.md": ticket("02", undefined, "**Integrate after:** 01") };
  assert.match(validateTickets(files).problems.join(" "), /01 -> 02 -> 01/);
  for (const extra of ["**Integrate after:** 02", "**Integrate after:** 03, 03", "**Integrate after:** 99",
    "**Integrate after:** 03\n**Integrate after:** 02", "**Priority:** P01", "**Priority:** P1\n**Priority:** P0"]) {
    assert.deepEqual(validateTickets({ ...inventory(["02", "03"]), "01-a.md": ticket("01", "02", extra) }).tickets, [], extra);
  }
});

test("priority is numeric, ties use numeric ID and unranked work comes last", () => {
  const { tickets } = validateTickets({
    "01-a.md": ticket("01", undefined, "**Priority:** P9"),
    "02-b.md": ticket("02"),
    "03-c.md": ticket("03", undefined, "**Priority:** P2"),
    "04-d.md": ticket("04", undefined, "**Priority:** P10"),
    "100-e.md": ticket("100", undefined, "**Priority:** P2"),
  });
  assert.deepEqual(readiness(tickets, new Map()).implement, ["03", "100", "01", "04", "02"]);
});

test("ambiguous headings and completion boundaries invalidate the approved body", () => {
  for (const extra of ["# 02: Another", "**Done:** First\n**Done:** Second", "**Done:** First\n  **Priority:** P1"]) {
    assert.deepEqual(validateTickets({ "01-a.md": ticket("01") + extra }).tickets, [], extra);
  }
});

test("a shared predecessor waiting on the traversal stack is not an ancestor", () => {
  assert.deepEqual(validateTickets({
    "01-a.md": ticket("01", "02, 03"),
    "02-b.md": ticket("02"),
    "03-c.md": ticket("03", "02"),
  }).problems, []);
});

test("an interrupted producer holds shared integration while disjoint work proceeds", () => {
  const { tickets, problems } = validateTickets({
    "01-first.md": ticket("01"),
    "02-second.md": ticket("02", undefined, "**Integrate after:** 01"),
    "03-independent.md": ticket("03"),
    "04-manifest.md": ticket("04", "01, 02"),
    "05-combined-review.md": ticket("05", "03, 04"),
  });
  assert.deepEqual(problems, []);
  const evidence = new Map<string, "completed" | "integrated">();
  const queues = () => readiness(tickets, evidence);
  assert.deepEqual(queues().implement, ["01", "02", "03"]);
  evidence.set("02", "completed");
  evidence.set("03", "completed");
  assert.deepEqual(queues(), { implement: ["01"], integrate: ["03"] });
  evidence.set("03", "integrated");
  evidence.set("01", "completed");
  assert.deepEqual(queues(), { implement: ["04"], integrate: ["01"] });
  evidence.set("01", "integrated");
  evidence.set("04", "completed");
  assert.deepEqual(queues(), { implement: ["05"], integrate: ["02"] });
  evidence.set("02", "integrated");
  evidence.set("05", "completed");
  assert.deepEqual(queues().integrate, ["04"]);
  evidence.set("04", "integrated");
  assert.deepEqual(queues().integrate, ["05"]);
});

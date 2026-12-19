import assert from "node:assert/strict";
import { test } from "node:test";
const { rankedSkills, routingChecks, summarizeRouting } = await import(new URL("../../dist/hooks/telemetry/skill-insights.js", import.meta.url).href) as typeof import("../../hooks/telemetry/skill-insights.js");

test("skill ranking includes unused skills and separates calls, unattributed calls and reads", () => {
  const rows = rankedSkills([
    { kind: "skill-access", name: "writing", count: 8 },
    { kind: "skill", name: "design", count: 2 },
    { kind: "command", name: "dashboard", count: 90 },
  ], "reads");
  assert.equal(rows[0]?.name, "writing");
  assert.equal(rows[0]?.calls, 0);
  assert.equal(rows.find(row => row.name === "design")?.unknown, 2);
  assert.equal(rows.find(row => row.name === "engineering")?.calls, 0);
});

test("routing review retains inconclusive selections and excludes unrelated behavior failures", () => {
  const check = { category: "selection", outcome: "inconclusive", id: "router-selected", coverageId: "design/router", expected: "design", observed: "unknown" };
  const report = { schemaVersion: 1, trials: [{ caseId: "quick-edit", checks: [check, { ...check, category: "behavior", outcome: "fail" }] }] };
  assert.deepEqual(routingChecks(report), [{ ...check, caseId: "quick-edit" }]);
  assert.throws(() => routingChecks({ trials: [] }));
});

test("routing summaries keep failed and inconclusive checks separate by skill", () => {
  assert.deepEqual(summarizeRouting([
    { coverageId: "design/router", outcome: "pass" },
    { coverageId: "design/feature-work", outcome: "inconclusive" },
    { coverageId: "engineering/router", outcome: "fail" },
  ]), [
    { skill: "design", pass: 1, fail: 0, inconclusive: 1 },
    { skill: "engineering", pass: 0, fail: 1, inconclusive: 0 },
  ]);
});

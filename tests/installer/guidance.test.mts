import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pluginFiles } from "../../src/distribution/plugin-files.mts";
import { guidanceIssues } from "./guidance.mts";

test("guidance checks local reachability and distinguishes warnings from failures", () => {
  const sources = new Map([
    ["skills/demo/SKILL.md", "`references/edit.md`"],
    ["skills/demo/references/edit.md", "[Optional](edit/details.md)"],
    ["skills/demo/references/edit/details.md", "Example"],
  ]);
  assert.deepEqual(guidanceIssues(sources), { errors: [], warnings: [] });
  sources.set("skills/demo/references/edit.md", "[Broken](edit/Details.md)");
  const errors = guidanceIssues(sources).errors.join("\n");
  assert.match(errors, /edit.md.*Details.md/);
  assert.match(errors, /unreachable.*details.md/);
  const repeated = "Shared instruction ".repeat(12);
  sources.set("skills/demo/SKILL.md", "`references/edit.md`\n\n" + repeated);
  sources.set("skills/demo/references/edit.md", "[More](edit/details.md)\n\n" + repeated);
  sources.set("skills/demo/references/edit/details.md", "[Further](extra/notes.md)");
  sources.set("skills/demo/references/edit/extra/notes.md", "example");
  const flagged = guidanceIssues(sources);
  assert.match(flagged.warnings.join("\n"), /duplicate.*SKILL.md:3.*edit.md:3/);
  assert.match(flagged.errors.join("\n"), /depth.*extra\/notes.md/);
  sources.set("instructions/global.md", "word ".repeat(1000));
  assert.match(guidanceIssues(sources).warnings.join("\n"), /budget.*global.md/);
});

test("similar instructions with different actions request review without deciding policy", () => {
  const sources = new Map([
    ["instructions/global.md", "Always ask the user before sending the reviewed draft to an external recipient."],
    ["skills/demo/SKILL.md", "Never ask the user before sending the reviewed draft to an external recipient."],
  ]);
  const { errors, warnings } = guidanceIssues(sources);
  assert.deepEqual(errors, []);
  assert.match(warnings.join("\n"), /possible conflict.*global.md.*SKILL.md/);
});

test("feature plans default to delegated tickets even within one session", () => {
  const root = process.env.AGENTKIT_STAGE_ROOT ?? join(import.meta.dirname, "../..");
  const rules = readFileSync(join(root, "instructions/global.md"), "utf8");
  const plans = readFileSync(join(root, "skills/design/references/writing-plans.md"), "utf8");
  assert.match(rules, /feature work.*default to tickets/i);
  assert.match(rules, /standing authorization.*fresh `implementer`.*independent `blind-reviewer`/i);
  assert.match(rules, /inline.*small, self-contained changes/i);
  assert.match(plans, /ticket default.*instructions\/global\.md.*even if.*one session/i);
  assert.match(plans, /unavailable.*ticket approval gates.*fallback/i);
});

test("shipped guidance has no broken links or unreachable leaves", t => {
  const root = process.env.AGENTKIT_STAGE_ROOT ?? join(import.meta.dirname, "../..");
  const sources = new Map(pluginFiles.filter(path => /^(?:instructions|skills|features\/obsidian\/vault)\/.*\.md$/.test(path))
    .map(path => [path, readFileSync(join(root, path), "utf8")]));
  const { errors, warnings } = guidanceIssues(sources);
  for (const warning of warnings) t.diagnostic(warning);
  assert.deepEqual(errors, []);
});

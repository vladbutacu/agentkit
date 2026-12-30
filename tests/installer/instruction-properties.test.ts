import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { block, renderInstructions, stripInstructions } from "../../src/installer/instructions.mts";

const text = fc.array(fc.string({ unit: "grapheme" }), { maxLength: 8 })
  .map(lines => lines.join("\n"))
  .filter(value => !value.includes("<!-- agentkit:"));

test("appending and removing managed instructions restores personal text with normalized outer whitespace", () => {
  fc.assert(fc.property(text, text, (personal, rules) => {
    const installed = renderInstructions(personal, "rules.md", rules, "append");
    assert.ok(installed);
    assert.equal(renderInstructions(installed, "rules.md", rules, "append"), installed);
    assert.equal(stripInstructions(installed), personal.trim() ? personal.trimEnd().replace(/^\n+/, "") + "\n" : "");
  }));
});

test("updating managed instructions preserves both adjacent sections in every install mode", () => {
  fc.assert(fc.property(text, text, text, text, (before, after, oldRules, newRules) => {
    const prefix = `# Personal\n${before}\n`;
    const suffix = `# Project\n${after}\n`;
    const original = prefix + block("old.md", oldRules) + "\n" + suffix;
    const expected = prefix + block("new.md", newRules) + "\n" + suffix;
    for (const mode of ["keep", "append", "replace"] as const) {
      assert.equal(renderInstructions(original, "new.md", newRules, mode), expected);
    }
  }));
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the required validate check runs on PR creation, reopening, edits and updates", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/pr-title.yml", import.meta.url), "utf8")
    .replaceAll("\r\n", "\n");
  assert.match(workflow, /^on:\n  pull_request:\n    types: \[opened, reopened, edited, synchronize\]\n\n\S/m);
  assert.match(workflow, /^jobs:\n  validate:$/m);
});

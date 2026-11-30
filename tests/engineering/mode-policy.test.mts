import assert from "node:assert/strict";
import * as modePolicy from "../../hooks/engineering/mode-policy.mts";
import { test } from "node:test";

test("engineering mode policy exposes validation without exporting its mutable table", () => {
  assert.equal("isEngineeringMode" in modePolicy, true);
  assert.equal("levels" in modePolicy, false);
});

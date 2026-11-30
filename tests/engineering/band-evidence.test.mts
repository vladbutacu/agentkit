import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDefinitionScan } from "../../hooks/band/evidence.ts";

test("definition scans distinguish an empty index from grep failures", () => {
  assert.deepEqual(parseDefinitionScan(1, ""), new Map());
  assert.deepEqual(parseDefinitionScan(0, ""), new Map());
  assert.equal(parseDefinitionScan(2, "permission denied"), undefined);
});

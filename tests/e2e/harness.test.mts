import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import test from "node:test";
import { refuseOutside } from "./guard.mts";

test("the end-to-end harness refuses a home or state folder outside the test's temporary folder", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-harness-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  refuseOutside(root, { HOME: join(root, "home"), "state folder": join(root, "home", ".local", "state", "agentkit") });
  assert.throws(() => refuseOutside(root, { HOME: process.env.HOME ?? "/" }), /not inside the test's temporary folder/);
  assert.throws(() => refuseOutside(root, { "state folder": join(root, "..", "elsewhere") }), /state folder/);
  assert.throws(() => refuseOutside(root, { HOME: "" }), /unset/);
  assert.throws(() => refuseOutside(tmpdir(), { HOME: tmpdir() }), /not inside the temporary folder/);
  assert.throws(() => refuseOutside(join(parse(process.cwd()).root, "agentkit-nowhere"), {}), /not inside the temporary folder/);
});

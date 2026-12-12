import assert from "node:assert/strict";
import test from "node:test";
import { checkCoverage, compareElements, coveredIds, readBrowserTests, readInventory, scanControl, scanHtml, scanScript } from "./inventory-scan.mts";

const inventory = readInventory();

test("every interactive element in Control has an inventory entry", () => {
  const { unlisted, stale } = compareElements(scanControl(), inventory);
  assert.deepEqual(unlisted, [], "Add these elements to tests/e2e/inventory.json, with a browser test or a pending ticket");
  assert.deepEqual(stale, [], "Remove or rename these inventory elements, which the page no longer has");
});

test("every inventory entry has a browser test or names the ticket that will add one", () => {
  const { untested, pending, outgrown } = checkCoverage(inventory, readBrowserTests());
  assert.deepEqual(untested, [], "Name each entry in a browser test with covers(\"id\"), or mark it pending");
  assert.deepEqual(outgrown, [], "These entries have a browser test now: remove their pending marker");
  if (pending.length) console.log(`# Pending browser tests: ${pending.join(", ")}`);
});

test("inventory entries are complete and unique", () => {
  const ids = inventory.entries.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  const keys = inventory.entries.flatMap((entry) => entry.elements);
  assert.equal(new Set(keys).size, keys.length, "An element belongs to one entry");
  for (const entry of inventory.entries) {
    assert.ok(entry.behaviour.length > 10, `${entry.id} needs a behaviour`);
    assert.ok(entry.elements.length > 0, `${entry.id} needs elements`);
    if (entry.pending !== undefined) assert.match(entry.pending, /^0[3-7]$/, `${entry.id} pending must name ticket 03 to 07`);
  }
});

test("the scanner sees page elements and script-built elements", () => {
  assert.deepEqual(scanHtml('<a href="#x" data-nav="a/b">x</a><button id="go" type="button">Go</button><div role="switch"></div><span>no</span>'),
    ["dashboard.html:a[data-nav=a/b]", "dashboard.html:button#go", "dashboard.html:div"]);
  const source = 'function draw(doc) {\n  const b = node("button", "x");\n  const c = doc.createElement("input");\n  const d = createElement(code ? "code" : "a");\n  c.setAttribute("role", "switch");\n}\n';
  assert.deepEqual(scanScript("x.js", source), ["x.js:draw:button#1", "x.js:draw:input#1", "x.js:draw:a#1", "x.js:draw:role=switch#1"]);
});

test("an element added without an inventory entry fails the inventory check", () => {
  const keys = [...scanControl(), ...scanScript("control-ui.js", 'function newPanel() {\n  return node("button", "New");\n}\n')];
  assert.deepEqual(compareElements(keys, inventory).unlisted, ["control-ui.js:newPanel:button#1"]);
  const { stale } = compareElements(scanControl().filter((key) => key !== "dashboard.html:button#refresh"), inventory);
  assert.deepEqual(stale, ["dashboard.html:button#refresh"]);
});

test("an entry without a browser test fails the coverage check", () => {
  const entries = [{ id: "a.tested", area: "x", behaviour: "does a thing", elements: ["k1"] },
    { id: "b.missing", area: "x", behaviour: "does a thing", elements: ["k2"] },
    { id: "c.later", area: "x", pending: "03", behaviour: "does a thing", elements: ["k3"] },
    { id: "d.done", area: "x", pending: "04", behaviour: "does a thing", elements: ["k4"] }];
  const sources = ['test("a", async () => { covers("a.tested", "d.done"); });'];
  assert.deepEqual(coveredIds(sources), new Set(["a.tested", "d.done"]));
  assert.deepEqual(checkCoverage({ entries }, sources),
    { untested: ["b.missing"], pending: ["c.later (ticket 03)"], outgrown: ["d.done"] });
});

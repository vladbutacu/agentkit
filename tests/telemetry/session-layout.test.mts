import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("hooks/telemetry/dashboard.html", "utf8");

test("sessions prioritize metrics and the list, with secondary tools grouped", () => {
  const sessions = html.split('<div data-analytics-tab="sessions"')[1]!.split("</main>")[0]!;
  assert.doesNotMatch(sessions, /What each host reports/);
  const metrics = sessions.indexOf('id="metrics-title"');
  const list = sessions.indexOf('id="session-panel"');
  const tools = sessions.indexOf('<details class="session-tools"');
  assert.ok(metrics >= 0 && metrics < list && list < tools);
  for (const id of ["heat-chart", "eval-file", "usage-panel"]) {
    assert.ok(sessions.indexOf(`id="${id}"`) > tools, id);
  }
  for (const id of ["work-filter", "session-previous", "session-next", "eval-file"]) {
    assert.equal(sessions.split(`id="${id}"`).length, 2, id);
  }
});

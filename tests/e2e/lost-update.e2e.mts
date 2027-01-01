import type { APIRequestContext } from "@playwright/test";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import type { TelemetryEvent } from "../../hooks/telemetry/contracts.mts";
import { browserTest as test, covers, expect } from "./fixtures.mts";
import { startControl } from "./seed.mts";

async function headersFor(request: APIRequestContext, control: Awaited<ReturnType<typeof startControl>>) {
  const credential = new URL(control.launchUrl()).hash.slice("#launch-".length);
  const response = await request.post(`${control.origin}/api/session/exchange`, {
    headers: { origin: control.origin }, data: { credential }
  });
  expect(response.ok()).toBeTruthy();
  const { token } = await response.json();
  return { authorization: `Bearer ${token}`, origin: control.origin };
}

test("a successful route cannot hide a missing concurrency reference", async ({ page }) => {
  covers("analytics.turn-review");
  const control = await startControl();
  try {
    const directory = join(control.state, "telemetry");
    const db = new DatabaseSync(join(directory, "telemetry.sqlite"));
    db.exec("DELETE FROM events");
    db.close();
    const at = Date.now() - 10_000;
    const scope = { host: "codex", session: "lost-update", turnKey: "diagnosis",
      actorKey: "parent", role: "parent", attribution: "native", pluginVersion: "1.6.0" } as const;
    const events: TelemetryEvent[] = [
      { ...scope, at, kind: "turn", phase: "start" },
      { ...scope, at: at+1, kind: "skill", phase: "start", name: "engineering" },
      { ...scope, at: at+2, kind: "reference-read", name: "engineering/debugging", readEvidence: "access" },
      { ...scope, at: at+3, kind: "reference-read", name: "engineering/verification", readEvidence: "access" },
      { ...scope, at: at+4, kind: "turn", phase: "end" },
    ];
    writeEvents(events, directory);
    await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("Sample a turn");
    await page.locator("#turn-actor").selectOption("parent");
    for (const reference of ["engineering/debugging", "engineering/data-integrity"]) {
      await click("Add duty");
      await page.locator("#turn-groups fieldset").last().getByLabel("Required reference").selectOption(reference);
    }
    await page.locator("#turn-major").fill("1");
    await page.locator("#turn-minor").fill("6");
    await page.locator("#turn-patch").fill("0");
    await click("Save expectations");
    await expect(page.locator("#turn-evidence")).toBeHidden();
    await click("Reveal activity");
    await expect(page.locator("#turn-evidence-list")).toContainText("engineering/verification");
    await page.locator("[data-check='0']").selectOption("observed");
    await page.locator("[data-check='1']").selectOption("observed");
    const refused = page.waitForResponse(r => r.url().endsWith("/api/turn-review/assessment"));
    await click("Save assessment");
    expect((await refused).status()).toBe(400);
    await page.locator("[data-check='1']").selectOption("missing");
    await page.locator("[data-cause='1']").selectOption("ignored");
    await page.locator("[data-complete='1']").check();
    await page.locator("input[data-actor='1']").check();
    await page.locator("#turn-read-judgments select").filter({ visible: true }).selectOption("unnecessary");
    await page.locator("#turn-outcome").selectOption("failed");
    await page.locator("#turn-usefulness").selectOption("neutral");
    await click("Save assessment");
    await expect(page.locator("#turn-status")).toHaveText("Assessment saved.");
    await click("Review summaries");
    await expect(page.locator("#turn-summaries")).toContainText("task-need · 1 task · 1 of 2 found");
    const missing = page.locator("#turn-summaries section").filter({ hasText: "engineering/data-integrity" });
    await expect(missing).toContainText("1 missing");
    await expect(missing).toContainText("ignored: 1");
    await expect(missing).toContainText("failed 1");
    await expect(page.locator("#turn-summaries")).toContainText("engineering/verification");

    const headers = await headersFor(page.request, control);
    const response = await page.request.get(`${control.origin}/api/overview?host=codex&skill=engineering`, {
      headers
    });
    expect(response.ok()).toBeTruthy();
    const overview = await response.json();
    expect(overview.coverage.turn).toEqual({ matched: 1, total: 1 });
    expect(overview.routing).toContainEqual({ skill: "engineering", invocations: 1, followed: 1 });
  } finally {
    await control.close();
  }
});

test("legacy and unattributed activity cannot establish a versioned review", async ({ page }) => {
  covers("analytics.turn-review");
  const control = await startControl();
  try {
    const directory = join(control.state, "telemetry");
    const db = new DatabaseSync(join(directory, "telemetry.sqlite"));
    db.exec("DELETE FROM events");
    db.close();
    const at = Date.now() - 10_000;
    const scope = { host: "codex", session: "versioned", turnKey: "turn",
      actorKey: "parent", role: "parent", attribution: "native" } as const;
    writeEvents([
      { ...scope, at, kind: "turn", phase: "start" },
      { ...scope, at: at+1, kind: "skill", phase: "start", name: "engineering", pluginVersion: "1.6.0" },
      { ...scope, at: at+2, kind: "reference-read", name: "engineering/data-integrity", readEvidence: "access", pluginVersion: "1.5.0" },
      { ...scope, at: at+3, kind: "reference-read", name: "engineering/data-integrity", readEvidence: "access", pluginVersion: "1.6.0", attribution: "unknown" },
      { ...scope, at: at+4, kind: "turn", phase: "end" },
      { at: at+5, host: "codex", session: "legacy", kind: "skill", phase: "start", name: "engineering" },
      { at: at+6, host: "codex", session: "legacy", kind: "reference-read", name: "engineering/debugging" },
    ], directory);
    const headers = await headersFor(page.request, control);
    const get = await page.request.get(`${control.origin}/api/overview?host=codex&skill=engineering`, { headers });
    expect(get.ok()).toBeTruthy();
    const overview = await get.json();
    expect(overview.coverage.turn).toEqual({ matched: 1, total: 1 });
    expect(overview.coverage.versions.find((v: { id: string }) => v.id === "1.6.0").turn)
      .toEqual({ matched: 0, total: 1 });
    expect(overview.coverage.versions.find((v: { id: string }) => v.id === "unknown").turn.total).toBe(0);
    const post = (path: string, data: unknown) => page.request.post(`${control.origin}/api/turn-review/${path}`, { headers, data });
    const sample = await (await post("sample", { cohort: "random" })).json();
    const expectation = { certainty: "known", actor: "parent", version: "1.6.0",
      groups: [{ duty: "written", refs: ["engineering/data-integrity"] }], optional: [] };
    const saved = await page.request.put(`${control.origin}/api/turn-review/expectation`, {
      headers, data: { id: sample.id, revision: sample.revision, expectation }
    });
    expect(saved.ok()).toBeTruthy();
    const { revision } = await saved.json();
    const reveal = await post("reveal", { id: sample.id, revision });
    expect(reveal.ok()).toBeTruthy();
    const revealed = await reveal.json();
    const assessment = { checks: ["observed"], cause: "unknown", outcome: "unclear", usefulness: "unknown" };
    const assess = (value: unknown) => page.request.put(`${control.origin}/api/turn-review/assessment`, {
      headers, data: { id: sample.id, revision: revealed.revision, assessment: value }
    });
    expect((await assess(assessment)).status()).toBe(400);
    expect((await assess({ ...assessment, checks: ["unknown"] })).ok()).toBeTruthy();
  } finally {
    await control.close();
  }
});

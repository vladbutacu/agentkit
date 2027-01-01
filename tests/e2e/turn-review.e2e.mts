import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import { covers, expect, test } from "./fixtures.mts";

test("task review hides activity until expectations are saved and preserves the assessment", async ({ page, control }) => {
  covers("analytics.turn-review");
  const at = Date.now() - 10_000;
  writeEvents([
    {at,host:"codex",session:"review-session",kind:"turn",phase:"start",turnKey:"turn",attribution:"native"},
    {at:at+1,host:"codex",session:"review-session",kind:"reference-read",name:"engineering/debugging",turnKey:"turn",actorKey:"parent",role:"parent",attribution:"native",readEvidence:"access"},
    {at:at+2,host:"codex",session:"review-session",kind:"turn",phase:"end",turnKey:"turn",attribution:"native"}
  ],join(control.state,"telemetry"));
  const activity: string[] = [];
  page.on("request",r => { if (/\/api\/(overview|session)(?:\?|$)/.test(r.url())) activity.push(r.url()); });
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  await expect(page.getByRole("heading",{name:"Review completed tasks"})).toBeVisible();
  await expect(page.locator("#filters")).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  const bottoms = () => page.locator("#turn-cohort, #turn-sample, #turn-refresh").evaluateAll(
    controls => controls.map(control => Math.round(control.getBoundingClientRect().bottom))
  );
  const desktop = page.viewportSize()!;
  expect(new Set(await bottoms()).size).toBe(1);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const [cohort, sample, summaries] = await bottoms();
    expect(sample).toBe(cohort);
    expect(summaries).toBeGreaterThan(sample!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize(desktop);
  await page.getByRole("button",{name:"Review summaries"}).click();
  await expect(page.locator("#turn-status")).toHaveText("No blind assessments yet.");
  await page.getByRole("button",{name:"Sample a turn"}).click();
  await expect(page.locator("#turn-heading")).toBeFocused();
  await expect(page.locator("#turn-evidence")).toBeHidden();
  await page.locator("#turn-actor").selectOption("parent");
  await page.getByRole("button",{name:"Add duty"}).click();
  const duty = page.locator("#turn-groups fieldset").first();
  await duty.getByLabel("Required reference").selectOption("engineering/debugging");
  await page.getByRole("button",{name:"Save expectations"}).click();
  await expect(page.getByRole("button",{name:"Reveal activity"})).toBeVisible();
  await expect(page.locator("#turn-evidence")).toBeHidden();
  await page.getByRole("button",{name:"Reveal activity"}).click();
  await expect(page.locator("#turn-evidence-list")).toContainText("engineering/debugging");
  await page.locator("#turn-checks select[data-check]").selectOption("observed");
  await page.getByRole("button",{name:"Save assessment"}).click();
  await expect(page.locator("#turn-status")).toHaveText("Assessment saved.");
  await page.getByRole("button",{name:"Review summaries"}).click();
  await expect(page.locator("#turn-summaries")).toContainText("100%");
  const db = new DatabaseSync(join(control.state,"telemetry","telemetry.sqlite"));
  db.exec("UPDATE turn_reviews SET expires=0");
  db.close();
  await page.getByRole("button",{name:/^Review [a-f0-9]{8}$/}).first().click();
  await expect(page.locator("#turn-status")).toHaveText("This review is read only.");
  await expect(page.locator("#turn-checks select[data-check]")).toHaveValue("observed");
  await expect(page.locator("#turn-outcome")).toBeDisabled();
  await expect(page.getByRole("button",{name:"Save assessment"})).toBeHidden();
  expect(activity).toEqual([]);
});

test("a delegated read without a duty can be classified and restored", async ({ page, control }) => {
  covers("analytics.turn-review");
  const at = Date.now() - 10_000;
  writeEvents([
    {at,host:"codex",session:"delegated-review",kind:"turn",phase:"start",turnKey:"turn",attribution:"native"},
    {at:at+1,host:"codex",session:"delegated-review",kind:"reference-read",name:"engineering/debugging",turnKey:"turn",actorKey:"child",role:"subagent",attribution:"native",readEvidence:"access"},
    {at:at+2,host:"codex",session:"delegated-review",kind:"reference-read",name:"engineering/code-review",turnKey:"turn",actorKey:"sibling",role:"subagent",attribution:"native",readEvidence:"mention"},
    {at:at+3,host:"codex",session:"delegated-review",kind:"turn",phase:"end",turnKey:"turn",attribution:"native"}
  ],join(control.state,"telemetry"));
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  await page.getByRole("button",{name:"Sample a turn"}).click();
  await page.locator("#turn-none").check();
  await page.getByRole("button",{name:"Save expectations"}).click();
  await page.getByRole("button",{name:"Reveal activity"}).click();
  await page.locator("#turn-read-judgments select").selectOption("unnecessary");
  await page.locator("#turn-save-assess").click();
  await expect(page.locator("#turn-status")).toContainText("Match and verify");
  await page.getByLabel(/Match recorded child/).first().selectOption("subagent-1");
  await page.locator("#turn-save-assess").click();
  await expect(page.locator("#turn-status")).toContainText("Verify each child");
  await page.getByLabel(/I verified this child/).first().check();
  await page.getByLabel(/Match recorded child/).last().selectOption("subagent-1");
  await page.getByLabel(/I verified this child/).last().check();
  await page.locator("#turn-save-assess").click();
  await expect(page.locator("#turn-status")).toContainText("different actor");
  await page.getByLabel(/Match recorded child/).last().selectOption("subagent-2");
  await page.locator("#turn-read-judgments select").selectOption("unnecessary");
  await page.getByRole("button",{name:"Save assessment"}).click();
  await expect(page.locator("#turn-status")).toHaveText("Assessment saved.");
  await page.getByRole("button",{name:"Review summaries"}).click();
  await expect(page.locator("#turn-summaries")).toContainText("1 unnecessary");
  await page.locator("#turn-summaries p").filter({hasText:"none ·"}).getByRole("button").last().click();
  await expect(page.locator("#turn-status")).toHaveText("Review opened.");
  await expect(page.locator("#turn-read-judgments select")).toHaveValue("unnecessary");
});

test("reviewing a missing link preserves alternatives and excludes later expectation edits", async ({ page, control }) => {
  covers("analytics.turn-review");
  const at = Date.now() - 10_000;
  const scope = { host: "codex", session: "link-review", turnKey: "link", attribution: "native" } as const;
  writeEvents([
    { ...scope, at, kind: "turn", phase: "start" },
    { ...scope, at: at+1, kind: "turn", phase: "end" },
  ], join(control.state, "telemetry"));
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const status = page.locator("#turn-status");
  await click("Sample a turn");
  await click("Save expectations");
  await expect(status).toContainText("Add a duty");
  await click("Add duty");
  await page.locator("#turn-none").check();
  await click("Save expectations");
  await expect(status).toContainText("Remove duties");
  await page.locator("#turn-none").uncheck();
  await page.locator("#turn-major").fill("1");
  await click("Save expectations");
  await expect(status).toContainText("all three version");
  await page.locator("#turn-minor").fill("6");
  await page.locator("#turn-patch").fill("0");
  await click("Remove duty");
  await click("Add duty");
  await page.getByLabel("Duty source").selectOption("intended");
  await page.locator("#turn-groups").getByLabel("Responsible actor").selectOption("parent");
  await page.getByLabel("Required reference").selectOption("engineering/data-integrity");
  await page.getByLabel(/Intended entry/).selectOption("engineering/debugging");
  await click("Add alternative");
  await click("Remove alternative");
  await click("Add alternative");
  await page.locator("#turn-groups label").filter({ hasText: "Acceptable alternative" }).locator("select").selectOption("engineering/code-review");
  await click("Add optional reference");
  await click("Remove optional reference");
  await click("Add optional reference");
  await page.locator("#turn-optionals select").selectOption("engineering/verification");
  await click("Save expectations");
  await click("Reveal activity");
  await expect(page.locator("#turn-evidence-list")).toContainText("No recorded");
  await page.locator("[data-check]").selectOption("missing");
  await page.locator("[data-cause]").selectOption("link");
  await page.locator("[data-complete]").check();
  await page.locator("input[data-actor]").check();
  await click("Save assessment");
  await expect(status).toHaveText("Assessment saved.");
  await click("Review summaries");
  await expect(page.locator("#turn-summaries")).toContainText("task-need · 1 task · 0 of 1 found");
  const section = page.locator("#turn-summaries section").filter({ hasText: "engineering/data-integrity" });
  await section.locator("p").filter({ hasText: "link: 1" }).getByRole("button").click();
  await expect(status).toHaveText("Review opened.");
  await expect(page.locator("#turn-groups label").filter({ hasText: "Acceptable alternative" }).locator("select")).toHaveValue("engineering/code-review");
  await expect(page.locator("#turn-optionals select")).toHaveValue("engineering/verification");
  await click("Save expectations");
  await expect(status).toContainText("outside the blind cohort");
  await click("Reveal activity");
  await click("Save assessment");
  await expect(status).toHaveText("Assessment saved.");
  await click("Review summaries");
  await expect(page.locator("#turn-summaries")).toContainText("Excluded after edits: 1");
  await click("Sample a turn");
  await expect(status).toContainText("No unsampled");
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page.locator("#updated")).not.toHaveText("loading");
  await page.getByRole("link", { name: "Task review" }).click();
  await expect(page.locator("#filters")).toBeHidden();
});

test("partial evidence keeps unknowns visible and only matching version reads can be judged", async ({ page, control }) => {
  covers("analytics.turn-review");
  const at = Date.now() - 10_000;
  const scope = { host: "codex", session: "partial-review", turnKey: "partial", attribution: "native" } as const;
  const read = { ...scope, kind: "reference-read", name: "engineering/debugging", actorKey: "p",
    role: "parent", pluginVersion: "1.6.0", readEvidence: "access" } as const;
  writeEvents([
    { ...scope, at, kind: "turn", phase: "start" },
    { ...read, at: at+1, name: "engineering/data-integrity", pluginVersion: "1.5.0" },
    { ...read, at: at+2, name: undefined, readEvidence: "unresolved" },
    ...Array.from({ length: 199 }, (_, i) => ({ ...read, at: at+3+i })),
    { ...scope, at: at+210, kind: "turn", phase: "end" },
  ], join(control.state, "telemetry"));
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  const click = (id: string) => page.locator("#turn-" + id).click();
  await click("sample");
  await page.locator("#turn-none").check();
  await page.locator("#turn-major").fill("1");
  await page.locator("#turn-minor").fill("6");
  await page.locator("#turn-patch").fill("0");
  await click("optional");
  await page.locator("#turn-optionals select").selectOption("engineering/debugging");
  await click("save-expect");
  await click("reveal");
  await expect(page.locator("#turn-evidence-list")).toContainText("Activity is truncated");
  await expect(page.locator("#turn-evidence-list")).toContainText("Unresolved reference");
  const choice = page.locator("#turn-read-judgments select");
  await expect(choice).toHaveCount(1);
  await expect(choice.locator("option")).toHaveText(["unclassified", "helpful", "optional"]);
  await choice.selectOption("optional");
  await click("save-assess");
  await expect(page.locator("#turn-status")).toHaveText("Assessment saved.");
  await click("refresh");
  await expect(page.locator("#turn-summaries")).toContainText("197 repeats");
  await expect(page.locator("#turn-summaries p").filter({hasText:"197 repeats"})).toContainText("1.6.0");
});

test("inactive forms cannot write and overlapping requests cannot claim two samples", async ({ page, control }) => {
  covers("analytics.turn-review");
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  const result = await page.evaluate(async () => {
    const url = new URL("/turn-review-ui.js", location.href).href;
    const { startTurnReview } = await import(url);
    const doc = document.implementation.createHTMLDocument();
    const calls: string[] = [];
    const unavailable = async (path: string) => { calls.push(path); throw "offline"; };
    startTurnReview(doc, unavailable);
    const root = document.getElementById("turn-review")!.cloneNode(true) as HTMLElement;
    doc.body.append(root);
    startTurnReview(doc, unavailable);
    const element = (id: string) => doc.getElementById("turn-" + id)!;
    for (const id of ["expect", "assess"]) {
      element(id).dispatchEvent(new Event("submit", { cancelable: true }));
      await Promise.resolve();
    }
    element("assess").dispatchEvent(new Event("change"));
    element("reveal").click();
    await Promise.resolve();
    element("sample").click();
    element("sample").click();
    await new Promise(resolve => requestAnimationFrame(resolve));
    const status = element("status").textContent;
    element("actor").remove();
    let error = "";
    try { startTurnReview(doc, unavailable); } catch (e) { error = String(e); }
    return { calls, status, error };
  });
  expect(result.calls).toEqual(["/api/turn-review/catalog"]);
  expect(result.status).toBe("Could not review this turn.");
  expect(result.error).toContain("Missing review control");
});

test("incomplete boundaries disclose no reads and review inputs stay bounded", async ({ page, control }) => {
  covers("analytics.turn-review");
  writeEvents([{ host: "codex", session: "clipped", turnKey: "clipped", attribution: "native",
    at: Date.now() - 1000, kind: "turn", phase: "end" }], join(control.state, "telemetry"));
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  await page.locator("#turn-sample").click();
  await expect(page.locator("#turn-heading")).toBeVisible();
  await page.evaluate(() => {
    const add = (button: HTMLElement) => { for (let i = 0; i < 17; i++) button.click(); };
    add(document.getElementById("turn-add")!);
    add(document.getElementById("turn-optional")!);
    add(document.querySelector<HTMLButtonElement>("#turn-groups button")!);
  });
  await expect(page.locator("#turn-groups fieldset")).toHaveCount(16);
  await expect(page.locator("#turn-optionals select")).toHaveCount(16);
  await expect(page.locator("#turn-groups fieldset").first().getByLabel("Acceptable alternative")).toHaveCount(15);
  await page.evaluate(() => {
    for (const button of document.querySelectorAll<HTMLButtonElement>("#turn-work button")) {
      if (button.textContent?.startsWith("Remove")) button.click();
    }
  });
  await page.locator("#turn-certainty").selectOption("uncertain");
  await page.locator("#turn-save-expect").click();
  await page.locator("#turn-reveal").click();
  await expect(page.locator("#turn-evidence-list")).toContainText("Turn boundaries are unclear");
  await page.locator("#turn-save-assess").click();
  await expect(page.locator("#turn-status")).toHaveText("Assessment saved.");
});

test("reopening delegated reviews restores child bindings and the saved cause", async ({ page, control }) => {
  covers("analytics.turn-review");
  const { sampleTurn, saveTurnExpectation, revealTurn, assessTurn } = await import("../../hooks/telemetry/turn-review-store.mts");
  const dir = join(control.state, "telemetry");
  const at = Date.now() - 10_000;
  const refs = ["engineering/debugging"];
  for (const session of ["child-review-a", "child-review-b"]) {
    const scope = { host: "codex", session, turnKey: "t", attribution: "native" } as const;
    writeEvents([
      { ...scope, at, kind: "turn", phase: "start" },
      { ...scope, at: at+1, kind: "reference-read", name: refs[0]!, role: "subagent", actorKey: "child", readEvidence: "access" },
      { ...scope, at: at+2, kind: "turn", phase: "end" },
    ], dir);
    const { id } = sampleTurn("targeted", dir)!;
    const actor = "subagent-1";
    saveTurnExpectation(id, 0, { certainty: "known", actor, version: null,
      groups: [{ duty: "written", refs }], optional: [] }, refs, dir);
    const token = revealTurn(id, 1, dir).evidence[0]!.actor;
    assessTurn(id, 2, { checks: ["observed"], bindings: [{ token, actor }], verifiedActors: [actor],
      cause: "unknown", outcome: "passed", usefulness: "helpful" }, dir);
  }
  await page.goto(`${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`);
  await page.locator("#turn-refresh").click();
  await expect(page.locator("#turn-summaries")).toContainText("2 tasks");
  await page.locator("#turn-summaries section").filter({hasText:"targeted"}).getByRole("button").first().click();
  await expect(page.getByLabel(/Match recorded child/)).toHaveValue("subagent-1");
  await expect(page.locator("#turn-read-judgments select")).toBeHidden();
  await expect(page.locator("[data-cause]")).toHaveValue("unknown");
});

test("unfinished reviews can be resumed without revealing activity or resampling revealed turns", async ({ page, control }) => {
  covers("analytics.turn-review");
  const at = Date.now() - 10_000;
  writeEvents([
    {at,host:"codex",session:"interrupted",kind:"turn",phase:"start",turnKey:"turn",attribution:"native"},
    {at:at+1,host:"codex",session:"interrupted",kind:"reference-read",name:"engineering/debugging",turnKey:"turn",actorKey:"parent",role:"parent",attribution:"native",readEvidence:"access"},
    {at:at+2,host:"codex",session:"interrupted",kind:"turn",phase:"end",turnKey:"turn",attribution:"native"}
  ],join(control.state,"telemetry"));
  const launch = () => `${control.origin}/?view=analytics&tab=review${new URL(control.launchUrl()).hash}`;
  await page.goto(launch());
  await page.getByRole("button",{name:"Sample a turn"}).click();
  await page.locator("#turn-none").check();
  await page.getByRole("button",{name:"Save expectations"}).click();
  await expect(page.getByRole("button",{name:"Reveal activity"})).toBeVisible();
  await page.goto(launch());
  await page.getByRole("button",{name:"Review summaries"}).click();
  await page.getByRole("button",{name:/^Resume [a-f0-9]{8}$/}).click();
  await expect(page.locator("#turn-evidence")).toBeHidden();
  await page.getByRole("button",{name:"Reveal activity"}).click();
  await expect(page.locator("#turn-evidence-list")).toContainText("engineering/debugging");
  const db = new DatabaseSync(join(control.state,"telemetry","telemetry.sqlite"));
  db.exec("UPDATE turn_reviews SET expires=0");
  db.close();
  await page.goto(launch());
  await page.getByRole("button",{name:"Review summaries"}).click();
  await expect(page.getByRole("heading",{name:"Revealed reviews awaiting assessment"})).toBeVisible();
  await page.getByRole("button",{name:/^Resume [a-f0-9]{8}$/}).click();
  await expect(page.locator("#turn-status")).toContainText("unfinished review expired");
  await page.getByRole("button",{name:"Sample a turn"}).click();
  await expect(page.locator("#turn-status")).toHaveText("No unsampled retained turns are available.");
});

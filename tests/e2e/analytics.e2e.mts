import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { skillNames, type Host, type TelemetryEvent } from "../../hooks/telemetry/contracts.mts";
import { readEvents, writeEvents } from "../../hooks/telemetry/store.mts";
import { covers, expect, test } from "./fixtures.mts";

// The tests run in order on one seeded home. The seed gives every client two sessions that used a skill.
// The extra sessions below cover the cases the seed lacks: work without a skill call, a file read
// without a call, and a session long enough to need a second page of events.
test.describe.configure({ mode: "serial" });
test.use({ locale: "en-US", timezoneId: "UTC", viewport: { width: 1440, height: 900 } });

const day = 86_400_000;
const hostNames: Record<Host, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", kiro: "Kiro", crew: "Kiro Crew", pi: "Pi", opencode: "OpenCode", kilo: "Kilo", vibe: "Mistral Vibe", freehand: "Freehand" };
const hostIds = Object.keys(hostNames) as Host[];
const noEvidence = { host: "codex", session: "aa00000000000001", at: 0 } as const;
const readsOnly = { host: "kiro", session: "bb00000000000002", at: 0 } as const;
const longSession = { host: "pi", session: "cc00000000000003", toolCalls: 130 } as const;
// The page clock is held at this moment, so a run that crosses midnight UTC still sees one "today".
let pinned = Date.now();
const today = () => Math.floor(pinned / day) * day;
const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);
const tipDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

let telemetry = "";
let extraStart = 0;

test.beforeAll(async ({ control }) => {
  telemetry = join(control.state, "telemetry");
  pinned = Date.now();
  extraStart = pinned - 10 * 60_000;
  const at = extraStart;
  const events: TelemetryEvent[] = [
    { at, host: noEvidence.host, session: noEvidence.session, kind: "session", phase: "start" },
    { at: at + 5_000, host: noEvidence.host, session: noEvidence.session, kind: "turn", phase: "end", key: "n1", durationMs: 20_000, tokens: 500 },
    { at: at + 6_000, host: noEvidence.host, session: noEvidence.session, kind: "tool", phase: "end", name: "shell", outcome: "failure", durationMs: 700 },
    { at: at + 1_000, host: readsOnly.host, session: readsOnly.session, kind: "session", phase: "start" },
    { at: at + 2_000, host: readsOnly.host, session: readsOnly.session, kind: "skill-access", name: "design" },
    { at: at + 7_000, host: readsOnly.host, session: readsOnly.session, kind: "turn", phase: "end", key: "r1", durationMs: 70_000 },
    { at: at + 2_000, host: longSession.host, session: longSession.session, kind: "session", phase: "start" },
  ];
  for (let n = 0; n < longSession.toolCalls; n++) {
    events.push({ at: at + 10_000 + n * 1_000, host: longSession.host, session: longSession.session, kind: "tool", phase: "end", name: "shell", outcome: "success", durationMs: 800 });
  }
  writeEvents(events, telemetry);
});

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(pinned);
});

// What the page should show, worked out from the events on disk rather than copied from the page.
type Window = { since?: number; until?: number };
const allEvents = () => readEvents({}, telemetry);
const inWindow = (events: TelemetryEvent[], { since, until }: Window, host?: string) =>
  events.filter((event) => (since === undefined || event.at >= since) && (until === undefined || event.at < until) && (!host || event.host === host));
const activity = (event: TelemetryEvent) => event.kind === "reference-read" || event.kind === "subagent-reference"
  ? event.name?.split("/", 1)[0] : event.kind === "skill" || event.kind === "skill-access" ? event.name : undefined;
const rangeWindow = (range: "1" | "7" | "30" | "90" | "all"): Window => range === "all" ? {} : { since: (today() / day + 1 - Number(range)) * day };
const dayWindow = (from: number, to: number): Window => ({ since: from, until: to + day });

function expected(window: Window, { host, skill }: { host?: string; skill?: string } = {}) {
  const events = inWindow(allEvents(), window, host);
  const counts = (name?: string) => !skill || name === skill;
  const active = new Set<string>();
  const perHost = new Map<string, Set<string>>();
  for (const event of events) {
    const name = activity(event);
    if (counts(name)) {
      active.add(`${event.host}:${event.session}`);
      perHost.set(event.host, (perHost.get(event.host) ?? new Set()).add(`${event.host}:${event.session}`));
    }
  }
  const invocations = events.filter((event) => event.kind === "skill" && event.name && counts(event.name));
  const references = events.filter((event) => event.kind === "reference-read" && event.name && counts(activity(event)));
  const sessionKeys = new Set(events.map((event) => `${event.host}:${event.session}`));
  return { events, sessions: active.size, perHost, skills: invocations.length, references: references.length, invocations,
    distinctReferences: new Set(references.map((event) => event.name)).size,
    listed: skill ? new Set(events.filter((event) => activity(event) === skill).map((event) => `${event.host}:${event.session}`)).size : sessionKeys.size };
}

const percent = (now: number, before: number) => {
  if (!before) return undefined;
  const value = (now - before) / before;
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(Math.round(value * 100))}%`;
};

/** Opens an Analytics tab with a fresh launch credential and waits for the first load. */
async function open(page: Page, origin: string, launchUrl: string, tab = "overview", extra = ""): Promise<void> {
  await page.goto(`${origin}/?view=analytics&tab=${tab}${extra}${new URL(launchUrl).hash}`);
  await expect(page.locator("#updated")).not.toHaveText("loading");
  await expect(page.locator("#notice")).toHaveText("");
}

const number = async (locator: Locator) => Number((await locator.innerText()).replaceAll(",", ""));
const kpi = (page: Page) => ({ sessions: page.locator("#session-count"), skills: page.locator("#skill-count"), reads: page.locator("#read-count") });

async function pressedRange(page: Page): Promise<string[]> {
  return page.locator("#range button[aria-pressed=true]").allInnerTexts();
}

test("the page clock is held at one moment, so a run across midnight UTC sees one today", async ({ page, control }) => {
  await open(page, control.origin, control.launchUrl());
  expect(await page.evaluate(() => Date.now())).toBe(pinned);
  expect(await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => resolve(Date.now()))))).toBe(pinned);
});

test("the tabs show their own panels and keep the address", async ({ page, control }) => {
  covers("nav.links");
  await open(page, control.origin, control.launchUrl());
  const tabs = [["overview", "Overview", "#session-chart"], ["skills", "Skills", "#skill-table"], ["references", "References", "#reference-rows"], ["sessions", "Sessions", "#session-panel"]] as const;
  const visit = async (link: (tab: string, name: string) => Locator) => {
    for (const [tab, name, probe] of [...tabs, tabs[0]]) {
      await link(tab, name).click();
      await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
      await expect(link(tab, name)).toHaveAttribute("aria-current", "page");
      await expect(page.locator(`[data-analytics-tab=${tab}]`)).toBeVisible();
      await expect(page.locator(probe)).toBeVisible();
      for (const other of tabs.filter(([id]) => id !== tab)) await expect(page.locator(`[data-analytics-tab=${other[0]}]`)).toBeHidden();
    }
  };
  await visit((tab) => page.locator(`.tabs a[data-nav="analytics/${tab}"]`));
  await page.setViewportSize({ width: 390, height: 844 });
  await visit((_tab, name) => page.getByRole("navigation", { name: "Analytics pages" }).getByRole("link", { name }));
});

test("each time range shows the numbers the events imply", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  expect(await pressedRange(page)).toEqual(["30 days"]);
  const cases = [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["all", "All time"]] as const;
  for (const [range, name] of cases) {
    await page.locator(`#range button[data-range="${range}"]`).click();
    const want = expected(rangeWindow(range));
    await expect(kpi(page).sessions).toHaveText(String(want.sessions));
    await expect(kpi(page).skills).toHaveText(String(want.skills));
    await expect(kpi(page).reads).toHaveText(`${want.references} reference reads`);
    expect(await pressedRange(page)).toEqual([name]);
    await expect(page.locator("#range-custom")).toHaveAttribute("aria-pressed", "false");
  }
  // The seed puts sessions up to 13 days back, so 7 days must show fewer than 30.
  expect(expected(rangeWindow("7")).sessions).toBeLessThan(expected(rangeWindow("30")).sessions);
  await page.locator('#range button[data-range="1"]').click();
  const wantToday = expected(rangeWindow("1"));
  await expect(kpi(page).sessions).toHaveText(String(wantToday.sessions));
  expect(await pressedRange(page)).toEqual(["Today"]);
  await expect(page.locator("#chart-table tr")).not.toHaveCount(30);
  await expect(page.locator("#trend-title")).toHaveText("Skill invocations per hour");
});

test("the client and skill filters change the numbers and combine", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  const options = await page.locator("#host option").allInnerTexts();
  expect(options).toEqual(["All clients", ...[...hostIds].sort().map((id) => hostNames[id])]);
  await page.locator("#host").selectOption("codex");
  const codex = expected(rangeWindow("30"), { host: "codex" });
  await expect(kpi(page).sessions).toHaveText(String(codex.sessions));
  await expect(kpi(page).skills).toHaveText(String(codex.skills));
  await expect(page.locator("#session-breakdown")).toHaveText("All in Codex");
  await expect(page.locator("#session-legend button")).toHaveText(["Codex"]);
  await page.locator("#skill-filter").selectOption("design");
  const both = expected(rangeWindow("30"), { host: "codex", skill: "design" });
  await expect(kpi(page).sessions).toHaveText(String(both.sessions));
  await expect(kpi(page).skills).toHaveText(String(both.skills));
  await page.locator("#host").selectOption("");
  const design = expected(rangeWindow("30"), { skill: "design" });
  await expect(kpi(page).sessions).toHaveText(String(design.sessions));
  await expect(kpi(page).skills).toHaveText(String(design.skills));
  await page.locator("#skill-filter").selectOption("");
  const all = expected(rangeWindow("30"));
  await expect(kpi(page).skills).toHaveText(String(all.skills));
  // Cursor does not report agent selections, so that option is unavailable for it.
  await page.locator("#host").selectOption("cursor");
  await expect(page.locator('#action-kind option[value="agent"]')).toBeDisabled();
  await page.locator("#host").selectOption("");
  await expect(page.locator('#action-kind option[value="agent"]')).toBeEnabled();
});

test("the custom date popover opens under its button and applies, validates and closes", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  const custom = page.locator("#range-custom");
  const picker = page.locator("#range-picker");
  const anchors = [page.locator("h1:visible").first(), page.locator("#notice"), page.locator(".kpi").first()];
  const place = async () => ({ boxes: await Promise.all(anchors.map((anchor) => anchor.boundingBox())),
    scroll: await page.evaluate(() => [window.scrollX, window.scrollY, document.documentElement.scrollHeight, document.documentElement.scrollWidth]) });
  // On a phone the popover is laid out differently, so both widths are checked.
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    const before = await place();
    await custom.click();
    await expect(picker).toBeVisible();
    await expect(custom).toHaveAttribute("aria-expanded", "true");
    const button = (await custom.boundingBox())!;
    const popover = (await picker.boundingBox())!;
    expect(popover.y, `${size.width}px: below the button`).toBeGreaterThanOrEqual(button.y + button.height - 1);
    expect(popover.x, `${size.width}px: starts before the button ends`).toBeLessThan(button.x + button.width + 1);
    expect(popover.x + popover.width, `${size.width}px: ends after the button starts`).toBeGreaterThan(button.x - 1);
    expect(popover.x + popover.width, `${size.width}px: inside the window`).toBeLessThanOrEqual(size.width + 1);
    expect(await place(), `${size.width}px: the page stays put`).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
  }
  const before = await place();
  await custom.click();
  await expect(picker).toBeVisible();
  const from = isoDay(today() - 20 * day);
  const to = isoDay(today() - 10 * day);
  await page.locator("#range-from").fill(to);
  await page.locator("#range-to").fill(from);
  await page.locator("#range-apply").click();
  await expect(page.locator("#range-error")).toHaveText("Choose a range of up to 10 years ending today or earlier.");
  await expect(picker).toBeVisible();
  await page.locator("#range-from").fill(from);
  await page.locator("#range-to").fill(to);
  await page.locator("#range-apply").click();
  await expect(picker).toBeHidden();
  await expect(page.locator("#range-error")).toHaveText("");
  await expect(custom).toHaveAttribute("aria-pressed", "true");
  await expect(custom).toHaveAttribute("aria-expanded", "false");
  expect(await pressedRange(page)).toEqual(["Custom"]);
  const want = expected(dayWindow(today() - 20 * day, today() - 10 * day));
  await expect(kpi(page).sessions).toHaveText(String(want.sessions));
  await expect(kpi(page).skills).toHaveText(String(want.skills));
  expect(await place()).toEqual(before);

  await custom.click();
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await custom.click();
  await page.locator("h1:visible").first().click();
  await expect(picker).toBeHidden();
  await page.locator('#range button[data-range="7"]').click();
  await expect(custom).toHaveAttribute("aria-pressed", "false");
  await expect(kpi(page).sessions).toHaveText(String(expected(rangeWindow("7")).sessions));
});

test("the arrows move the window and zoom out widens it", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  const forward = page.locator("#range-forward");
  const inputs = async () => [await page.locator("#range-from").inputValue(), await page.locator("#range-to").inputValue()];
  await expect(forward).toBeDisabled();
  await expect(page.locator("#range-back")).toBeEnabled();
  await page.locator("#range-back").click();
  // 30 days back from the last day: the window of the 30 days before the current one.
  expect(await inputs()).toEqual([isoDay(today() - 59 * day), isoDay(today() - 30 * day)]);
  await expect(page.locator("#range-custom")).toHaveAttribute("aria-pressed", "true");
  await expect(forward).toBeEnabled();
  const earlier = expected(dayWindow(today() - 59 * day, today() - 30 * day));
  await expect(kpi(page).sessions).toHaveText(String(earlier.sessions));
  expect(earlier.sessions).toBe(0);
  await forward.click();
  expect(await inputs()).toEqual([isoDay(today() - 29 * day), isoDay(today())]);
  await expect(forward).toBeDisabled();
  await expect(kpi(page).sessions).toHaveText(String(expected(dayWindow(today() - 29 * day, today())).sessions));
  await page.locator("#range-zoom").click();
  expect(await inputs()).toEqual([isoDay(today() - 59 * day), isoDay(today())]);
  await page.locator('#range button[data-range="all"]').click();
  await expect(page.locator("#range-back")).toBeDisabled();
  await expect(page.locator("#range-zoom")).toBeDisabled();
  await expect(forward).toBeDisabled();
});

test("refresh reloads the numbers and the stamp", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  const requests: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname === "/api/overview") requests.push(request.url()); });
  const sessions = expected(rangeWindow("30")).sessions;
  const extra = { at: pinned - 30_000, host: "freehand", session: "dd00000000000004", kind: "skill", name: "audit", origin: "manual" } as const;
  writeEvents([extra], telemetry);
  await expect(page.locator("#refresh")).toContainText("Refresh · updated");
  await page.locator("#refresh").click();
  await expect(kpi(page).sessions).toHaveText(String(sessions + 1));
  expect(requests.length).toBeGreaterThan(0);
  expect(expected(rangeWindow("30")).sessions).toBe(sessions + 1);
});

test("the stat cards carry change badges against the period before", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  await page.locator('#range button[data-range="7"]').click();
  const now = expected(rangeWindow("7"));
  const since = rangeWindow("7").since!;
  const before = expected({ since: since - 7 * day, until: since });
  const sessions = percent(now.sessions, before.sessions);
  const skills = percent(now.skills, before.skills);
  expect(sessions).toBeDefined();
  await expect(page.locator("#sessions-delta")).toHaveText(sessions!);
  await expect(page.locator("#skills-delta")).toHaveText(skills!);
  const sign = (text: string) => text.startsWith("+") ? "up" : text.startsWith("−") ? "down" : "";
  await expect(page.locator("#sessions-delta")).toHaveClass(new RegExp(`delta ?${sign(sessions!)}$`));
  // Nothing was timed with a routing start, so the routing card has no badge.
  await expect(page.locator("#routing-delta")).toBeHidden();
  await expect(page.locator("#routing-rate")).toHaveText("—");
  await expect(page.locator("#routing-count")).toHaveText("No invoked sessions");
  for (const range of ["all", "1", "90"] as const) {
    await page.locator(`#range button[data-range="${range}"]`).click();
    await expect(kpi(page).sessions).toHaveText(String(expected(rangeWindow(range)).sessions));
    await expect(page.locator("#sessions-delta")).toBeHidden();
    await expect(page.locator("#skills-delta")).toBeHidden();
  }
});

/** The plot of a chart and the x of a bucket inside it. */
async function plotPoint(plot: Locator, index: number, count: number): Promise<{ x: number; y: number }> {
  const box = (await plot.boundingBox())!;
  // The last point sits on the plot's right edge; one pixel in keeps the pointer inside the plot
  // whatever the runner rounds its width to.
  return { x: Math.min(box.x + index / (count - 1) * box.width, box.x + box.width - 1), y: box.y + box.height / 2 };
}

const perDay = (since: number, days: number) => Array.from({ length: days }, (_, index) => {
  const start = since + index * day;
  const events = inWindow(allEvents(), { since: start, until: start + day });
  return { start, calls: events.filter((event) => event.kind === "skill" && event.name).length };
});

test("hovering a chart shows a crosshair and a tooltip with that day's numbers", async ({ page, control }) => {
  covers("analytics.skills");
  await open(page, control.origin, control.launchUrl());
  const since = today() - 29 * day;
  const days = perDay(since, 30);
  const index = days.findIndex((entry) => entry.calls > 1);
  expect(index).toBeGreaterThan(0);
  const plot = page.locator("#chart .plot");
  const tip = page.locator("#chart .tip");
  await expect(tip).toBeHidden();
  const point = await plotPoint(plot, index, 30);
  await page.mouse.move(point.x, point.y);
  await expect(tip).toBeVisible();
  await expect(page.locator("#chart .xh")).toBeVisible();
  await expect(tip.locator("b")).toHaveText(tipDate.format(days[index]!.start));
  await expect(tip.locator("em")).toHaveText(String(days[index]!.calls));
  await expect(tip).toContainText("Invocations");
  // Near the right edge the tooltip flips to the left of the pointer.
  const last = await plotPoint(plot, 29, 30);
  await page.mouse.move(last.x, last.y);
  await expect(tip).toHaveClass(/flip/);
  await expect(tip.locator("b")).toContainText(`${tipDate.format(today())} · so far`);
  await page.mouse.move(5, 5);
  await expect(tip).toBeHidden();
  await expect(page.locator("#chart .xh")).toBeHidden();
  // The table behind the chart lists the same buckets for screen readers.
  await expect(page.locator("#chart-table tr")).toHaveCount(30);
  const row = page.locator("#chart-table tr").nth(index);
  await expect(row.locator("td").nth(1)).toHaveText(String(days[index]!.calls));
});

test("the legend toggles one client line at a time", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  const legend = page.locator("#session-legend button");
  await expect(legend).toHaveText(hostIds.map((id) => hostNames[id]));
  const lines = page.locator("#session-chart .plot svg g");
  await expect(lines).toHaveCount(hostIds.length);
  await expect(legend.first()).toHaveAttribute("aria-pressed", "true");
  await legend.first().click();
  await expect(legend.first()).toHaveAttribute("aria-pressed", "false");
  await expect(lines).toHaveCount(hostIds.length - 1);
  const days = perDay(today() - 29 * day, 30);
  const index = days.findIndex((entry) => entry.calls > 1);
  const point = await plotPoint(page.locator("#session-chart .plot"), index, 30);
  await page.mouse.move(point.x, point.y);
  const tip = page.locator("#session-chart .tip");
  await expect(tip).toBeVisible();
  await expect(tip.locator("span")).toHaveCount(hostIds.length - 1);
  await expect(tip).not.toContainText("Claude Code");
  const perHostOnDay = (host: Host) => new Set(inWindow(allEvents(), { since: days[index]!.start, until: days[index]!.start + day }, host)
    .map((event) => event.session)).size;
  for (const host of hostIds.slice(1)) {
    await expect(tip.locator("span", { hasText: new RegExp('^' + hostNames[host] + '(?! Crew)') }).locator("em")).toHaveText(String(perHostOnDay(host)));
  }
  for (let n = 1; n < hostIds.length; n++) await legend.nth(n).click();
  await expect(page.locator("#session-chart .empty")).toHaveText("Select a client.");
  await legend.nth(3).click();
  await expect(lines).toHaveCount(1);
  await expect(page.locator("#session-chart .empty")).toHaveCount(0);
});

test("dragging across a chart zooms to those days, and the keyboard picks one day", async ({ page, control }) => {
  covers("analytics.filters");
  await open(page, control.origin, control.launchUrl());
  const plot = page.locator("#chart .plot");
  const first = await plotPoint(plot, 16, 30);
  const second = await plotPoint(plot, 20, 30);
  // A plain click selects nothing.
  await page.mouse.click(first.x, first.y);
  await expect(page.locator("#range-custom")).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move((first.x + second.x) / 2, first.y, { steps: 3 });
  await expect(page.locator("#chart .brush")).toBeVisible();
  await page.mouse.move(second.x, second.y, { steps: 3 });
  await page.mouse.up();
  const since = today() - 29 * day;
  await expect(page.locator("#range-custom")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#range-from")).toHaveValue(isoDay(since + 16 * day));
  await expect(page.locator("#range-to")).toHaveValue(isoDay(since + 20 * day));
  await expect(page.locator("#chart .brush")).toBeHidden();
  const want = expected(dayWindow(since + 16 * day, since + 20 * day));
  await expect(kpi(page).skills).toHaveText(String(want.skills));
  // Dragging the other way gives the same days.
  await page.locator('#range button[data-range="30"]').click();
  await expect(page.locator("#range-custom")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#chart .points button")).toHaveCount(30);
  const right = await plotPoint(plot, 12, 30);
  const left = await plotPoint(plot, 8, 30);
  await page.mouse.move(right.x, right.y);
  await page.mouse.down();
  await page.mouse.move(left.x, left.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#range-from")).toHaveValue(isoDay(since + 8 * day));
  await expect(page.locator("#range-to")).toHaveValue(isoDay(since + 12 * day));
  // A single day through the keyboard-reachable bucket buttons.
  await page.locator('#range button[data-range="30"]').click();
  await expect(page.locator("#session-chart .points button")).toHaveCount(30);
  const bucket = page.locator("#session-chart .points button").nth(22);
  await bucket.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#range-from")).toHaveValue(isoDay(since + 22 * day));
  await expect(page.locator("#range-to")).toHaveValue(isoDay(since + 22 * day));
  await expect(page.locator("#trend-title")).toHaveText("Skill invocations per hour");
});

async function expandSessionTools(page: Page) {
  const tools = page.locator("details.session-tools");
  await expect(tools).not.toHaveAttribute("open");
  await tools.locator("summary").press("Enter");
  await expect(tools).toHaveAttribute("open", "");
}

test("no two chart labels overlap at desktop and phone widths", async ({ page, control }) => {
  covers("analytics.filters", "analytics.sessions");
  const groups: Record<string, [string, string]> = {
    "sessions chart": ["overview", "#session-chart .y span, #session-chart .x span"],
    "invocations chart": ["overview", "#chart .y span, #chart .x span"],
    "legend": ["overview", "#session-legend button"],
    "heatmap": ["sessions", "#heat-chart .heat-axis, #heat-chart .heat-tick"],
  };
  /** Pairs of visible labels whose boxes cross, and how many labels were measured. */
  const measure = (selector: string) => page.evaluate((query) => {
    const boxes = [...document.querySelectorAll(query)].filter((node) => (node as HTMLElement).offsetParent && node.textContent?.trim())
      .map((node) => ({ text: node.textContent ?? "", box: node.getBoundingClientRect() }));
    const found: string[] = [];
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const one = boxes[a]!.box, two = boxes[b]!.box;
      if (one.left < two.right - 0.5 && two.left < one.right - 0.5 && one.top < two.bottom - 0.5 && two.top < one.bottom - 0.5) found.push(`${boxes[a]!.text} / ${boxes[b]!.text}`);
    }
    return { found, measured: boxes.length };
  }, selector);
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    for (const range of ["30", "7", "1", "all"] as const) {
      for (const tab of ["overview", "sessions"]) {
        await open(page, control.origin, control.launchUrl(), tab);
        if (tab === "sessions") await expandSessionTools(page);
        await page.locator(`#range button[data-range="${range}"]`).click();
        await expect(kpi(page).sessions).toHaveText(String(expected(rangeWindow(range)).sessions));
        for (const [name, [owner, selector]] of Object.entries(groups).filter(([, [owner]]) => owner === tab)) {
          const { found, measured } = await measure(selector);
          expect(found, `${name} at ${size.width}px, range ${range}`).toEqual([]);
          if (name !== "legend") expect(measured, `${name} has labels`).toBeGreaterThan(3);
          else expect(owner).toBe("overview");
        }
      }
    }
  }
});

test("the Skills tab ranks skills, filters by a click and sorts references", async ({ page, control }) => {
  covers("analytics.skills");
  await open(page, control.origin, control.launchUrl(), "skills");
  const rows = page.locator("#skill-rows .rw");
  await expect(rows).toHaveCount(skillNames.length);
  const all = expected(rangeWindow("30"));
  for (const name of skillNames) {
    const row = rows.filter({ has: page.getByRole("button", { name, exact: true }) });
    const calls = all.invocations.filter((event) => event.name === name).length;
    await expect(row.locator(".bar").first().locator(".n")).toHaveText(String(calls));
    const manual = all.invocations.filter((event) => event.name === name && event.origin === "manual").length;
    await expect(row.locator(".origin-count").first()).toHaveText(String(manual));
  }
  await expect(page.locator("#subagent-reads .empty")).toHaveText("No recorded data.");
  await expect(page.locator("#version-counts .bar")).toHaveCount(1);
  await expect(page.locator("#version-counts .bar")).toContainText("9.9.9");
  await expect(page.locator("#version-counts .bar .n")).toHaveText(String(hostIds.length));

  await page.getByRole("button", { name: "frontend", exact: true }).click();
  await expect(page.locator("#skill-filter")).toHaveValue("frontend");
  await expect(page.locator("#skill-filter")).toBeFocused();
  await expect(rows).toHaveCount(1);
  await expect(page.locator("#skill-rows .rw .t-item")).toHaveText("frontend");
  await expect(kpi(page).skills).toHaveText(String(expected(rangeWindow("30"), { skill: "frontend" }).skills));
  await page.getByRole("button", { name: "frontend", exact: true }).click();
  await expect(page.locator("#skill-filter")).toHaveValue("");
  await expect(rows).toHaveCount(skillNames.length);

  await page.getByRole("navigation", { name: "Analytics pages" }).getByRole("link", { name: "References" }).click();
  const names = async () => (await page.locator("#reference-rows .rrow > span:first-child").allInnerTexts());
  const skills = async () => (await page.locator("#reference-rows .rrow > span:nth-child(2)").allInnerTexts());
  const counts = async () => (await page.locator("#reference-rows .reference-reads .mono").allInnerTexts()).map(Number);
  const sorted = <T,>(values: T[], direction: number, compare: (a: T, b: T) => number) => [...values].sort((a, b) => direction * compare(a, b));
  const byCount = page.locator("#ref-count-sort");
  await expect(byCount).toHaveAttribute("aria-label", "Reads, sorted descending");
  const start = await counts();
  expect(start).toEqual(sorted(start, -1, (a, b) => a - b));
  expect(start[0]).toBeGreaterThan(0);
  await expect(page.locator("#ref-summary")).toHaveText(new RegExp(`^${all.distinctReferences} of \\d+ references read$`));
  await byCount.click();
  await expect(byCount).toHaveAttribute("aria-label", "Reads, sorted ascending");
  const ascending = await counts();
  expect(ascending).toEqual(sorted(ascending, 1, (a, b) => a - b));
  await page.locator("#ref-name-sort").click();
  await expect(page.locator("#ref-name-sort")).toHaveAttribute("aria-label", "Reference, sorted ascending");
  await expect(byCount).toHaveAttribute("aria-label", "Reads");
  const byName = await names();
  expect(byName).toEqual(sorted(byName, 1, (a, b) => a.localeCompare(b)));
  await page.locator("#ref-name-sort").click();
  await expect(page.locator("#ref-name-sort")).toHaveAttribute("aria-label", "Reference, sorted descending");
  const reversed = await names();
  expect(reversed).toEqual(sorted(reversed, -1, (a, b) => a.localeCompare(b)));
  await page.locator("#ref-skill-sort").click();
  await expect(page.locator("#ref-skill-sort")).toHaveAttribute("aria-label", "Skill, sorted ascending");
  const bySkill = await skills();
  expect(bySkill).toEqual(sorted(bySkill, 1, (a, b) => a.localeCompare(b)));
  await page.locator("#ref-skill-sort").click();
  await expect(page.locator("#ref-skill-sort")).toHaveAttribute("aria-label", "Skill, sorted descending");
  const bySkillBack = await skills();
  expect(bySkillBack).toEqual(sorted(bySkillBack, -1, (a, b) => a.localeCompare(b)));
});

test("reference search, sorting and filters reset the inventory page", async ({ page, control }) => {
  covers("analytics.skills");
  await open(page, control.origin, control.launchUrl(), "references");
  const search = page.locator("#reference-search");
  const next = page.locator("#reference-next");
  const previous = page.locator("#reference-previous");
  const position = page.locator("#reference-page");
  const coverage = await page.locator("#ref-summary").innerText();
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(position).toContainText("Page 2");
  await previous.click();
  await expect(position).toContainText("Page 1");
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(position).toContainText("Page 2");
  await page.locator('.tabs a[data-nav="analytics/sessions"]').click();
  const request = page.waitForResponse(response => response.url().includes("/api/overview?") && response.url().includes("work=no-evidence"));
  await page.locator("#work-filter").selectOption("no-evidence");
  await request;
  await expect(page.locator("#session-panel")).toHaveAttribute("aria-busy", "false");
  await page.locator('.tabs a[data-nav="analytics/references"]').click();
  await expect(position).toContainText("Page 2");
  await search.fill("no-reference-with-this-name");
  await expect(position).toContainText("Page 1");
  await expect(page.locator("#reference-rows .empty")).toHaveText("No references match your search.");
  await expect(page.locator("#ref-summary")).toHaveText(coverage);
  await search.fill("");
  await next.click();
  await page.locator("#ref-name-sort").click();
  await expect(position).toContainText("Page 1");
  await next.click();
  await page.locator("#skill-filter").selectOption("design");
  await expect(position).toContainText("Page 1");
  await page.getByRole("navigation", { name: "Analytics pages" }).getByRole("link", { name: "Skills" }).click();
  await expect(page.locator("#skill-filter")).toHaveValue("design");
  for (const width of [375, 768, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("#skill-table")).toBeVisible();
    await page.getByRole("navigation", { name: "Analytics pages" }).getByRole("link", { name: "References" }).click();
    await expect(search).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole("navigation", { name: "Analytics pages" }).getByRole("link", { name: "Skills" }).click();
  }
});

test("the Sessions tab lists, pages and filters sessions", async ({ page, control }) => {
  covers("analytics.sessions");
  await open(page, control.origin, control.launchUrl(), "sessions");
  const rows = page.locator("#sessions .srow");
  const total = expected(rangeWindow("30")).listed;
  await expect(rows).toHaveCount(12);
  await expect(page.locator("#session-page")).toHaveText(`1–12 of ${total}`);
  await expect(page.locator("#session-previous")).toBeDisabled();
  await page.locator("#session-next").click();
  await expect(page.locator("#session-page")).toHaveText(`13–24 of ${total}`);
  await expect(page.locator("#session-previous")).toBeEnabled();
  await page.locator("#session-next").click();
  await expect(page.locator("#session-page")).toHaveText(`25–${total} of ${total}`);
  await expect(rows).toHaveCount(total - 24);
  await expect(page.locator("#session-next")).toBeDisabled();
  await page.locator("#session-previous").click();
  await expect(page.locator("#session-page")).toHaveText(`13–24 of ${total}`);
  await page.locator("#session-previous").click();
  await expect(page.locator("#session-page")).toHaveText(`1–12 of ${total}`);

  const filter = page.locator("#work-filter");
  await filter.selectOption("reads-only");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Kiro");
  await expect(rows.first()).toContainText(readsOnly.session.slice(0, 8));
  await expect(page.locator("#session-page")).toHaveText("Page 1");
  await expect(rows.first().locator(".mono").first()).toHaveAttribute("title", `${readsOnly.session} · Skill file read`);
  await filter.selectOption("no-evidence");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Codex" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Pi" })).toHaveCount(1);
  await filter.selectOption("no-call");
  await expect(rows).toHaveCount(3);
  await filter.selectOption("");
  await expect(rows).toHaveCount(12);

  // The work-without-a-skill-call links set the same filter and move focus to the list.
  await expect(page.locator("#reads-only")).toHaveText("1");
  await expect(page.locator("#no-evidence")).toHaveText("2");
  await page.locator("#open-reads").click();
  await expect(filter).toHaveValue("reads-only");
  await expect(rows).toHaveCount(1);
  await expect(page.locator("#session-panel")).toBeFocused();
  await page.locator("#open-neither").click();
  await expect(filter).toHaveValue("no-evidence");
  await expect(rows).toHaveCount(2);
  await filter.selectOption("");

  // Clients that did not report in the range leave the list empty.
  await page.locator("#host").selectOption("freehand");
  await expect(rows).toHaveCount(expected(rangeWindow("30"), { host: "freehand" }).listed);
  await page.locator("#host").selectOption("");
});

test("the activity breakdown filters by activity type", async ({ page, control }) => {
  covers("analytics.sessions");
  await open(page, control.origin, control.launchUrl(), "sessions");
  await expandSessionTools(page);
  const bars = page.locator("#actions .bar");
  const want = expected(rangeWindow("30"));
  const kinds = (kind: string, origin?: string) => new Set(want.events.filter((event) => event.kind === kind && event.name && (!origin || event.origin === origin)).map((event) => event.name)).size;
  await expect(bars).toHaveCount(kinds("skill") + kinds("skill-access"));
  await expect(page.locator("#actions-empty")).toBeHidden();
  const choose = async (value: string, count: number) => {
    await page.locator("#action-kind").selectOption(value);
    await expect(bars).toHaveCount(count);
  };
  await choose("skill", kinds("skill"));
  await choose("manual", kinds("skill", "manual"));
  await choose("agent", kinds("skill", "agent"));
  await choose("skill-access", kinds("skill-access"));
  await choose("command", 0);
  await expect(page.locator("#actions-empty")).toBeVisible();
  await expect(page.locator("#actions-empty")).toHaveText("No Agentkit activity in this view.");
  await choose("subagent", 0);
  await choose("skill", kinds("skill"));
  const top = bars.first();
  await expect(top).toHaveAttribute("role", "img");
  await expect(top).toHaveAttribute("title", /% of the \d+ observations? in this view/);
  const total = (await bars.locator(".n").allInnerTexts()).map(Number).reduce((sum, count) => sum + count, 0);
  expect(total).toBe(want.skills);
  await choose("", kinds("skill") + kinds("skill-access"));
});

test("a heatmap cell selects the sessions behind it, and the chip clears it", async ({ page, control }) => {
  covers("analytics.sessions");
  await open(page, control.origin, control.launchUrl(), "sessions");
  await expandSessionTools(page);
  const cells = page.locator(".heat-cell");
  const columns = 30;
  await expect(cells).toHaveCount(6 * columns);
  // The turn that ended in the no-evidence session: 20 seconds long, in the second band from the bottom.
  const dayStart = Math.floor((extraStart + 5_000) / day) * day;
  const column = (dayStart - (today() - 29 * day)) / day;
  const cell = cells.nth((5 - 1) * columns + column);
  const timed = inWindow(allEvents(), { since: dayStart, until: dayStart + day }).filter((event) => event.kind === "turn" && event.phase === "end" && event.durationMs !== undefined && event.durationMs >= 15_000 && event.durationMs < 30_000);
  expect(timed).toHaveLength(1);
  await expect(cell).toHaveAttribute("aria-label", `${tipDate.format(dayStart)} UTC · 15–30s · 1 timed turn`);
  await expect(cell).toHaveAttribute("aria-disabled", "false");
  await cell.hover();
  await expect(page.locator(".heat-tooltip")).toBeVisible();
  await expect(page.locator(".heat-tooltip")).toHaveText(`${tipDate.format(dayStart)} UTC · 15–30s · 1 timed turn`);
  await expect(page.locator("#heat-readout")).toHaveText(`${tipDate.format(dayStart)} UTC · 15–30s · 1 timed turn`);
  await page.mouse.move(5, 5);
  await expect(page.locator(".heat-tooltip")).toBeHidden();
  await expect(page.locator("#heat-readout")).toHaveText("");

  // An empty cell does nothing.
  const empty = cells.filter({ has: page.locator("xpath=self::*[@aria-disabled='true']") }).first();
  await empty.click({ force: true });
  await expect(page.locator("#session-chip")).toBeHidden();

  await cell.click();
  await expect(page.locator("#session-chip")).toBeVisible();
  await expect(page.locator("#session-filter")).toHaveText(`${tipDate.format(dayStart)} UTC · 15–30s`);
  await expect(cell).toHaveAttribute("aria-pressed", "true");
  const rows = page.locator("#sessions .srow");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(noEvidence.session.slice(0, 8));
  await expect(page.locator("#clear-cell")).toBeFocused();
  await expect(page.locator("#heat-readout")).toHaveText(`${tipDate.format(dayStart)} UTC · 15–30s`);
  await page.locator("#clear-cell").click();
  await expect(page.locator("#session-chip")).toBeHidden();
  await expect(rows).toHaveCount(12);
  await expect(cell).toHaveAttribute("aria-pressed", "false");

  // Picking another filter drops the cell choice.
  await cell.click();
  await expect(rows).toHaveCount(1);
  await page.locator("#work-filter").selectOption("no-call");
  await expect(page.locator("#session-chip")).toBeHidden();
  await page.locator("#work-filter").selectOption("");

  // Arrow keys move between cells; Escape hides the tooltip.
  await cells.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(cells.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(cells.nth(1 + columns)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(cells.nth(columns)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(cells.first()).toBeFocused();
  await expect(page.locator(".heat-tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".heat-tooltip")).toBeHidden();
});

test("a routing results file adds a summary, and a bad file says why", async ({ page, control }) => {
  covers("analytics.sessions");
  await open(page, control.origin, control.launchUrl(), "sessions");
  await expandSessionTools(page);
  const check = (outcome: string, coverageId: string) => ({ category: "selection", expected: "audit", observed: "design", coverageId, outcome, direction: "required" });
  const report = { schemaVersion: 1, trials: [{ caseId: "case-1", checks: [check("pass", "audit/a"), check("fail", "audit/b"), check("inconclusive", "design/c"), { ...check("pass", "x"), category: "other" }] }] };
  await page.locator("#eval-file").setInputFiles({ name: "results.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(report)) });
  await expect(page.locator("#eval-status")).toHaveText("3 selection checks · 1 failed · 1 inconclusive · 1 passed");
  await expect(page.locator("#eval-summary")).toBeVisible();
  await expect(page.locator("#eval-skills tr th")).toHaveText(["audit", "design"]);
  await expect(page.locator("#eval-skills tr").first().locator("td")).toHaveText(["1", "1", "0"]);
  await expect(page.locator("#eval-skills tr").nth(1).locator("td")).toHaveText(["0", "0", "1"]);
  await expect(page.locator("#eval-reference-summary")).toBeVisible();
  await expect(page.locator("#eval-reference-rows tr th")).toHaveText(["audit/a", "audit/b", "design/c"]);
  await expect(page.locator("#eval-reference-rows tr").first().locator("td")).toHaveText(["case-1", "required", "1", "0", "0"]);
  const results = page.locator("#eval-results .evrow");
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText("fail · audit/b · case-1");
  await expect(results.first()).toContainText("Expected: audit. Observed: design.");
  await page.locator("#eval-file").setInputFiles({ name: "results.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ schemaVersion: 2 })) });
  await expect(page.locator("#eval-status")).toHaveText("Choose a normalized Agentkit run results.json.");
  await expect(page.locator("#eval-summary")).toBeHidden();
  await expect(results).toHaveCount(0);
  await page.locator("#eval-file").setInputFiles({ name: "results.json", mimeType: "application/json", buffer: Buffer.from("{ nope") });
  await expect(page.locator("#eval-status")).not.toHaveText("");
  await page.locator("#eval-file").setInputFiles([]);
  await expect(page.locator("#eval-status")).toHaveText("");
});

test("the session drawer lists the activity, pages through it and closes", async ({ page, control }) => {
  covers("analytics.sessions", "analytics.session-drawer");
  await open(page, control.origin, control.launchUrl(), "sessions");
  await page.locator("#work-filter").selectOption("no-evidence");
  const row = page.locator(`#sessions .srow[data-session="${longSession.session}"]`);
  await row.click();
  const sheet = page.locator("#session-detail");
  await expect(sheet).toBeVisible();
  await expect(row).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#detail-title")).toHaveText(`Pi · ${longSession.session.slice(0, 8)}`);
  await expect(page.locator("#detail-session")).toContainText("0 turns");
  const events = page.locator("#event-list .ev");
  await expect(events).toHaveCount(100);
  await expect(events.first()).toContainText("Shell tool");
  await expect(events.first()).toContainText("Succeeded · 800 ms");
  await expect(page.locator("#event-controls")).toBeVisible();
  await expect(page.locator("#event-next")).toBeDisabled();
  await page.locator("#event-previous").click();
  await expect(events).toHaveCount(longSession.toolCalls + 1 - 100);
  await expect(events.first()).toContainText("Session started");
  await expect(page.locator("#event-previous")).toBeDisabled();
  await page.locator("#event-next").click();
  await expect(events).toHaveCount(100);
  await expect(page.locator("#event-next")).toBeDisabled();

  // Another row switches the panel instead of closing it.
  const other = page.locator(`#sessions .srow[data-session="${noEvidence.session}"]`);
  await other.click();
  await expect(page.locator("#detail-title")).toHaveText(`Codex · ${noEvidence.session.slice(0, 8)}`);
  await expect(other).toHaveAttribute("aria-selected", "true");
  await expect(row).not.toHaveAttribute("aria-selected", "true");
  await expect(events).toHaveCount(3);
  await expect(events.nth(0)).toContainText("Session started");
  await expect(events.nth(1)).toContainText("Turn ended");
  await expect(events.nth(1)).toContainText("20 s · 500 tokens");
  await expect(events.nth(2)).toContainText("Shell tool");
  await expect(events.nth(2)).toContainText("Failed · 700 ms");
  await expect(page.locator("#event-controls")).toBeHidden();

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  // Focus goes back to the row whose session the panel was showing, the one clicked last.
  await expect(other).toBeFocused();
  await other.click();
  await expect(sheet).toBeVisible();
  await page.locator("[data-sheet-close]").click();
  await expect(sheet).toBeHidden();
  await other.click();
  await expect(sheet).toBeVisible();
  await page.locator("h1:visible").first().click();
  await expect(sheet).toBeHidden();
  // On a narrower window the panel floats over a backdrop, and a click on the backdrop closes it.
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, control.origin, control.launchUrl(), "sessions");
  await page.locator("#work-filter").selectOption("no-evidence");
  await page.locator(`#sessions .srow[data-session="${noEvidence.session}"]`).click();
  await expect(sheet).toBeVisible();
  await expect(page.locator("#scrim")).toBeVisible();
  await page.locator("#scrim").click({ position: { x: 5, y: 5 } });
  await expect(sheet).toBeHidden();
  // On a phone the panel fills the screen and its close button leads back to the list.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(`#sessions .srow[data-session="${noEvidence.session}"]`).click();
  await expect(sheet).toBeVisible();
  const panel = (await page.locator("#sheet").boundingBox())!;
  expect(panel.width).toBeGreaterThanOrEqual(389);
  await page.locator("[data-sheet-close]").click();
  await expect(sheet).toBeHidden();
});

test("a session that used a skill has no assessment form", async ({ page, control }) => {
  covers("analytics.session-drawer");
  await open(page, control.origin, control.launchUrl(), "sessions");
  await page.locator("#host").selectOption("codex");
  await page.locator('#sessions .srow[data-session="20aaaaaaaaaaaaaa"]').click();
  await expect(page.locator("#session-detail")).toBeVisible();
  await expect(page.locator("#review-form")).toBeHidden();
  await expect(page.locator("#event-list .ev").first()).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the loading, error and empty states say what is happening", async ({ page, control }) => {
  covers("analytics.filters");
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/overview?*", async (route) => { await gate; await route.continue(); });
  await page.goto(`${control.origin}/?view=analytics&tab=overview${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#notice")).toHaveText("Loading local activity…");
  await expect(page.locator("#updated")).toHaveText("loading");
  await expect(page.locator("#overview")).toBeHidden();
  release();
  await expect(page.locator("#overview")).toBeVisible();
  await expect(page.locator("#notice")).toHaveText("");
  await page.unroute("**/api/overview?*");

  const failures = [
    { status: 500, body: { error: "The store is on fire." }, message: "The store is on fire." },
    { status: 401, body: { error: "no" }, message: "This Control session expired. Reopen Agentkit Control from the shortcut." },
    { status: 200, body: { nothing: true }, message: "The dashboard returned an invalid response." },
  ];
  for (const failure of failures) {
    await page.route("**/api/overview?*", (route) => route.fulfill({ status: failure.status, contentType: "application/json", body: JSON.stringify(failure.body) }));
    await page.locator("#refresh").click();
    await expect(page.locator("#notice")).toHaveText(failure.message);
    await expect(page.locator("#notice")).toHaveClass(/error/);
    await page.unroute("**/api/overview?*");
  }
  await page.locator("#refresh").click();
  await expect(page.locator("#notice")).toHaveText("");
  await expect(page.locator("#notice")).not.toHaveClass(/error/);
  await page.route("**/api/overview?*", (route) => route.abort());
  await page.locator("#refresh").click();
  await expect(page.locator("#notice")).toHaveText("Can’t reach Agentkit Control. Reopen it from the Agentkit Control shortcut.");
  await page.unroute("**/api/overview?*");

  // A window with no events shows empty states instead of blank panels.
  await page.locator("#range-custom").click();
  await page.locator("#range-from").fill("2020-01-01");
  await page.locator("#range-to").fill("2020-01-07");
  await page.locator("#range-apply").click();
  await expect(kpi(page).sessions).toHaveText("0");
  await expect(kpi(page).skills).toHaveText("0");
  await expect(page.locator("#session-breakdown")).toHaveText("No sessions in this view");
  await expect(page.locator("#session-chart .empty")).toHaveText("No recorded activity.");
  await expect(page.locator("#chart .empty")).toHaveText("No recorded activity.");
  await expect(page.locator("#chart-details")).toBeHidden();
  await page.locator('.tabs a[data-nav="analytics/sessions"]').click();
  await expect(page.locator("#sessions-empty")).toBeVisible();
  await expect(page.locator("#session-controls")).toBeHidden();
  await expandSessionTools(page);
  await expect(page.locator("#actions-empty")).toBeVisible();
  await expect(page.locator("#heat-readout")).toHaveText("No timed turns in this period.");
  await expect(page.locator("#token-count")).toHaveText("Unavailable");
  await expect(page.locator("#failure-count")).toHaveText("—");
  await page.locator('.tabs a[data-nav="analytics/skills"]').click();
  await expect(page.locator("#skill-rows .empty")).toHaveText("No recorded data.");
});

test("the session assessment saves, shows on reload and counts in the summary", async ({ page, control }) => {
  covers("analytics.session-drawer");
  await open(page, control.origin, control.launchUrl(), "sessions");
  await expect(page.locator("#review-summary")).toHaveText("");
  await page.locator("#work-filter").selectOption("no-evidence");
  await page.locator(`#sessions .srow[data-session="${noEvidence.session}"]`).click();
  const form = page.locator("#review-form");
  await expect(form).toBeVisible();
  await expect(page.locator("#review-evidence")).toHaveText("1 completed turn · 1 completed tool call · 0 skill file reads. No confirmed skill invocation in this period.");
  await expect(page.locator("#review-skill-label")).toBeHidden();
  await expect(page.locator("#review-status")).toHaveText("");
  // Nothing is chosen yet, so saving does not send anything.
  const saves: string[] = [];
  page.on("request", (request) => { if (request.method() === "PUT") saves.push(request.url()); });
  await form.getByRole("button", { name: "Save assessment" }).click();
  expect(saves).toEqual([]);
  await page.locator("#review-reason").selectOption("skill-expected");
  await expect(page.locator("#review-skill-label")).toBeVisible();
  await expect(page.locator("#review-skill option")).toHaveText(skillNames);
  await page.locator("#review-skill").selectOption("frontend");
  await form.getByRole("button", { name: "Save assessment" }).click();
  await expect(page.locator("#review-status")).toHaveText("Assessment saved.");
  await expect(page.locator("#review-summary")).toHaveText("1 reviewed · 0 unnecessary · 0 visibility limited · 0 unclear");
  await expect(page.locator("#expected-skills li")).toHaveText("frontend expected in 1 reviewed session");
  await page.locator("#review-reason").selectOption("unnecessary");
  await expect(page.locator("#review-skill-label")).toBeHidden();
  await form.getByRole("button", { name: "Save assessment" }).click();
  await expect(page.locator("#review-summary")).toHaveText("1 reviewed · 1 unnecessary · 0 visibility limited · 0 unclear");
  await page.locator("#review-reason").selectOption("skill-expected");
  await page.locator("#review-skill").selectOption("frontend");
  await form.getByRole("button", { name: "Save assessment" }).click();
  await expect(page.locator("#expected-skills li")).toHaveText("frontend expected in 1 reviewed session");

  await open(page, control.origin, control.launchUrl(), "sessions");
  await expect(page.locator("#review-summary")).toHaveText("1 reviewed · 0 unnecessary · 0 visibility limited · 0 unclear");
  await page.locator("#work-filter").selectOption("no-evidence");
  const row = page.locator(`#sessions .srow[data-session="${noEvidence.session}"]`);
  await expect(row.locator(".mono").first()).toHaveAttribute("title", `${noEvidence.session} · Expected skill: frontend`);
  await row.click();
  await expect(page.locator("#review-reason")).toHaveValue("skill-expected");
  await expect(page.locator("#review-skill")).toHaveValue("frontend");
  await expect(page.locator("#review-status")).toHaveText("Expected skill: frontend");
  await expect(page.locator("#review-skill-label")).toBeVisible();

  // A failed save keeps the form and says so.
  await page.route("**/api/review?*", (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "This session is no longer retained." }) }));
  await page.locator("#review-reason").selectOption("uncertain");
  await form.getByRole("button", { name: "Save assessment" }).click();
  await expect(page.locator("#review-status")).toHaveText("This session is no longer retained.");
  await page.unroute("**/api/review?*");
});

test("the two Skills summaries expand independently", async ({ page, control }) => {
  covers("analytics.skills");
  await page.route("**/api/overview?*", async route => {
    const data = await (await route.fetch()).json();
    const counts = [5, 4, 3, 2, 1].map(count => ({ id: String(count), count }));
    await route.fulfill({ json: { ...data, versions: counts, subagentReads: counts } });
  });
  await open(page, control.origin, control.launchUrl(), "skills");
  const agents = page.locator("#subagent-reads .bar");
  await expect(agents).toHaveCount(3);
  await page.locator("#subagent-expand").click();
  await expect(agents).toHaveCount(5);
  await expect(page.locator("#version-counts .bar")).toHaveCount(3);
  await page.locator("#subagent-expand").click();
  await expect(agents).toHaveCount(3);
});

test("delegation navigation shows precise weekly adoption and separate historical runs", async ({ page, control }) => {
  covers("analytics.delegations");
  await page.route("**/api/overview?*", async route => {
    const data = await (await route.fetch()).json();
    const week = { at: Date.UTC(2026, 11, 21), partial: true, sessions: 1040, replySessions: 3,
      attempts: 4, failures: 1, incomplete: 0, unlinked: 0, medianMs: 1000 };
    const model = { delegate: "native", requested: null, observed: null, count: 1,
      successes: 0, failures: 0, endedUnknown: 1, incomplete: 0, medianMs: null };
    await route.fulfill({ json: { ...data, delegationWeeks: [week, { ...week, at: week.at - 604800000, partial: false }],
      delegationModels: [model, { ...model, historical: true }] } });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, control.origin, control.launchUrl());
  await expect(page.locator("#delegation-rate")).toBeHidden();
  await page.getByRole("link", { name: "Delegation", exact: true }).click();
  await expect(page.locator("#delegation-rate")).toHaveText("0.29%");
  await expect(page.locator("#delegation-scale")).toContainText("1%", { timeout: 1500 });
  await expect(page.locator("#delegation-count")).toContainText("3 of 1,040 Codex sessions");
  await expect(page.locator("#delegation-count")).toContainText("partial", { timeout: 1500 });
  await expect(page.locator("#delegation-chart")).toHaveAttribute("tabindex", "0");
  await expect(page.locator("#delegation-chart [role=listitem]").first()).toContainText("partial");
  await expect(page.locator("#delegation-chart [role=listitem]")).toHaveCount(2);
  await expect(page.locator("#delegation-chart")).toContainText("partial");
  await expect(page.locator("#delegation-models")).toContainText("Unknown");
  await expect(page.locator("#delegation-history")).toContainText("1 run");
  await expect(page.locator("#skill-filter")).toBeHidden();
  await page.getByText("Weekly run details", { exact: true }).click();
  const region = page.getByRole("region", { name: "Weekly run details" });
  await region.press("ArrowRight");
  await expect.poll(() => region.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
  await page.goBack();
  await expect(page.locator("#delegation-rate")).toBeHidden();
});

test("every Analytics tab fits on a phone without sideways scrolling", async ({ page, control }) => {
  covers("nav.links");
  await open(page, control.origin, control.launchUrl(), "sessions");
  const tabs = page.getByRole("navigation", { name: "Analytics pages" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(tabs.getByRole("link", { name: "Task review" })).toBeInViewport({ ratio: 1 });
    expect(await tabs.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
  }
});

test("tablet session values line up with their headings", async ({ page, control }) => {
  covers("analytics.sessions");
  await page.setViewportSize({ width: 768, height: 900 });
  await open(page, control.origin, control.launchUrl(), "sessions");
  const header = page.locator("#session-panel .shd");
  const first = page.locator("#sessions .srow").first();
  await expect(first).toBeVisible();
  const positions = (row: Locator) => row.locator("span").evaluateAll(cells =>
    cells.map(cell => Math.round(cell.getBoundingClientRect().left)));
  expect(await positions(first)).toEqual((await positions(header)).slice(0, 6));
});

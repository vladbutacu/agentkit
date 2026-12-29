import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, Route } from "@playwright/test";
import { covers, expect, test } from "./fixtures.mts";
import type { ControlApp } from "./seed.mts";

// Settings and Updates, driven in a real browser against the seeded fake home.
// The real server answers retention, browser access, the update policy and every
// release or update state. Two things never reach the real operating system:
// the service manager (start at login, repair, remove) and the automatic-update
// schedule. Those requests are answered by the test through the browser's
// network layer, so no LaunchAgent, systemd unit or scheduled task is touched.

const desktop = { width: 1440, height: 900 };
const jobId = "0a1b2c3d-0000-4000-8000-000000000001";

async function open(page: Page, control: ControlApp, section: "general" | "updates"): Promise<void> {
  const fragment = new URL(control.launchUrl()).hash;
  await page.goto(`${control.origin}/?view=settings&section=${section}${fragment}`);
  await expect(page.locator('[data-control-page="settings"]')).toBeVisible();
  await expect(page.locator("#control-auth-status")).toHaveText("");
  if (section === "general") await expect(page.locator("#control-service-state")).not.toHaveText("Checking…");
  else await expect(page.locator("#control-update-state")).not.toHaveText("Checking…");
}

const record = (control: ControlApp, name: string, value: unknown) => writeFileSync(join(control.state, name), `${JSON.stringify(value)}\n`, { mode: 0o600 });
const clear = (control: ControlApp, name: string) => rmSync(join(control.state, name), { force: true });
const release = (control: ControlApp) => join(control.root, "release");
const note = (version: string, markdown: string) => ({ version, markdown });

/** Puts the release cache, policy and update job into a known state before each test. */
function resetUpdates(control: ControlApp): void {
  record(control, "control-release-policy.json", { policy: "manual" });
  clear(control, "control-release-cache.json");
  clear(control, "control-release-update.json");
}

function cache(control: ControlApp, releases: ReturnType<typeof note>[], extra: Record<string, unknown> = {}): void {
  record(control, "control-release-cache.json", { checkedAt: Date.now(), attemptedAt: Date.now(), error: null, releases, ...extra });
}

function job(control: ControlApp, fields: Record<string, unknown>): void {
  record(control, "control-release-update.json", {
    id: jobId, repo: release(control), version: "9.9.10", installed: "9.9.9", baseline: "a".repeat(64), tools: ["codex"],
    status: "failed", updatedAt: Date.now(), ...fields,
  });
}

test.beforeEach(async ({ page, control }) => {
  await page.setViewportSize(desktop);
  resetUpdates(control);
});

test("the General and Updates tabs switch pages and keep the address", async ({ page, control }) => {
  covers("nav.links");
  await open(page, control, "general");
  const general = page.locator('[data-settings-section="general"]');
  const updates = page.locator('[data-settings-section="updates"]');
  await expect(general).toBeVisible();
  await expect(updates).toBeHidden();
  await page.getByRole("link", { name: "Updates" }).click();
  await expect(page).toHaveURL(/section=updates/);
  await expect(updates).toBeVisible();
  await expect(general).toBeHidden();
  await expect(page.getByRole("link", { name: "Updates" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "General" }).click();
  await expect(page).toHaveURL(/section=general/);
  await expect(general).toBeVisible();
  await expect(page.getByRole("link", { name: "General" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page).toHaveURL(/section=updates/);
  await expect(updates).toBeVisible();
});

test("the theme choice survives a reload", async ({ page, control }) => {
  covers("settings.theme");
  await open(page, control, "general");
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("group", { name: "Theme" }).getByRole("button", { name: "System" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
});

test("history retention saves set days, validates them, and shows after a reload", async ({ page, control }) => {
  covers("settings.retention");
  await open(page, control, "general");
  const mode = page.getByRole("group", { name: "History retention" });
  const days = page.getByLabel("Days to keep");
  const status = page.locator("#control-settings-status");
  await expect(page.locator("#control-retention")).toHaveText("Keeps activity indefinitely");
  await expect(mode.getByRole("button", { name: "Indefinitely" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#day-field")).toBeHidden();

  const saves: string[] = [];
  page.on("request", (request) => { if (request.method() === "PUT" && request.url().endsWith("/api/settings")) saves.push(request.postData() ?? ""); });
  await mode.getByRole("button", { name: "Set days" }).click();
  await expect(days).toBeFocused();
  await expect(mode.getByRole("button", { name: "Set days" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(days).toHaveJSProperty("validity.valueMissing", true);
  await days.fill("0");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(days).toHaveJSProperty("validity.rangeUnderflow", true);
  await days.fill("1.5");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(days).toHaveJSProperty("validity.stepMismatch", true);
  await expect(page.locator("#cutoff")).toHaveText("");
  expect(saves).toEqual([]);

  await days.fill("90");
  await expect(page.locator("#cutoff")).toContainText("permanently deletes events recorded before");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(status).toHaveText("Retention saved.");
  await expect(page.locator("#control-retention")).toHaveText("Keeps the last 90 days");
  expect(saves).toEqual([JSON.stringify({ retentionDays: 90 })]);

  await page.reload();
  await expect(page.locator("#control-retention")).toHaveText("Keeps the last 90 days");
  await expect(mode.getByRole("button", { name: "Set days" })).toHaveAttribute("aria-pressed", "true");
  await expect(days).toHaveValue("90");

  await days.fill("1");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(page.locator("#control-retention")).toHaveText("Keeps the last 1 day");

  await mode.getByRole("button", { name: "Indefinitely" }).click();
  await expect(page.locator("#control-retention")).toHaveText("Keeps activity indefinitely");
  await page.reload();
  await expect(mode.getByRole("button", { name: "Indefinitely" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#day-field")).toBeHidden();
});

test("a retention save that the server refuses shows the reason and keeps the page usable", async ({ page, control }) => {
  covers("settings.retention");
  await open(page, control, "general");
  await page.route("**/api/settings", (route) => route.request().method() === "PUT"
    ? route.fulfill({ status: 400, json: { error: "Retention must be a whole number of days." } }) : route.continue());
  await page.getByRole("group", { name: "History retention" }).getByRole("button", { name: "Set days" }).click();
  await page.getByLabel("Days to keep").fill("30");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(page.locator("#control-settings-status")).toHaveText("Retention must be a whole number of days.");
  await expect(page.getByRole("button", { name: "Save retention" })).toBeEnabled();
});

test("remember this browser keeps access, shows after a reload and can be revoked", async ({ page, control }) => {
  covers("settings.browser");
  await open(page, control, "general");
  const remember = page.locator("#control-remember-browser");
  const stored = () => page.evaluate(() => Boolean(localStorage.getItem("agentkit-control-remembered-browser")));
  await expect(page.locator("#control-browser-status")).toHaveText("Not remembered");
  await expect(remember).toHaveText("Remember this browser");
  expect(await stored()).toBe(false);

  await remember.click();
  await expect(page.locator("#control-settings-status")).toContainText("This browser is remembered");
  await expect(page.locator("#control-browser-status")).toHaveText("This browser is remembered");
  await expect(remember).toHaveText("Revoke remembered browser");
  expect(await stored()).toBe(true);
  await page.reload();
  await expect(page.locator("#control-browser-status")).toHaveText("This browser is remembered");

  await page.locator("#control-remember-browser").click();
  await expect(page.locator("#control-browser-status")).toHaveText("Not remembered");
  await expect(page.locator("#control-remember-browser")).toHaveText("Remember this browser");
  expect(await stored()).toBe(false);
});

test("remember this browser reports a refusal", async ({ page, control }) => {
  covers("settings.browser");
  await open(page, control, "general");
  await page.route("**/api/session/remember", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 503, json: { error: "Browser access cannot be saved here." } }) : route.continue());
  await page.locator("#control-remember-browser").click();
  await expect(page.locator("#control-settings-status")).toHaveText("Browser access cannot be saved here.");
  await expect(page.locator("#control-remember-browser")).toBeEnabled();
});

test("without an installed service the service controls say so and stay disabled", async ({ page, control }) => {
  covers("settings.service");
  await open(page, control, "general");
  await expect(page.locator("#control-service-state")).toHaveText("Not running");
  await expect(page.getByRole("switch", { name: "Start at login" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Repair", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove service" })).toBeDisabled();
  await expect(page.locator("#control-install-path")).toHaveText(release(control));
});

/** Answers the service endpoints for one test, so no operating-system service manager is involved. */
async function fakeService(page: Page, state = { running: true, startAtLogin: false }) {
  const calls: { path: string; body: unknown }[] = [];
  const view = () => ({ installPath: "/fake/agentkit", supported: true, service: { installed: true, ...state } });
  await page.route("**/api/control/settings", async (route: Route) => {
    const method = route.request().method();
    if (method === "PUT") {
      const body = route.request().postDataJSON() as { startAtLogin: boolean };
      calls.push({ path: "settings", body });
      if (body.startAtLogin && fail.startup) return route.fulfill({ status: 409, json: { error: "Could not change start at login." } });
      state.startAtLogin = body.startAtLogin;
    }
    return route.fulfill({ json: view() });
  });
  await page.route("**/api/control/service", async (route: Route) => {
    calls.push({ path: "service", body: route.request().postDataJSON() });
    if (fail.service) return route.fulfill({ status: 409, json: { error: "Another Agentkit change is running." } });
    return route.fulfill({ status: 202, json: { accepted: true } });
  });
  const fail = { startup: false, service: false };
  return { calls, fail, state };
}

test("start at login changes the service setting and shows after a reload", async ({ page, control }) => {
  covers("settings.service");
  const service = await fakeService(page);
  await open(page, control, "general");
  const startup = page.getByRole("switch", { name: "Start at login" });
  await expect(page.locator("#control-service-state")).toHaveText("Running");
  await expect(startup).not.toBeChecked();
  await startup.check();
  await expect(page.locator("#control-settings-status")).toHaveText("Control will start at login.");
  await expect(startup).toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Start at login" })).toBeChecked();
  await page.getByRole("switch", { name: "Start at login" }).uncheck();
  await expect(page.locator("#control-settings-status")).toHaveText("Control will stay open until you quit or sign out.");
  await expect(page.getByRole("switch", { name: "Start at login" })).not.toBeChecked();
  expect(service.calls.map((call) => call.body)).toEqual([{ startAtLogin: true }, { startAtLogin: false }]);

  service.fail.startup = true;
  // click, not check: the page puts the switch back, which check() would report as a failed click.
  await page.getByRole("switch", { name: "Start at login" }).click();
  await expect(page.locator("#control-settings-status")).toHaveText("Could not change start at login.");
  await expect(page.getByRole("switch", { name: "Start at login" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Start at login" })).toBeEnabled();
});

test("copy puts the install location on the clipboard and reports when it cannot", async ({ page, control, context }) => {
  covers("settings.service");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: control.origin });
  await open(page, control, "general");
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.locator("#control-settings-status")).toHaveText("Install location copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(release(control));
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.locator("#control-settings-status")).toHaveText("Could not copy. Select the path and copy it.");
});

test("repair and remove ask first, cancel without effect, then send the confirmed request", async ({ page, control }) => {
  covers("settings.service");
  const service = await fakeService(page);
  await open(page, control, "general");
  const dialog = page.getByRole("dialog");
  const status = page.locator("#control-settings-status");

  const repair = page.getByRole("button", { name: "Repair", exact: true });
  await repair.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Repair Control service" })).toBeVisible();
  await expect(dialog).toContainText("Control may disconnect during the repair");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(repair).toBeFocused();
  await repair.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(service.calls).toEqual([]);
  await expect(status).toHaveText("");

  await repair.click();
  await dialog.getByRole("button", { name: "Repair", exact: true }).click();
  await expect(status).toContainText("Repair queued");
  await expect(dialog).toBeHidden();

  const remove = page.getByRole("button", { name: "Remove service" });
  await remove.click();
  await expect(dialog.getByRole("heading", { name: "Remove Control service" })).toBeVisible();
  await expect(dialog).toContainText("Agentkit integrations and telemetry data stay on this computer");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(service.calls.length).toBe(1);

  await remove.click();
  await dialog.getByRole("button", { name: "Remove service" }).click();
  await expect(status).toHaveText("Service removal queued.");
  expect(service.calls.map((call) => call.body)).toEqual([
    { action: "repair", confirmed: true }, { action: "remove", confirmed: true },
  ]);

  service.fail.service = true;
  await remove.click();
  await dialog.getByRole("button", { name: "Remove service" }).click();
  await expect(page.locator("#control-review-status")).toHaveText("Another Agentkit change is running.");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("a fresh install with no release check says so and offers Check now", async ({ page, control }) => {
  covers("settings.updates");
  await open(page, control, "updates");
  await expect(page.locator("#control-update-state")).toHaveText("Not checked");
  await expect(page.locator("#control-update-title")).toHaveText("Agentkit 9.9.9");
  await expect(page.locator("#control-update-versions")).toHaveText("Installed 9.9.9 · No release check recorded");
  await expect(page.getByRole("button", { name: "Check now" })).toBeEnabled();
  await expect(page.locator("#control-review-update")).toBeHidden();
  await expect(page.locator("#release-changes")).toBeHidden();
  await expect(page.locator("#control-update-scope")).toBeHidden();
  await expect(page.getByLabel("Update policy")).toHaveValue("manual");
});

test("a checked install with nothing newer is up to date", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, []);
  await open(page, control, "updates");
  await expect(page.locator("#control-update-state")).toHaveText("Up to date");
  await expect(page.locator("#control-update-versions")).toContainText("Last checked");
  await expect(page.locator("#control-review-update")).toBeHidden();
  await expect(page.locator("#control-update-scope")).toBeHidden();
});

test("a failed release check keeps the last result and says it could not check", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, [], { error: "Release information is unavailable. Showing the last successful check." });
  await open(page, control, "updates");
  await expect(page.locator("#control-update-state")).toHaveText("Not checked");
  await expect(page.locator("#control-update-status")).toContainText("Could not check for updates. Release information is unavailable");
});

test("Check now reads the releases, shows the newer one and its notes, and opens note links", async ({ page, control, context }) => {
  covers("settings.updates");
  const hosts: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    hosts.push(new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).host);
    return Response.json([
      { tag_name: "v9.9.10", immutable: true, draft: false, prerelease: false, body: "## What changed\n- Fixed [the notes page](https://example.test/notes) for everyone." },
      { tag_name: "v9.9.9", immutable: true, draft: false, prerelease: false, body: "old" },
    ]);
  }) as typeof fetch;
  try {
    await context.route("https://example.test/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Notes</title>" }));
    await open(page, control, "updates");
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(page.locator("#control-update-state")).toHaveText("Update available");
    expect(hosts).toEqual(["api.github.com"]);
    await expect(page.locator("#control-update-title")).toHaveText("Agentkit 9.9.10");
    await expect(page.getByRole("button", { name: "Review update" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Changes in 9.9.10" })).toBeVisible();
    const link = page.getByRole("link", { name: "the notes page" });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    const popup = context.waitForEvent("page");
    await link.click();
    expect((await popup).url()).toBe("https://example.test/notes");
    // The available update lists the tools it would reach, each with the new version.
    await expect(page.locator("#control-update-tools")).toContainText("→ 9.9.10");
  } finally { globalThis.fetch = original; }
});

test("Check now reports a release service that is down", async ({ page, control }) => {
  covers("settings.updates");
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response("no", { status: 503 })) as typeof fetch;
  try {
    await open(page, control, "updates");
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(page.locator("#control-update-status")).toContainText("Could not check for updates. Release information is unavailable");
    await expect(page.getByRole("button", { name: "Check now" })).toBeEnabled();
  } finally { globalThis.fetch = original; }
});

test("the update policy saves and shows after a reload; automatic updates ask first", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, []);
  await open(page, control, "updates");
  const policy = page.getByLabel("Update policy");
  await policy.selectOption("check");
  await expect(page.locator("#control-settings-status")).toHaveText("Update policy saved.");
  await page.reload();
  await expect(page.getByLabel("Update policy")).toHaveValue("check");
  await page.getByLabel("Update policy").selectOption("manual");
  await expect(page.locator("#control-settings-status")).toHaveText("Update policy saved.");
  await page.reload();
  await expect(page.getByLabel("Update policy")).toHaveValue("manual");

  // Automatic updates install an operating-system schedule, so the request is answered here.
  const puts: unknown[] = [];
  await page.route("**/api/releases", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    puts.push(route.request().postDataJSON());
    return route.fulfill({ json: { installed: "9.9.9", latest: null, policy: "automatic", checkedAt: Date.now(), error: null, releases: [], job: null } });
  });
  const dialog = page.getByRole("dialog");
  await page.getByLabel("Update policy").selectOption("automatic");
  await expect(dialog.getByRole("heading", { name: "Enable automatic updates" })).toBeVisible();
  await expect(page.getByLabel("Update policy")).toHaveValue("manual");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(puts).toEqual([]);
  await expect(page.getByLabel("Update policy")).toHaveValue("manual");

  await page.getByLabel("Update policy").selectOption("automatic");
  // Deliver the previous dialog's delayed close after the second review is open.
  await dialog.dispatchEvent("close");
  await dialog.getByRole("button", { name: "Apply change" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#control-settings-status")).toHaveText("Update policy saved.");
  await expect(page.getByLabel("Update policy")).toHaveValue("automatic");
  expect(puts).toEqual([{ policy: "automatic" }]);
});

test("a policy change the server refuses is reported and the old choice stays", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, []);
  await open(page, control, "updates");
  await page.route("**/api/releases", (route) => route.request().method() === "PUT"
    ? route.fulfill({ status: 409, json: { error: "An Agentkit change is already running." } }) : route.continue());
  await page.getByLabel("Update policy").selectOption("check");
  await expect(page.locator("#control-settings-status")).toHaveText("An Agentkit change is already running.");
  await expect(page.getByLabel("Update policy")).toHaveValue("manual");
});

test("Review update shows the plan, cancels without effect, and a start failure is reported", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, [note("9.9.10", "Fixes.")]);
  await open(page, control, "updates");
  await expect(page.locator("#control-update-state")).toHaveText("Update available");
  await expect(page.locator("#control-release-title")).toHaveText("Agentkit 9.9.10 is available");
  const dialog = page.getByRole("dialog");
  const review = page.getByRole("button", { name: "Review update" });
  await review.click();
  await expect(dialog.getByRole("heading", { name: "Install Agentkit 9.9.10" })).toBeVisible();
  await expect(dialog).toContainText("The shared release preserves tool settings");
  await expect(dialog.getByRole("listitem").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#control-update-status")).toHaveText("");

  await review.click();
  await dialog.getByRole("button", { name: "Apply change" }).click();
  await expect(dialog).toBeHidden();
  // The seeded release has no update worker, so the queued job fails to start and says why.
  await expect(page.locator("#control-update-status")).toContainText("could not start", { timeout: 15_000 });
  await expect(page.locator("#control-release-title")).toHaveText("Agentkit update needs attention");
  await expect(page.getByRole("button", { name: "Review update" })).toBeEnabled();
});

test("an update in progress shows its tools and blocks a second review", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, [note("9.9.10", "Fixes.")]);
  job(control, {
    status: "running", pid: process.pid, results: [{ id: "codex", state: "current", version: "9.9.9", observed: "9.9.9" }],
  });
  await open(page, control, "updates");
  await expect(page.locator("#control-update-status")).toHaveText("Installing Agentkit 9.9.10…");
  await expect(page.getByRole("button", { name: "Review update" })).toBeDisabled();
  const scope = page.locator("#control-update-scope");
  await expect(scope.getByRole("heading", { name: "Tools included" })).toBeVisible();
  await expect(scope).toContainText("Codex");
  await expect(scope).toContainText("Installed 9.9.9 · Last observed 9.9.9");
});

test("a failed update keeps Tools included with each result and offers a retry", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, []);
  job(control, {
    version: "9.9.9", installed: "9.9.9", status: "failed", message: "The installer stopped before it finished.",
    results: [{ id: "codex", state: "stale", version: "9.9.8", observed: null }],
  });
  await open(page, control, "updates");
  await expect(page.locator("#control-update-state")).toHaveText("Update incomplete");
  await expect(page.locator("#control-update-status")).toHaveText("The installer stopped before it finished.");
  await expect(page.locator("#control-release-title")).toHaveText("Agentkit update needs attention");
  const scope = page.locator("#control-update-scope");
  await expect(scope.getByRole("heading", { name: "Tools included" })).toBeVisible();
  await expect(scope).toContainText("Codex");
  await expect(scope).toContainText("Installed 9.9.8 · Running version unknown · stale");
  const retry = page.getByRole("button", { name: "Retry update" });
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Finish updating Agentkit 9.9.9" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
});

test("a finished update says it was verified and hides Tools included", async ({ page, control }) => {
  covers("settings.updates");
  cache(control, []);
  job(control, {
    version: "9.9.9", installed: "9.9.9", status: "done", results: [{ id: "codex", state: "current", version: "9.9.9", observed: "9.9.9" }],
  });
  await open(page, control, "updates");
  await expect(page.locator("#control-update-state")).toHaveText("Up to date");
  await expect(page.locator("#control-update-status")).toHaveText("Agentkit 9.9.9 was verified.");
  await expect(page.locator("#control-update-scope")).toBeHidden();
});

test("Check now reports a refusal from the server", async ({ page, control }) => {
  covers("settings.updates");
  await open(page, control, "updates");
  await page.route("**/api/check", (route) => route.fulfill({ status: 409, json: { error: "Run Agentkit setup from the permanent installation to manage updates." } }));
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.locator("#control-update-status")).toContainText("Run Agentkit setup from the permanent installation");
  await expect(page.getByRole("button", { name: "Check now" })).toBeEnabled();
});

test("expiry during a service confirmation dismisses the dialog and prevents resubmission", async ({ page, control }) => {
  covers("settings.service");
  await fakeService(page);
  await open(page, control, "general");
  await page.route("**/api/control/service", route => route.fulfill({ status: 403, json: { error: "Open the dashboard using its launch link." } }));
  await page.locator("#control-uninstall").click();
  await page.locator("#control-review-confirm").click();
  await expect(page.locator("#settings-expired")).toBeVisible();
  await expect(page.locator("#control-review")).toBeHidden({ timeout: 2000 });
  await expect(page.locator("#control-uninstall")).toBeDisabled();
});

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { covers, expect, test } from "./fixtures.mts";

const pages = [
  { name: "integrations", query: "view=overview", heading: "Integrations" },
  { name: "setup", query: "view=setup", heading: null },
  { name: "settings general", query: "view=settings&section=general", heading: "Settings" },
  { name: "settings updates", query: "view=settings&section=updates", heading: "Settings" },
  { name: "analytics overview", query: "view=analytics&tab=overview", heading: "Analytics" },
  { name: "analytics delegation", query: "view=analytics&tab=delegation", heading: "Analytics" },
  { name: "analytics skills", query: "view=analytics&tab=skills", heading: "Analytics" },
  { name: "analytics references", query: "view=analytics&tab=references", heading: "Analytics" },
  { name: "analytics sessions", query: "view=analytics&tab=sessions", heading: "Analytics" },
  { name: "analytics task review", query: "view=analytics&tab=review", heading: "Analytics" },
] as const;
const sizes = [{ name: "desktop", width: 1440, height: 900 }, { name: "phone", width: 390, height: 844 }] as const;
const themes = ["light", "dark"] as const;

/** Opens a page with a fresh launch credential; resolves once the page has left its loading state. */
async function open(page: Page, origin: string, launch: string, query: string, theme: string): Promise<void> {
  const fragment = new URL(launch).hash;
  await page.goto(`${origin}/?${query}&theme=${theme}${fragment}`);
  await expect(page.locator("[data-control-page]:not([hidden])")).toHaveCount(1);
  await expect(page.locator("#control-auth-status")).toHaveText("");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  if (query.includes("view=overview")) await expect(page.locator("#control-inventory-rows .tr").first()).toBeVisible();
  if (query.includes("tab=review")) await expect(page.locator("#turn-sample")).toBeVisible();
  else if (query.includes("view=analytics")) await expect(page.locator("#updated")).not.toHaveText("loading");
  if (query.includes("view=setup")) await expect(page.locator("#control-setup")).not.toBeEmpty();
  if (query.includes("view=settings")) await expect(page.locator("#control-service-state")).not.toHaveText("Checking…");
}

for (const size of sizes) {
  for (const theme of themes) {
    test.describe(`${size.name} ${theme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height }, colorScheme: theme });
      for (const entry of pages) {
        test(`${entry.name} opens without console errors and passes the accessibility scan`, async ({ page, control }) => {
          const problems: string[] = [];
          page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
          page.on("response", (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${new URL(response.url()).pathname}`); });
          page.on("pageerror", (error) => { problems.push(`page: ${error.message}`); });
          await open(page, control.origin, control.launchUrl(), entry.query, theme);
          if (entry.heading) await expect(page.locator("[data-control-page]:not([hidden]) h1:visible").first()).toHaveText(entry.heading);
          const scan = await new AxeBuilder({ page }).analyze();
          const serious = scan.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")
            .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 4).join(", ")}`);
          expect(serious).toEqual([]);
          expect(problems).toEqual([]);
        });
      }
    });
  }
}

test("the rail and the phone bar open each page", async ({ page, control }) => {
  covers("nav.links", "nav.skip-link");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, control.origin, control.launchUrl(), "view=overview", "light");
  for (const [nav, view] of [["analytics", "analytics"], ["settings", "settings"], ["overview", "overview"]] as const) {
    await page.locator(`#rail a[data-nav="${nav}"]`).click();
    await expect(page).toHaveURL(new RegExp(`view=${view}`));
    await expect(page.locator(`[data-control-page="${view}"]`)).toBeVisible();
    await expect(page.locator(`#rail a[data-nav="${nav}"]`)).toHaveAttribute("aria-current", "page");
  }
  await page.locator('#rail a[data-nav="analytics"]').click();
  await page.locator('.tabs a[data-nav="analytics/skills"]').click();
  await expect(page).toHaveURL(/tab=skills/);
  await page.locator("#range-preset").selectOption("7");
  await page.locator('.tabs a[data-nav="analytics/references"]').click();
  await expect(page.locator('[data-analytics-tab="references"]')).toBeVisible();
  await expect(page.locator("#range-preset")).toHaveValue("7");
  await page.locator('.tabs a[data-nav="analytics/overview"]').click();
  await expect(page.locator('#range button[data-range="7"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator("#rail .brand").click();
  await expect(page).toHaveURL(/view=overview/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.mbar a[data-nav="settings"]').click();
  await expect(page.locator('[data-control-page="settings"]')).toBeVisible();
  await open(page, control.origin, control.launchUrl(), "view=settings&section=general", "light");
  await page.locator("a.skip").focus();
  await expect(page.locator("a.skip")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("the theme buttons set the theme and show the pressed one", async ({ page, control }) => {
  covers("settings.theme");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, control.origin, control.launchUrl(), "view=settings&section=general", "light");
  const html = page.locator("html");
  await page.locator('#theme button[data-v="dark"]').click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.locator('#theme button[data-v="dark"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/theme=dark/);
  await page.locator('#theme button[data-v="light"]').click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.locator('#theme button[data-v="system"]').click();
  await expect(html).not.toHaveAttribute("data-theme", /.+/);
  await expect(page).not.toHaveURL(/theme=/);
});

test("an expired session shows one recovery notice and disables update actions", async ({ page, control }) => {
  await open(page, control.origin, control.launchUrl(), "view=settings&section=general", "dark");
  for (const path of ["releases", "tool-updates", "control/settings", "session/remember", "settings"]) {
    await page.route("**/api/" + path, route => route.fulfill({ status: 403, json: { error: "Open the dashboard using its launch link." } }));
  }
  await page.locator('[data-nav="settings/updates"]').click();
  await expect(page.getByText(/session expired|launch link/i).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator("#control-check-releases")).toBeDisabled();
  await expect(page.locator("#tool-update-check")).toBeDisabled();
  await page.locator('[data-nav="settings/general"]').click();
  await expect(page.locator("#control-repair")).toBeDisabled();
  await expect(page.getByText(/session expired|launch link/i).filter({ visible: true })).toHaveCount(1);
});

test("expiry during a retention save preserves local settings actions", async ({ page, control }) => {
  await open(page, control.origin, control.launchUrl(), "view=settings&section=general", "dark");
  await page.route("**/api/settings", route => route.request().method() === "PUT"
    ? route.fulfill({ status: 403, json: { error: "Open the dashboard using its launch link." } }) : route.continue());
  await page.getByRole("button", { name: "Set days" }).click();
  await page.getByLabel("Days to keep").fill("30");
  await page.locator("#save-settings").click();
  await expect(page.locator("#settings-expired")).toBeVisible();
  await expect(page.locator("#save-settings")).toBeDisabled();
  await expect(page.locator("#control-copy-path")).toBeEnabled();
  await page.getByRole("button", { name: "Light" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

import { browserTest, expect, test } from "./fixtures.mts";
import { startControl } from "./seed.mts";

test("a page opened without a launch link says to use the shortcut", async ({ page, control }) => {
  await page.goto(`${control.origin}/?view=overview`);
  await expect(page.locator("#control-auth-status")).toHaveText("Open Agentkit Control from its operating system shortcut.");
  await expect(page.locator("#control-auth-status")).toHaveClass(/error/);
});

browserTest("an older bookmark that holds the bearer opens Analytics and clears it from the address", async ({ page }) => {
  const legacy = await startControl({ persistent: false });
  try {
    expect(new URL(legacy.url).hash).toMatch(/^#[a-f0-9]{64}$/);
    await page.goto(legacy.url);
    await expect(page.locator("#updated")).not.toHaveText("loading");
    await expect(page.locator("#control-auth-status")).toHaveText("");
    expect(new URL(page.url()).hash).toBe("");
  } finally { await legacy.close(); }
});

test("a click on the theme switch that misses its buttons changes nothing", async ({ page, control }) => {
  await page.goto(`${control.origin}/?view=settings&section=general&theme=dark${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("#theme").dispatchEvent("click");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(new URL(page.url()).searchParams.get("theme")).toBe("dark");
});

test("a click that lands on text inside the theme switch is ignored", async ({ page, control }) => {
  await page.goto(`${control.origin}/?view=settings&section=general&theme=light${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.locator("#theme button[data-v=dark]").evaluate((button) => {
    const text = button.firstChild ?? button.appendChild(document.createTextNode("Dark"));
    text.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("a launch that fails without a readable error still tells the user", async ({ page, control }) => {
  await page.addInitScript(() => { window.fetch = () => Promise.reject("offline"); });
  await page.goto(`${control.origin}/?view=overview${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#control-auth-status")).toHaveText("Could not authenticate the dashboard launch.");
});

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { covers } from "./fixtures.mts";
import { expect, test } from "./review-harness.mts";
import type { ControlApp } from "./seed.mts";

const dialog = (page: Page) => page.locator("#control-review");

async function openUpdates(page: Page, control: ControlApp): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${control.origin}/?view=settings&section=updates&theme=light${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#control-policy")).toBeEnabled();
}

test.describe("control review dialog", () => {
  test("Enable automatic updates names the change and Cancel leaves the policy alone", async ({ page, isolated }) => {
    covers("review.dialog");
    await openUpdates(page, isolated);
    await page.locator("#control-policy").selectOption("automatic");
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole("heading", { name: "Enable automatic updates" })).toBeVisible();
    await expect(dialog(page)).toContainText("preserves per-tool settings");
    await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator("#control-policy")).toHaveValue("manual");
    expect(JSON.parse(readFileSync(join(isolated.state, "control-release-policy.json"), "utf8")).policy).toBe("manual");
  });

  test("a finished change closes the dialog and the page confirms it", async ({ page, isolated }) => {
    covers("review.dialog");
    test.skip(process.platform === "win32", "The update schedule is registered with schtasks on Windows; this test scripts launchctl and systemctl.");
    // The scheduler stand-ins accept the new schedule.
    for (const name of ["launchctl", "systemctl"]) {
      writeFileSync(join(isolated.root, "bin", name), "#!/bin/sh\nexit 0\n");
    }
    await openUpdates(page, isolated);
    await page.locator("#control-policy").selectOption("automatic");
    await dialog(page).getByRole("button", { name: "Apply change" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator("#control-settings-status")).toHaveText("Update policy saved.");
    await expect(page.locator("#control-policy")).toHaveValue("automatic");
  });

  test("a change the system refuses closes the dialog and the page says why", async ({ page, isolated }) => {
    covers("review.dialog");
    test.skip(process.platform === "win32", "The update schedule is registered with schtasks on Windows; this test scripts launchctl and systemctl.");
    await openUpdates(page, isolated);
    // The scheduler stand-in refuses, as it does in the seeded home.
    await page.locator("#control-policy").selectOption("automatic");
    await dialog(page).getByRole("button", { name: "Apply change" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator("#control-settings-status")).toContainText(/registration failed/i);
    await expect(page.locator("#control-policy")).toHaveValue("manual");
  });
});

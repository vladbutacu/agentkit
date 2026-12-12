import { utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { covers } from "./fixtures.mts";
import { expect, openTool, test } from "./review-harness.mts";

const vault = (page: Page) => page.locator("#vault-review");
const notice = (page: Page) => page.locator("#inventory-notice");
const codexSwitch = (page: Page) => page.getByRole("switch", { name: "Enable Vault for Codex" });

test.describe("vault review dialog", () => {
  test("turning Vault off names the change, can be cancelled, and applies nothing until confirmed", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await expect(vault(page)).toBeVisible();
    await expect(vault(page).getByRole("heading", { name: "Review changes" })).toBeVisible();
    await expect(page.locator("#vault-review-summary")).toHaveText("Disable Vault for Codex");
    await expect(page.locator("#vault-review-choice")).toHaveText("Vault: disabled");
    await expect(page.locator("#vault-dream-field")).toBeHidden();
    await expect(page.locator("#vault-review-apply")).toBeFocused();
    await vault(page).getByRole("button", { name: "Cancel" }).click();
    await expect(vault(page)).toBeHidden();
    await expect(codexSwitch(page)).toBeChecked();
    expect(isolated.applied()).toEqual([]);
  });

  test("a finished change closes the dialog and the page confirms it", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(vault(page)).toBeHidden();
    await expect(notice(page)).toHaveText("Disable Vault for Codex: done.");
    expect(isolated.applied()).toEqual([{ tool: "codex", enabled: false }]);
  });

  test("a failed change shows its reason and a Close button", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    isolated.ending({ kind: "fail", message: "Codex refused the new Vault setting." });
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(page.locator("#vault-job-status")).toHaveText("Vault change failed: Codex refused the new Vault setting.");
    await expect(vault(page).getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await vault(page).getByRole("button", { name: "Close" }).click();
    await expect(vault(page)).toBeHidden();
    // The dialog is reusable: its button reads Cancel again.
    await codexSwitch(page).click();
    await expect(vault(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  test("a change that could not be verified shows its outcome", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    isolated.ending({ kind: "unverified" });
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(page.locator("#vault-job-status")).toHaveText("Vault change failed · partial.");
    await expect(vault(page).getByRole("button", { name: "Close" })).toBeVisible();
  });

  test("an installer that stops without finishing reports the change as interrupted", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    writeFileSync(join(isolated.root, "release", "hooks", "runtime", "install.mjs"), "process.exit(1);\n");
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(page.locator("#vault-job-status")).toHaveText("Vault change failed · interrupted.");
    await expect(vault(page).getByRole("button", { name: "Close" })).toBeVisible();
  });

  test("a plan that is out of date cannot be applied", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await expect(page.locator("#vault-review-apply")).toBeEnabled();
    // The installation changes after the plan was prepared.
    utimesSync(join(isolated.state, "vault-profiles.json"), new Date(), new Date(Date.now() + 5_000));
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(page.locator("#vault-job-status")).toHaveText("This plan expired or the installation changed. Review a new plan.");
    expect(isolated.applied()).toEqual([]);
  });

  test("a plan that ran past its time limit is refused in the page", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    await page.addInitScript(() => {
      const now = Date.now.bind(Date);
      Object.assign(window, { skew: 0 });
      Date.now = () => now() + (window as unknown as { skew: number }).skew;
    });
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await expect(page.locator("#vault-review-apply")).toBeEnabled();
    await page.evaluate(() => { (window as unknown as { skew: number }).skew = 11 * 60_000; });
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(page.locator("#vault-job-status")).toHaveText("This plan expired. Close this review and prepare a new plan.");
    await expect(page.locator("#vault-review-apply")).toBeDisabled();
    expect(isolated.applied()).toEqual([]);
  });

  test("a change that cannot be planned says why in the page", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    await openTool(page, isolated, "codex");
    // The installation record is lost after the page was drawn.
    isolated.writeState("delivery.json", { complete: false, resolved: {} });
    await page.getByRole("button", { name: "Repair", exact: true }).click();
    await expect(notice(page)).toHaveText("This tool has no verified Agentkit enrollment.");
    await expect(notice(page)).toHaveClass(/error/);
    await expect(vault(page)).toBeHidden();
  });

  test("turning Vault on while another tool owns it is refused with the reason", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    isolated.writeState("vault-profiles.json", { tools: { codex: false, claude: false, cursor: false } });
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await expect(notice(page)).toHaveClass(/error/);
    await expect(notice(page)).toContainText("Vault");
    await expect(vault(page)).toBeHidden();
    await expect(codexSwitch(page)).not.toBeChecked();
  });

  test("five changes applied back to back all succeed", async ({ page, isolated }) => {
    covers("review.vault-dialog", "review.dialog");
    await openTool(page, isolated, "codex");
    const repair = page.getByRole("button", { name: "Repair", exact: true });
    const links = page.getByRole("group", { name: "Installation method" }).getByRole("button", { name: "Linked skills" });
    const steps = [
      [repair, "Repair Agentkit for Codex", { tool: "codex", action: "repair" }],
      [links, "Link skills for Codex", { tool: "codex", action: "delivery", value: "links" }],
      [repair, "Repair Agentkit for Codex", { tool: "codex", action: "repair" }],
      [links, "Link skills for Codex", { tool: "codex", action: "delivery", value: "links" }],
      [codexSwitch(page), "Disable Vault for Codex", { tool: "codex", enabled: false }],
    ] as const;
    for (const [control, title] of steps) {
      await control.click();
      await expect(page.locator("#vault-review-summary")).toHaveText(title);
      await vault(page).getByRole("button", { name: "Apply change" }).click();
      await expect(vault(page)).toBeHidden();
      await expect(notice(page)).toHaveText(`${title}: done.`);
    }
    expect(isolated.applied()).toEqual(steps.map((step) => step[2]));
  });
});

test.describe("installer changes in the vault review dialog", () => {
  const cases = [
    { tool: "codex", open: (page: Page) => page.getByRole("button", { name: "Repair", exact: true }), title: "Repair Agentkit for Codex", text: "Restores Agentkit's managed integration.", choice: { tool: "codex", action: "repair" } },
    { tool: "opencode", open: (page: Page) => page.getByRole("button", { name: "Remove", exact: true }), title: "Remove Agentkit from OpenCode", text: "Removes Agentkit's managed plugin and skills for this tool.", choice: { tool: "opencode", action: "remove" } },
    { tool: "freehand", open: (page: Page) => page.getByRole("button", { name: "Install Agentkit" }), title: "Install Agentkit for Freehand", text: "Adds the Agentkit integration.", choice: { tool: "freehand", action: "install" } },
    { tool: "codex", open: (page: Page) => page.getByRole("group", { name: "Installation method" }).getByRole("button", { name: "Linked skills" }), title: "Link skills for Codex", text: "Link Agentkit skills.", choice: { tool: "codex", action: "delivery", value: "links" } },
    { tool: "opencode", open: (page: Page) => page.getByRole("button", { name: "Repair", exact: true }), title: "Repair Agentkit for OpenCode", text: "Restores Agentkit's managed integration.", choice: { tool: "opencode", action: "repair" } },
  ];
  for (const entry of cases) {
    test(`${entry.title}: the dialog names the change, then applies it`, async ({ page, isolated }) => {
      covers("review.vault-dialog");
      await openTool(page, isolated, entry.tool);
      await entry.open(page).click();
      await expect(page.locator("#vault-review-summary")).toHaveText(entry.title);
      await expect(page.locator("#vault-review-choice")).toHaveText(entry.text);
      await vault(page).getByRole("button", { name: "Apply change" }).click();
      await expect(vault(page)).toBeHidden();
      await expect(notice(page)).toHaveText(`${entry.title}: done.`);
      expect(isolated.applied()).toEqual([entry.choice]);
    });
  }

  test("a failed install shows its reason, and cancelling applies nothing", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    isolated.ending({ kind: "fail", message: "Freehand is not on the PATH." });
    await openTool(page, isolated, "freehand");
    await page.getByRole("button", { name: "Install Agentkit" }).click();
    await vault(page).getByRole("button", { name: "Cancel" }).click();
    expect(isolated.applied()).toEqual([]);
    await page.getByRole("button", { name: "Install Agentkit" }).click();
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(page.locator("#vault-job-status")).toHaveText("Change failed: Freehand is not on the PATH.");
    await expect(vault(page).getByRole("button", { name: "Close" })).toBeVisible();
  });
});

test.describe("nightly dream choice", () => {
  test("turning off the runner's Vault asks what happens to the dream, then previews the plan", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    isolated.writeState("dream.json", { runner: "codex" });
    isolated.writeState("vault-profiles.json", { tools: { codex: true, claude: true, cursor: false } });
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await expect(page.locator("#vault-dream-field")).toBeVisible();
    await expect(page.locator("#vault-review-choice")).toHaveText("The current nightly dream uses this Vault integration.");
    await expect(page.locator("#vault-job-status")).toHaveText("Choose a dream action to prepare the plan.");
    await expect(page.locator("#vault-review-apply")).toBeDisabled();
    await expect(page.locator("#vault-dream-choice")).toBeFocused();
    await expect(page.locator("#vault-dream-choice option")).toHaveText(["Stop the nightly dream", "Run it with Codex", "Run it with Claude Code"]);

    // Codex cannot keep running a dream without its own Vault.
    await page.locator("#vault-dream-choice").selectOption("codex");
    await page.getByRole("button", { name: "Update preview" }).click();
    await expect(page.locator("#vault-review-apply")).toBeDisabled();
    await expect(page.locator("#vault-dream-field")).toBeVisible();

    await page.locator("#vault-dream-choice").selectOption("claude");
    await page.getByRole("button", { name: "Update preview" }).click();
    await expect(page.locator("#vault-review-choice")).toHaveText("Vault: disabled · Nightly dream: run with Claude Code");
    await expect(page.locator("#vault-dream-field")).toBeHidden();
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(vault(page)).toBeHidden();
    await expect(notice(page)).toHaveText("Disable Vault for Codex: done.");
    expect(isolated.applied()).toEqual([{ tool: "codex", enabled: false, dream: "claude" }]);
  });

  test("stopping the nightly dream is a choice too", async ({ page, isolated }) => {
    covers("review.vault-dialog");
    isolated.writeState("dream.json", { runner: "codex" });
    await openTool(page, isolated, "codex");
    await codexSwitch(page).click();
    await page.getByRole("button", { name: "Update preview" }).click();
    await expect(page.locator("#vault-review-choice")).toHaveText("Vault: disabled · Nightly dream: stopped");
    await vault(page).getByRole("button", { name: "Apply change" }).click();
    await expect(vault(page)).toBeHidden();
    expect(isolated.applied()).toEqual([{ tool: "codex", enabled: false, dream: "none" }]);
  });
});

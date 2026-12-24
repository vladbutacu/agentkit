import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { covers, expect, test as base } from "./fixtures.mts";
import { startControl, type ControlApp } from "./seed.mts";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import type { CodexHookTrust } from "../../hooks/telemetry/codex-hooks.mts";

/** What the fake Codex reports, and a gate a test can hold to watch the "Checking…" state. */
type Probe = { trust: CodexHookTrust; gate?: Promise<void>; calls: number; lastCall: number };
type Fixtures = { probe: Probe; app: ControlApp };

// Each test gets its own fake home, because tests change tools, release notes and the Codex hook answer.
const test = base.extend<Fixtures>({
  probe: async ({}, use) => { await use({ trust: { status: "trusted", total: 3 }, calls: 0, lastCall: 0 }); },
  app: async ({ probe }, use) => {
    const app = await startControl({
      codexHookTrust: async () => { probe.calls++; probe.lastCall = Date.now(); await probe.gate; return probe.trust; },
    });
    try { await use(app); } finally { await app.close(); }
  },
});

/** Control reuses a Codex answer for two seconds, so wait for that to pass, then ask again. */
async function recheck(button: Locator, probe: Probe): Promise<void> {
  const before = probe.calls;
  await expect.poll(() => Date.now() - probe.lastCall, { timeout: 15_000, intervals: [100] }).toBeGreaterThan(2_100);
  await button.click();
  await expect.poll(() => probe.calls).toBeGreaterThan(before);
}

const json = (path: string, value: unknown) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

async function open(page: Page, app: ControlApp, query = "view=overview"): Promise<void> {
  await page.goto(`${app.origin}/?${query}&theme=light${new URL(app.launchUrl()).hash}`);
  await expect(page.locator("#control-inventory-rows .tr").first()).toBeVisible();
  await expect(page.locator("#control-overview-notice")).toContainText("set up");
}

const row = (page: Page, id: string): Locator => page.locator(`#control-inventory-rows .tr[data-id="${id}"]`);
const rowStatus = (page: Page, id: string): Locator => row(page, id).locator(".st");
const panel = (page: Page): Locator => page.locator("#sheet");
const panelTitle = (page: Page): Locator => page.locator("#inventory-tools h2");
const review = (page: Page): Locator => page.locator("#vault-review");

/** Waits for the review dialog and returns its change summary. */
async function reviewSummary(page: Page, text: string): Promise<void> {
  await expect(review(page)).toBeVisible();
  await expect(page.locator("#vault-review-summary")).toHaveText(text);
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1440, height: 900 }); });

test("the tool list shows each tool with its logo, status, version, method and vault", async ({ page, app }) => {
  covers("integrations.tool-row", "integrations.setup-link");
  await open(page, app);
  await expect(page.locator("#control-overview-notice")).toHaveText("10 of 11 set up");
  await expect(page.locator("#control-inventory-rows .tr")).toHaveCount(11);
  const names = ["Codex", "Claude Code", "Kiro IDE", "Kiro CLI", "Kiro Crew", "Cursor", "Kilo", "OpenCode", "Mistral Vibe", "Freehand", "Pi"];
  for (const [index, name] of names.entries()) {
    const tool = page.locator("#control-inventory-rows .tr").nth(index);
    await expect(tool.locator(".nm")).toHaveText(name);
    await expect(tool.locator(".nm .mark")).toHaveCount(1);
  }
  const codex = row(page, "codex");
  await expect(rowStatus(page, "codex")).toHaveText("Up to date");
  await expect(codex).toContainText("9.9.9");
  await expect(codex).toContainText("Native plugin");
  await expect(row(page, "kilo")).toContainText("Linked skills");
  await expect(row(page, "kilo")).toContainText("On");
  await expect(row(page, "freehand")).toContainText("—");
  // A logo that is shown has loaded; a tool without a logo falls back to initials.
  const logos = await page.locator("#control-inventory-rows .mark.logo img:visible").evaluateAll(
    (images) => (images as HTMLImageElement[]).map((image) => image.complete && image.naturalWidth > 0));
  expect(logos.length).toBeGreaterThanOrEqual(11);
  expect(logos.every(Boolean)).toBe(true);
  await page.getByRole("link", { name: /Set up tools/ }).first().click();
  await expect(page).toHaveURL(/view=setup/);
  await expect(page.locator("#control-setup")).not.toBeEmpty();
});

test("every status the page can show appears with its label", async ({ page, app }) => {
  covers("integrations.tool-row");
  const home = app.home;
  // Not detected: no profile folder and no command.
  rmSync(join(home, ".freehand"), { recursive: true, force: true });
  rmSync(join(app.root, "bin", "freehand"));
  // Missing: Codex has no Agentkit plugin entry.
  writeFileSync(join(home, ".codex", "config.toml"), "[plugins]\n");
  // Disabled: Claude Code has the plugin switched off.
  json(join(home, ".claude", "settings.json"), { enabledPlugins: { "agentkit@agentkit": false } });
  // Drifted: Cursor has an older plugin than the release.
  json(join(home, ".cursor", "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"), { name: "agentkit", version: "9.9.8" });
  // Unknown: Pi lists no Agentkit package.
  json(join(home, ".pi", "agent", "settings.json"), { packages: [] });
  // Unmanaged: Kilo has a skill link that points somewhere else.
  const other = join(app.root, "elsewhere", "design");
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, "SKILL.md"), "---\nname: design\n---\n");
  rmSync(join(home, ".kilo", "skills", "design"));
  symlinkSync(other, join(home, ".kilo", "skills", "design"));
  // Reload needed: OpenCode last reported an older version while running.
  writeEvents([{ at: Date.now() + 1_000, host: "opencode", session: "ffffffffffffffff", kind: "plugin-version", name: "9.9.8" }],
    join(app.state, "telemetry"));
  await open(page, app);
  const expected: Record<string, string> = {
    codex: "Missing", claude: "Disabled", cursor: "Drifted", pi: "Unknown", kilo: "Drifted",
    opencode: "Reload needed", freehand: "Not detected", "kiro-cli": "Up to date",
  };
  for (const [id, label] of Object.entries(expected)) await expect(rowStatus(page, id), id).toHaveText(label);
});

test("a present tool that was never set up reads Not set up, and a foreign skill link reads Unmanaged", async ({ page, app }) => {
  covers("integrations.tool-row");
  writeFileSync(join(app.home, ".codex", "config.toml"),
    `[plugins."agentkit@agentkit"]\nenabled = true\n\n[marketplaces.agentkit]\nsource_type = "local"\nsource = ${JSON.stringify(join(app.root, "elsewhere"))}\n`);
  mkdirSync(join(app.root, "elsewhere"), { recursive: true });
  await open(page, app);
  await expect(rowStatus(page, "freehand")).toHaveText("Not set up");
  await expect(rowStatus(page, "codex")).toHaveText("Unmanaged");
});

test("the hook trust alert counts hooks, marks Codex and re-checks on request", async ({ page, app, probe }) => {
  covers("integrations.hook-check", "integrations.tool-row");
  probe.trust = { status: "needs-review", total: 3, pending: 2 };
  await open(page, app);
  const alert = page.locator("#codex-hook-notice");
  await expect(alert).toBeVisible();
  await expect(page.locator("#codex-hook-title")).toHaveText("Codex is not running 2 Agentkit hooks");
  await expect(rowStatus(page, "codex")).toHaveText("Hooks need trust");
  await expect(page.locator("#control-overview-notice")).toHaveText("1 tool needs attention · 10 of 11 set up");
  // The panel repeats the alert and has its own Check again.
  await row(page, "codex").click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator(".notice")).toContainText("Codex is not running 2 Agentkit hooks");
  await expect(panel(page).getByText("Plugins › Agentkit and choose Trust all")).toBeVisible();
  // A re-check asks Codex again; hold the answer to see the busy state, then trust one hook less.
  let release!: () => void;
  probe.gate = new Promise<void>((resolve) => { release = resolve; });
  probe.trust = { status: "needs-review", total: 3, pending: 1 };
  await recheck(page.locator("#codex-hook-check"), probe);
  await expect(page.locator("#codex-hook-check")).toBeDisabled();
  await expect(page.locator("#codex-hook-check")).toHaveText("Checking…");
  release();
  await expect(page.locator("#codex-hook-title")).toHaveText("Codex is not running 1 Agentkit hook");
  await expect(page.locator("#codex-hook-check")).toHaveText("Check again");
  await expect(page.locator("#codex-hook-check")).toBeEnabled();
  // The alert sits outside the panel, so using it closed the panel. The panel has its own Check again.
  await expect(panel(page)).toBeHidden();
  await row(page, "codex").click();
  await expect(panel(page).locator(".notice")).toContainText("Codex is not running 1 Agentkit hook");
  // Trusting everything clears the alert, the status and the panel's notice.
  probe.gate = undefined;
  probe.trust = { status: "trusted", total: 3 };
  await recheck(panel(page).getByRole("button", { name: "Check again" }), probe);
  await expect(alert).toBeHidden();
  await expect(rowStatus(page, "codex")).toHaveText("Up to date");
  await expect(panel(page).locator(".notice")).toHaveCount(0);
  await expect(page.locator("#control-overview-notice")).toHaveText("10 of 11 set up");
});

test("a tool panel redrawn during a Codex check keeps showing that it is checking", async ({ page, app, probe }) => {
  covers("integrations.hook-check");
  probe.trust = { status: "needs-review", total: 3, pending: 2 };
  await open(page, app);
  await row(page, "codex").click();
  await expect(panel(page).locator(".notice")).toContainText("Codex is not running 2 Agentkit hooks");
  let release!: () => void;
  probe.gate = new Promise<void>((resolve) => { release = resolve; });
  await recheck(panel(page).getByRole("button", { name: "Check again" }), probe);
  // Navigating inside the page draws the panel again while the answer is still on its way.
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  await expect(panel(page).getByRole("button", { name: "Checking…" })).toBeVisible();
  release();
  await expect(panel(page).getByRole("button", { name: "Check again" })).toBeVisible();
});

test("a Codex check that fails shows no alert", async ({ page, app, probe }) => {
  covers("integrations.hook-check");
  probe.trust = { status: "unknown" };
  await open(page, app);
  await expect(page.locator("#codex-hook-notice")).toBeHidden();
  await expect(rowStatus(page, "codex")).toHaveText("Up to date");
});

test("the update notice offers the review of the newer release", async ({ page, app }) => {
  covers("integrations.release-review");
  json(join(app.state, "control-release-cache.json"), {
    checkedAt: Date.now(), attemptedAt: Date.now(), error: null,
    releases: [{ version: "9.9.10", markdown: "## Changes\n\n- A fix" }],
  });
  await open(page, app);
  await expect(page.locator("#control-release-title")).toHaveText("Agentkit 9.9.10 is available");
  await page.locator("#control-release-review").click();
  const dialog = page.locator("#control-review");
  await expect(dialog).toBeVisible();
  await expect(page.locator("#control-review-title")).toHaveText("Install Agentkit 9.9.10");
  await expect(dialog.getByText("Codex · 9.9.9")).toBeVisible();
  await page.locator("#control-review-close").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#control-release-review")).toBeFocused();
});

test("while an update runs, Review update opens the Updates page instead", async ({ page, app }) => {
  covers("integrations.release-review");
  json(join(app.state, "control-release-cache.json"), {
    checkedAt: Date.now(), attemptedAt: Date.now(), error: null, releases: [{ version: "9.9.10", markdown: "- A fix" }],
  });
  json(join(app.state, "control-release-update.json"), {
    repo: join(app.root, "release"), id: randomUUID(), version: "9.9.10", installed: "9.9.9", baseline: "a".repeat(64),
    tools: ["codex"], status: "queued", updatedAt: Date.now(),
  });
  await open(page, app);
  await expect(page.locator("#control-release-notice")).toBeVisible();
  await page.locator("#control-release-review").click();
  await expect(page).toHaveURL(/section=updates/);
  await expect(page.locator("#control-updates-title")).toBeFocused();
});

test("a tool row opens its panel, moves focus into it and switches to another tool", async ({ page, app }) => {
  covers("integrations.tool-row", "integrations.panel");
  await open(page, app);
  await expect(panel(page)).toBeHidden();
  await row(page, "codex").click();
  await expect(panel(page)).toBeVisible();
  await expect(page).toHaveURL(/tool=codex/);
  await expect(panelTitle(page)).toHaveText("Codex");
  await expect(panelTitle(page)).toBeFocused();
  await expect(row(page, "codex")).toHaveAttribute("aria-current", "true");
  await expect(panel(page).locator(".sub-st")).toHaveText("Up to date");
  // Version facts.
  const facts = panel(page).locator("dl.facts");
  await expect(facts).toContainText("Installed");
  await expect(facts).toContainText("9.9.9");
  await expect(facts).toContainText("Running");
  await expect(facts).toContainText("Last seen");
  // Another row switches the panel and moves the selection.
  await row(page, "kilo").click();
  await expect(panelTitle(page)).toHaveText("Kilo");
  await expect(panelTitle(page)).toBeFocused();
  await expect(page).toHaveURL(/tool=kilo/);
  await expect(row(page, "kilo")).toHaveAttribute("aria-current", "true");
  await expect(page.locator('#control-inventory-rows [aria-current="true"]')).toHaveCount(1);
  // Kilo has no native plugin: the method is fixed text rather than a choice.
  await expect(panel(page).getByRole("button", { name: "Native plugin" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Linked skills" })).toBeVisible();
});

test("the panel closes by its button, Escape, an outside click and a page change, and gives focus back", async ({ page, app }) => {
  covers("integrations.panel", "integrations.tool-row");
  await open(page, app);
  // Button: focus returns to the row that opened it.
  await row(page, "codex").focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  await page.getByRole("button", { name: "Close tool details" }).click();
  await expect(panel(page)).toBeHidden();
  await expect(page).not.toHaveURL(/tool=/);
  await expect(row(page, "codex")).toBeFocused();
  await expect(page.locator('#control-inventory-rows [aria-current="true"]')).toHaveCount(0);
  // Escape.
  await row(page, "claude").focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(page).not.toHaveURL(/tool=/);
  await expect(row(page, "claude")).toBeFocused();
  // Outside click.
  await row(page, "pi").click();
  await expect(panel(page)).toBeVisible();
  await page.locator("#control-integrations-title").click();
  await expect(panel(page)).toBeHidden();
  await expect(page).not.toHaveURL(/tool=/);
  // Page change.
  await row(page, "pi").click();
  await expect(panel(page)).toBeVisible();
  await page.locator('#rail a[data-nav="analytics"]').click();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('[data-control-page="analytics"]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-control-page="overview"]')).toBeVisible();
});

test("the panel and its dialogs work with the keyboard alone", async ({ page, app }) => {
  covers("integrations.panel", "integrations.tool-row");
  await open(page, app);
  await row(page, "codex").focus();
  await page.keyboard.press("Enter");
  await expect(panelTitle(page)).toBeFocused();
  // Tab reaches the close button, then the method choices, help, Vault switch, setup link and actions in order.
  const order: string[] = [];
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return active?.getAttribute("aria-label") ?? active?.textContent?.trim() ?? active?.tagName ?? "";
    }));
    if (order.at(-1) === "Remove") break;
  }
  expect(order).toEqual(expect.arrayContaining(["Close tool details", "Linked skills", "Native plugin", "About installation methods",
    "Enable Vault for Codex", "Repair", "Remove"]));
  expect(order.indexOf("Repair")).toBeLessThan(order.indexOf("Remove"));
  // Space on the Vault switch asks for a review; Escape closes the review and focus returns to the switch.
  const vault = page.getByRole("switch", { name: "Enable Vault for Codex" });
  await vault.focus();
  await page.keyboard.press("Space");
  await reviewSummary(page, "Disable Vault for Codex");
  await page.keyboard.press("Escape");
  await expect(review(page)).toBeHidden();
  await expect(panel(page)).toBeVisible();
  // Escape with nothing else open closes the panel and returns to the row.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(row(page, "codex")).toBeFocused();
});

test("the installed-as choice shows the current method and opens a review to change it", async ({ page, app }) => {
  covers("integrations.panel");
  await open(page, app);
  await row(page, "codex").click();
  const method = panel(page).getByRole("group", { name: "Installation method" });
  await expect(method.getByRole("button", { name: "Native plugin" })).toHaveAttribute("aria-pressed", "true");
  await expect(method.getByRole("button", { name: "Linked skills" })).toHaveAttribute("aria-pressed", "false");
  // The current choice does nothing.
  await method.getByRole("button", { name: "Native plugin" }).click();
  await expect(review(page)).toBeHidden();
  await method.getByRole("button", { name: "Linked skills" }).click();
  await reviewSummary(page, "Link skills for Codex");
  await expect(page.locator("#vault-review-apply")).toBeEnabled();
  await page.locator("#vault-review-cancel").click();
  await expect(review(page)).toBeHidden();
  // The method did not change.
  await expect(method.getByRole("button", { name: "Native plugin" })).toHaveAttribute("aria-pressed", "true");
  // A tool linked today can move to its native plugin.
  await row(page, "cursor").click();
  await expect(panelTitle(page)).toHaveText("Cursor");
  await panel(page).getByRole("group", { name: "Installation method" }).getByRole("button", { name: "Linked skills" }).click();
  await reviewSummary(page, "Link skills for Cursor");
  await page.locator("#vault-review-cancel").click();
});

test("the help button explains the installation methods and closes on a second click, Escape or an outside click", async ({ page, app }) => {
  covers("integrations.help", "integrations.panel");
  await open(page, app);
  await row(page, "codex").click();
  const help = panel(page).getByRole("button", { name: "About installation methods" });
  const tip = panel(page).locator("#method-help-codex");
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await help.click();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("Linked skills");
  await expect(tip).toContainText("Native plugin");
  await expect(tip).toContainText("Automatic");
  await help.click();
  await page.mouse.move(0, 0);
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await expect(tip).toBeHidden();
  // Opening the Vault help closes the other one.
  await help.click();
  const vaultHelp = panel(page).getByRole("button", { name: "About Vault" });
  await vaultHelp.click();
  await expect(vaultHelp).toHaveAttribute("aria-expanded", "true");
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await expect(panel(page).locator("#vault-help-codex")).toContainText("Obsidian vault");
  // Escape closes the help tip.
  await page.keyboard.press("Escape");
  await expect(panel(page).locator("#vault-help-codex")).toBeHidden();
  // A click elsewhere in the panel closes a help tip too.
  await row(page, "codex").click();
  await help.click();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await panelTitle(page).click();
  await expect(help).toHaveAttribute("aria-expanded", "false");
});

test("the Vault switch shows the saved choice and opens a review to turn it off or on", async ({ page, app }) => {
  covers("integrations.panel");
  await open(page, app);
  await row(page, "codex").click();
  const vault = panel(page).getByRole("switch", { name: "Enable Vault for Codex" });
  await expect(vault).toBeChecked();
  await vault.click();
  await reviewSummary(page, "Disable Vault for Codex");
  await expect(page.locator("#vault-review-choice")).toContainText("Vault: disabled");
  // The switch only moves once the change is applied.
  await expect(vault).toBeChecked();
  await page.locator("#vault-review-cancel").click();
  await expect(review(page)).toBeHidden();
  await expect(vault).toBeChecked();
  // Claude Code has it saved as off, and only one tool may run the nightly Vault job: the reason is shown.
  await row(page, "claude").click();
  const claudeVault = panel(page).getByRole("switch", { name: "Enable Vault for Claude Code" });
  await expect(claudeVault).not.toBeChecked();
  await claudeVault.click();
  await expect(page.locator("#inventory-notice")).toHaveText("Vault is already enabled in codex. Turn it off there before enabling it here.");
  await expect(page.locator("#inventory-notice")).toHaveClass(/error/);
  await expect(review(page)).toBeHidden();
  await expect(claudeVault).not.toBeChecked();
  // A tool whose Vault is shared has no switch, only a setup link.
  await row(page, "kiro-cli").click();
  await expect(panelTitle(page)).toHaveText("Kiro CLI");
  await expect(panel(page).getByRole("switch")).toHaveCount(0);
  await expect(panel(page).getByRole("link", { name: /Change in setup/ }).first()).toBeVisible();
});

test("Vault can be enabled for a tool when no other tool has it on", async ({ page, app }) => {
  covers("integrations.panel");
  json(join(app.state, "vault-profiles.json"), {
    tools: Object.fromEntries(["codex", "claude", "cursor", "crew", "kilo", "opencode", "vibe", "freehand", "pi", "kiro-cli", "kiro-ide"].map((tool) => [tool, false])),
  });
  await open(page, app);
  await row(page, "claude").click();
  const vault = panel(page).getByRole("switch", { name: "Enable Vault for Claude Code" });
  await expect(vault).not.toBeChecked();
  await vault.click();
  await reviewSummary(page, "Enable Vault for Claude Code");
  await expect(page.locator("#vault-review-choice")).toContainText("Vault: enabled");
  await expect(vault).not.toBeChecked();
  await page.locator("#vault-review-cancel").click();
  await expect(review(page)).toBeHidden();
});

test("Repair opens its review and Remove asks for confirmation before changing anything", async ({ page, app }) => {
  covers("integrations.panel");
  await open(page, app);
  await row(page, "kilo").click();
  await expect(panel(page).locator(".psec", { hasText: "Maintenance" })).toBeVisible();
  await panel(page).getByRole("button", { name: "Repair", exact: true }).click();
  await reviewSummary(page, "Repair Agentkit for Kilo");
  await expect(page.locator("#vault-review-choice")).toContainText("Restores Agentkit's managed integration.");
  await page.locator("#vault-review-cancel").click();
  await expect(review(page)).toBeHidden();
  await expect(panel(page).locator(".psec.danger")).toContainText("Remove Agentkit");
  await panel(page).getByRole("button", { name: "Remove", exact: true }).click();
  await reviewSummary(page, "Remove Agentkit from Kilo");
  await expect(page.locator("#vault-review-choice")).toContainText("Removes Agentkit's managed plugin and skills");
  // Nothing was removed.
  await page.locator("#vault-review-cancel").click();
  await expect(row(page, "kilo")).toContainText("Linked skills");
  await expect(rowStatus(page, "kilo")).toHaveText("Up to date");
});

test("confirming a change that the installer cannot finish shows the failure and a Close button", async ({ page, app }) => {
  covers("integrations.panel");
  await open(page, app);
  await row(page, "kilo").click();
  await panel(page).getByRole("button", { name: "Repair", exact: true }).click();
  await reviewSummary(page, "Repair Agentkit for Kilo");
  // The seeded release has a stand-in installer that always fails.
  await page.locator("#vault-review-apply").click();
  await expect(page.locator("#vault-job-status")).toContainText("Change failed", { timeout: 20_000 });
  await expect(page.locator("#vault-review-cancel")).toHaveText("Close");
  await page.locator("#vault-review-cancel").click();
  await expect(review(page)).toBeHidden();
});

test("a tool that is present but not set up offers Install, and one that is missing offers setup", async ({ page, app }) => {
  covers("integrations.panel", "integrations.setup-link");
  await open(page, app);
  await row(page, "freehand").click();
  await expect(panelTitle(page)).toHaveText("Freehand");
  await expect(panel(page).locator(".sub-st")).toHaveText("Not set up");
  await expect(panel(page)).toContainText("Detected. Agentkit is not installed in this tool yet.");
  await panel(page).getByRole("button", { name: "Install Agentkit" }).click();
  await reviewSummary(page, "Install Agentkit for Freehand");
  await page.locator("#vault-review-cancel").click();
  await expect(panel(page).getByRole("switch")).toHaveCount(0);
});

test("a tool that is not on this computer points to setup", async ({ page, app }) => {
  covers("integrations.panel", "integrations.setup-link");
  rmSync(join(app.home, ".freehand"), { recursive: true, force: true });
  rmSync(join(app.root, "bin", "freehand"));
  await open(page, app);
  await row(page, "freehand").click();
  await expect(panel(page).locator(".sub-st")).toHaveText("Not detected");
  await expect(panel(page)).toContainText("Not detected on this computer.");
  await panel(page).getByRole("link", { name: "Open Set up tools" }).click();
  await expect(page).toHaveURL(/view=setup/);
  await expect(panel(page)).toBeHidden();
  await expect(page.locator("#control-setup")).not.toBeEmpty();
});

test("Kiro CLI and Kiro IDE share one root, so removal is done in setup", async ({ page, app }) => {
  covers("integrations.panel", "integrations.setup-link");
  await open(page, app);
  await row(page, "kiro-cli").click();
  await expect(panelTitle(page)).toHaveText("Kiro CLI");
  const danger = panel(page).locator(".psec.danger");
  await expect(danger).toContainText("Remove Agentkit");
  await expect(danger.getByRole("button")).toHaveCount(0);
  await danger.getByRole("link", { name: /Change in setup/ }).click();
  await expect(page).toHaveURL(/view=setup/);
});

test("a reload-needed tool explains which version still runs", async ({ page, app }) => {
  covers("integrations.panel", "integrations.tool-row");
  writeEvents([{ at: Date.now() + 1_000, host: "kilo", session: "ffffffffffffffff", kind: "plugin-version", name: "9.9.8" }],
    join(app.state, "telemetry"));
  await open(page, app);
  await expect(rowStatus(page, "kilo")).toHaveText("Reload needed");
  await row(page, "kilo").click();
  await expect(panel(page).locator(".notice")).toContainText("Kilo still runs 9.9.8. Reload it to use 9.9.9.");
});

test("the panel and the review dialog pass the accessibility scan", async ({ page, app }) => {
  covers("integrations.panel");
  await open(page, app);
  await row(page, "codex").click();
  await expect(panelTitle(page)).toBeFocused();
  await expect(panel(page)).toHaveCSS("opacity", "1");
  const serious = async () => (await new AxeBuilder({ page }).analyze()).violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 3).join(", ")}`);
  expect(await serious()).toEqual([]);
  await panel(page).getByRole("button", { name: "Repair", exact: true }).click();
  await reviewSummary(page, "Repair Agentkit for Codex");
  expect(await serious()).toEqual([]);
});

test("on a phone the panel opens over the list and closes again", async ({ page, app }) => {
  covers("integrations.panel", "integrations.tool-row");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app);
  await row(page, "codex").click();
  await expect(panel(page)).toBeVisible();
  await expect(panelTitle(page)).toHaveText("Codex");
  await expect.poll(async () => {
    const box = await panel(page).boundingBox();
    return box ? [Math.round(box.x), Math.round(box.x + box.width)] : null;
  }).toEqual([0, 390]);
  await page.getByRole("button", { name: "Close tool details" }).click();
  await expect(panel(page)).toBeHidden();
});

import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Page } from "@playwright/test";
import { browserTest as base, covers, expect } from "./fixtures.mts";
import { startControl, type ControlApp } from "./seed.mts";

/** Setup changes the fake home, so each test starts its own Control instead of sharing the worker's. */
const test = base.extend<{ control: ControlApp }>({
  control: async ({}, use) => {
    const control = await startControl({ releaseInHome: true });
    try { await use(control); } finally { await control.close(); }
  },
});

const repoFile = (path: string) => new URL(`../../dist/${path}`, import.meta.url);

/** Swaps the harness's inert installer for the real one, so Apply changes the fake home. */
function useRealInstaller(control: ControlApp): void {
  const release = control.release;
  const copy = (path: string) => {
    mkdirSync(dirname(join(release, path)), { recursive: true });
    copyFileSync(repoFile(path), join(release, path));
  };
  for (const path of ["hooks/runtime/install.mjs", "hooks/runtime/process.mjs", "hooks/runtime/install-dependencies.json",
    "hooks/claude-mode.json", "hooks/codex-mode.json", ".node-version"]) copy(path);
  mkdirSync(join(release, "hooks", "runtime", "plugins"), { recursive: true });
  writeFileSync(join(release, "hooks", "runtime", "plugins", "manifest.json"), "{}\n");
  mkdirSync(join(release, "instructions"), { recursive: true });
  writeFileSync(join(release, "instructions", "global.md"), "Shared instructions\n");
}

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, any>;
const writeJson = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Makes a tool detected but not installed: its profile has no Agentkit and no saved delivery. */
function unenroll(control: ControlApp, ...tools: string[]): void {
  const file = join(control.state, "delivery.json");
  const delivery = readJson(file);
  for (const tool of tools) delete delivery.resolved[tool];
  writeJson(file, delivery);
}

function profileOf(control: ControlApp, tool: string): string {
  return { vibe: join(control.home, ".vibe"), freehand: join(control.home, ".freehand"), kilo: join(control.home, ".kilo"),
    opencode: join(control.home, ".config", "opencode"), codex: join(control.home, ".codex"), claude: join(control.home, ".claude"),
    "kiro-cli": join(control.home, ".kiro"), "kiro-ide": join(control.home, ".kiro") }[tool]!;
}

function clearProfile(control: ControlApp, tool: string): void {
  const skills = join(profileOf(control, tool), "skills");
  for (const name of existsSync(skills) ? readdirSync(skills) : []) rmSync(join(skills, name), { recursive: true, force: true });
}

/** Every file under a folder with its type and link target, to prove nothing else changed. */
function fingerprint(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: "utf8" }).sort().map((name) => {
    const stat = lstatSync(join(folder, name));
    return stat.isSymbolicLink() ? `${name} -> ${readlinkSync(join(folder, name))}` : stat.isFile() ? `${name} ${readFileSync(join(folder, name), "utf8")}` : `${name}/`;
  });
}

async function open(page: Page, control: ControlApp, query = "view=setup"): Promise<void> {
  await page.goto(`${control.origin}/?${query}${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#control-auth-status")).toHaveText("");
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeVisible();
}

const step = (page: Page) => page.getByRole("list", { name: "Setup steps" }).locator('[aria-current="step"]');
const pick = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(name) });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("choosing, configuring, reviewing and applying changes only the reviewed tools", async ({ page, control }) => {
  covers("setup.wizard");
  useRealInstaller(control);
  unenroll(control, "vibe", "freehand");
  clearProfile(control, "vibe");
  const untouched = { codex: fingerprint(profileOf(control, "codex")), claude: fingerprint(profileOf(control, "claude")), kilo: fingerprint(profileOf(control, "kilo")) };
  await open(page, control);

  // Step 1: Continue stays off until a tool is picked, and follows the checkbox both ways.
  await expect(step(page)).toContainText("Choose tools");
  const next = page.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  await pick(page, "Vibe").check();
  await expect(next).toBeEnabled();
  await pick(page, "Vibe").uncheck();
  await expect(next).toBeDisabled();
  await pick(page, "Vibe").check();
  await pick(page, "Freehand").check();
  await next.click();

  // Step 2: Codex already owns Vault here, so the switch refuses and says why.
  await expect(step(page)).toContainText("Configure");
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeFocused();
  const vibeVault = page.locator("#setup-vault-vibe");
  await expect(vibeVault).not.toBeChecked();
  await vibeVault.click();
  await expect(vibeVault).not.toBeChecked();
  await expect(page.locator("#control-setup-status")).toContainText("Turn off Vault in Codex before enabling it in Mistral Vibe.");
  await page.locator("#setup-method-vibe").selectOption("links");
  const assisted = page.getByRole("link", { name: "Open assisted setup instructions" });
  await expect(assisted).toHaveAttribute("href", /#assisted-setup$/);
  await expect(assisted).toHaveAttribute("target", "_blank");

  // Copying settings from an installed tool (Codex, a native plugin) falls back to links for a tool without one.
  await page.locator("#setup-copy-freehand").selectOption({ index: 1 });
  await expect(page.locator("#control-setup-status")).toContainText("Copied compatible settings from");

  // Back and forward keep the choices.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(step(page)).toContainText("Choose tools");
  await expect(pick(page, "Vibe")).toBeChecked();
  await next.click();
  await expect(page.locator("#setup-method-vibe")).toHaveValue("links");
  await page.getByRole("button", { name: "Review changes" }).click();

  // Step 3: the review lists exactly the chosen tools.
  await expect(step(page)).toContainText("Review");
  await expect(page.getByText("Trust may be needed")).toBeVisible();
  const changes = page.locator("section.blk").filter({ hasText: "Changes" }).first();
  await expect(changes).toContainText("Vibe");
  await expect(changes).toContainText("Freehand");
  await expect(changes).not.toContainText("Codex");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(step(page)).toContainText("Configure");
  await page.getByRole("button", { name: "Review changes" }).click();
  await page.getByRole("button", { name: "Apply changes" }).click();

  // Step 4: results.
  await expect(step(page)).toContainText("Results");
  await expect(page.getByText("All tools verified")).toBeVisible();
  await expect(page.getByText("Verified", { exact: true })).toHaveCount(2);
  const delivery = readJson(join(control.state, "delivery.json"));
  expect(delivery.resolved.vibe).toBe("links");
  expect(delivery.resolved.freehand).toBeTruthy();
  const release = realpathSync(control.release);
  for (const tool of ["vibe", "freehand"]) {
    const link = join(profileOf(control, tool), "skills", "design");
    expect(realpathSync(link)).toBe(join(release, "skills", "design"));
  }
  const profiles = readJson(join(control.state, "vault-profiles.json")).tools;
  expect(profiles.vibe).toBe(false);
  expect(profiles.freehand).toBe(false);
  expect({ codex: fingerprint(profileOf(control, "codex")), claude: fingerprint(profileOf(control, "claude")), kilo: fingerprint(profileOf(control, "kilo")) }).toEqual(untouched);

  // Choose tools starts a fresh run; Back to Integrations leaves the wizard.
  await page.getByRole("button", { name: "Choose tools" }).click();
  await expect(step(page)).toContainText("Choose tools");
  await expect(next).toBeDisabled();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/view=overview/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeVisible();
});

test("a failed step shows its reason and Retry goes back to review", async ({ page, control }) => {
  covers("setup.wizard");
  useRealInstaller(control);
  unenroll(control, "vibe");
  clearProfile(control, "vibe");
  // A personal skill in the way: the installer refuses to replace it.
  const personal = join(control.root, "personal", "design");
  mkdirSync(personal, { recursive: true });
  writeFileSync(join(personal, "SKILL.md"), "Personal skill\n");
  mkdirSync(join(profileOf(control, "vibe"), "skills"), { recursive: true });
  const target = join(profileOf(control, "vibe"), "skills", "design");
  symlinkSync(personal, target, "junction");
  const delivery = readFileSync(join(control.state, "delivery.json"), "utf8");
  await open(page, control);
  await pick(page, "Vibe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Review changes" }).click();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(step(page)).toContainText("Results");
  await expect(page.getByText("0 of 1 tools verified")).toBeVisible();
  await expect(page.locator(".res")).toContainText("Refusing to replace existing content");
  expect(realpathSync(target)).toBe(realpathSync(personal));
  expect(readFileSync(join(personal, "SKILL.md"), "utf8")).toBe("Personal skill\n");
  expect(readFileSync(join(control.state, "delivery.json"), "utf8")).not.toContain('"vibe"');
  expect(delivery).not.toContain('"vibe"');
  await expect(page.getByRole("link", { name: "Back to Integrations" })).toHaveCount(0);

  // Clear the conflict, then retry the unresolved tool from review.
  rmSync(target, { recursive: true, force: true });
  await page.getByRole("button", { name: "Retry unresolved" }).click();
  await expect(step(page)).toContainText("Review");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("All tools verified")).toBeVisible();
  expect(realpathSync(target)).toBe(join(realpathSync(control.release), "skills", "design"));
  await expect(page.getByRole("link", { name: "Back to Integrations" })).toBeVisible();
  await page.getByRole("link", { name: "Back to Integrations" }).click();
  await expect(page).toHaveURL(/view=overview/);
});

test("Kiro tools share one skill directory, so setup asks for consent or assisted setup", async ({ page, control }) => {
  covers("setup.wizard");
  useRealInstaller(control);
  await open(page, control);
  // Both Kiro tools are already installed here: changing the method of one needs assisted setup.
  await pick(page, "Kiro CLI").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#setup-method-kiro-cli").selectOption("");
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByRole("button", { name: "Apply changes" })).toBeEnabled();
  await page.getByRole("button", { name: "Back" }).click();

  // Uninstalled Kiro CLI next to an installed Kiro IDE: apply is blocked and assisted setup is offered.
  unenroll(control, "kiro-cli");
  await page.getByRole("button", { name: "Back" }).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem("agentkit-control-setup"));
  await page.reload();
  await pick(page, "Kiro CLI").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByText("Change both Kiro integrations with assisted setup")).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply changes" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Open assisted setup instructions" })).toHaveAttribute("href", /assisted-setup/);

  // Both uninstalled: one change to the shared directory needs the consent box.
  unenroll(control, "kiro-ide");
  await page.evaluate(() => localStorage.removeItem("agentkit-control-setup"));
  await page.reload();
  await pick(page, "Kiro CLI").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Review changes" }).click();
  const apply = page.getByRole("button", { name: "Apply changes" });
  const consent = page.getByRole("checkbox", { name: "Allow changes to the shared Kiro skill directory" });
  await expect(apply).toBeDisabled();
  await consent.check();
  await expect(apply).toBeEnabled();
  await consent.uncheck();
  await expect(apply).toBeDisabled();
  await consent.check();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(consent).not.toBeChecked();
});

test("leaving and reopening the wizard resumes at the saved step, and an unfinished job can be resumed", async ({ page, control }) => {
  covers("setup.wizard");
  useRealInstaller(control);
  unenroll(control, "vibe");
  clearProfile(control, "vibe");
  await open(page, control);
  await pick(page, "Vibe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#setup-method-vibe").selectOption("links");
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(step(page)).toContainText("Review");

  // Leave for another page and come back: still on Review with the same choice.
  await page.goto(`${control.origin}/?view=overview${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#control-inventory-rows .tr").first()).toBeVisible();
  await page.goto(`${control.origin}/?view=setup`);
  await expect(step(page)).toContainText("Review");
  await expect(page.locator("section.blk").filter({ hasText: "Changes" }).first()).toContainText("Vibe");

  // Apply once through the page and keep the accepted job id.
  const accepted = page.waitForResponse((response) => response.url().endsWith("/api/apply"));
  await page.getByRole("button", { name: "Apply changes" }).click();
  const job = (await (await accepted).json()) as { id: string };
  await expect(page.getByText("All tools verified")).toBeVisible();

  // A saved draft that still names a job offers to resume verification.
  await page.evaluate((id) => localStorage.setItem("agentkit-control-setup", JSON.stringify({
    step: 2, selected: ["vibe"], choices: { vibe: { delivery: "links", vault: false } }, results: {}, job: { id, tool: "vibe" }, kiroConsent: false,
  })), job.id);
  await page.reload();
  await expect(page.getByText("A previously accepted operation may still be running")).toBeVisible();
  await page.getByRole("button", { name: "Resume verification" }).click();
  await expect(page.getByText("All tools verified")).toBeVisible();

  // A draft that is damaged is ignored.
  await page.evaluate(() => localStorage.setItem("agentkit-control-setup", "{broken"));
  await page.reload();
  await expect(step(page)).toContainText("Choose tools");
});

test("a job that cannot be found shows an error and the wizard stays on review", async ({ page, control }) => {
  covers("setup.wizard");
  useRealInstaller(control);
  unenroll(control, "vibe");
  await open(page, control);
  await page.evaluate(() => localStorage.setItem("agentkit-control-setup", JSON.stringify({
    step: 2, selected: ["vibe"], choices: { vibe: { delivery: "links", vault: false } }, results: {},
    job: { id: "00000000-0000-4000-8000-000000000000", tool: "vibe" }, kiroConsent: false,
  })));
  await page.reload();
  await page.getByRole("button", { name: "Resume verification" }).click();
  await expect(page.locator("#control-setup-status")).not.toHaveText("");
  await expect(page.getByRole("button", { name: "Resume verification" })).toBeVisible();
});

test("tools that are not detected are listed, and Check for tools finds one that appears", async ({ page, control }) => {
  covers("setup.wizard");
  unenroll(control, "kilo", "opencode");
  rmSync(join(control.root, "bin", "kilo"));
  rmSync(join(control.root, "bin", "opencode"));
  rmSync(profileOf(control, "kilo"), { recursive: true, force: true });
  rmSync(profileOf(control, "opencode"), { recursive: true, force: true });
  await open(page, control);
  await expect(page.getByRole("heading", { name: "Not detected" })).toBeVisible();
  await expect(page.locator(".pick").filter({ hasText: "Kilo" })).toHaveCount(1);
  await expect(pick(page, "Kilo")).toHaveCount(0);
  const fake = join(control.root, "bin", "kilo");
  writeFileSync(fake, '#!/bin/sh\nexit 1\n');
  chmodSync(fake, 0o755);
  const check = page.getByRole("button", { name: "Check for tools" });
  await check.click();
  await expect(pick(page, "Kilo")).toBeVisible();
  await expect(check).toBeFocused();
});

test("the setup page works on a phone", async ({ page, control }) => {
  covers("setup.wizard");
  unenroll(control, "vibe");
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, control);
  await pick(page, "Vibe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(step(page)).toContainText("Configure");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("turning Vault on for a tool applies it", async ({ page, control }) => {
  covers("setup.wizard");
  useRealInstaller(control);
  unenroll(control, "vibe");
  clearProfile(control, "vibe");
  // No other tool owns Vault: no saved choice and no vault projection left in any profile.
  writeJson(join(control.state, "vault-profiles.json"), { tools: {} });
  for (const tool of ["codex", "claude", "kilo", "opencode", "kiro-cli"]) rmSync(join(profileOf(control, tool), "skills", "vault"), { recursive: true, force: true });
  writeJson(join(control.home, ".kiro", "crew", "config.json"), { skills: { extra_paths: [join(control.release, "skills")] } });
  await open(page, control);
  await pick(page, "Vibe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#setup-vault-vibe").check();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.locator("section.blk").filter({ hasText: "Changes" }).first()).toContainText("Vault on");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(step(page)).toContainText("Results");
  await expect(page.getByText("All tools verified")).toBeVisible();
  expect(readJson(join(control.state, "vault-profiles.json")).tools.vibe).toBe(true);
  expect(realpathSync(join(profileOf(control, "vibe"), "skills", "vault"))).toBe(join(realpathSync(control.release), "features", "obsidian", "vault"));
});

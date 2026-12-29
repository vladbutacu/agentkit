import { chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { covers, expect, test } from "./fixtures.mts";

test("a tool update survives navigation, links from Integrations and clears only after verification", async ({ page, control }) => {
  covers("settings.tool-updates");
  const bin = join(control.root, "bin");
  const pkg = join(control.root, "lib/node_modules/@earendil-works/pi-coding-agent");
  mkdirSync(pkg, { recursive: true });
  const script = (path: string, content: string) => {
    writeFileSync(path, "#!/bin/sh\n" + content);
    chmodSync(path, 0o755);
  };
  const manifest = (version: string) => JSON.stringify({ name: "@earendil-works/pi-coding-agent", version, bin: { pi: "cli.js" } });
  writeFileSync(join(pkg, "package.json"), manifest("1.0.0"));
  script(join(pkg, "cli.js"), "echo 1.1.0");
  rmSync(join(bin, "pi"));
  symlinkSync(join(pkg, "cli.js"), join(bin, "pi"));
  const npm = (fail: boolean) => script(join(bin, "npm"), `case "$1" in
root) echo "${control.root}/lib/node_modules";;
config) echo https://registry.npmjs.org/;;
view) echo "1.1.0";;
install) ${fail ? "exit 1" : `echo '${manifest("1.1.0")}' > "${pkg}/package.json"`};;
esac`);
  npm(true);
  await page.goto(`${control.origin}/?view=settings&section=updates${new URL(control.launchUrl()).hash}`);
  const check = page.getByRole("button", { name: "Check for tool updates" });
  await check.press("Enter");
  const update = page.getByRole("button", { name: "Update Pi" });
  await expect(update).toBeVisible();
  await expect(check).toBeFocused();
  await page.goto(`${control.origin}/?view=overview${new URL(control.launchUrl()).hash}`);
  const cue = page.getByRole("link", { name: "1 tool update available" });
  await expect(cue).toBeVisible();
  await cue.press("Enter");
  await expect(page.locator("#tool-updates-title")).toBeFocused();
  const other = await page.context().newPage();
  try {
    await other.goto(`${control.origin}/?view=settings&section=updates${new URL(control.launchUrl()).hash}`);
    await other.getByRole("button", { name: "Check for tool updates" }).click();
    await expect(other.getByRole("button", { name: "Check for tool updates" })).toBeEnabled();
    await expect(other.getByRole("button", { name: "Update Pi" })).toBeVisible();
    await update.click();
  } finally { await other.close(); }
  await expect(page.locator("#tool-update-status")).toContainText("Installer failed");
  await expect(page.locator(".update-error")).toContainText("Installer failed");
  await page.reload();
  await expect(page.locator(".update-state").filter({ hasText: "Installer failed" })).toBeVisible({ timeout: 3000 });
  npm(false);
  await check.click();
  await expect(page.locator(".update-error")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await update.press("Enter");
  await expect(page.locator("#tool-update-rows")).toContainText("Updated to 1.1.0");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goBack();
  await expect(page.locator("#control-integrations-title")).toBeVisible();
  await expect(cue).toBeHidden();
});

test("automatic tool checks show a count and handle a disconnect without repeating the request", async ({ page, control }) => {
  covers("settings.tool-updates");
  let checks = 0;
  let offline = false;
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/tool-updates", async route => {
    if (offline) return route.fulfill({ status: 409, json: { error: "Control unavailable" } });
    if (route.request().method() === "GET") return route.fulfill({ json: { due: true, rows: [] } });
    if (!route.request().postDataJSON().refresh) return route.fulfill({ json: { rows: [], attemptedAt: Date.now() } });
    checks++;
    await gate.promise;
    return route.fulfill({ json: { attemptedAt: Date.now(), rows: [
      { tool: "codex", manager: "Homebrew", path: "/opt/homebrew/bin/codex", followsChannel: true, id: "one" },
      { tool: "crew", manager: "App-managed", manualUpdate: true },
      { tool: "pi", manager: "Not found", npx: "npx @earendil-works/pi-coding-agent@latest" },
    ] } });
  });
  await page.goto(`${control.origin}/?view=settings&section=updates${new URL(control.launchUrl()).hash}`);
  const status = page.locator("#tool-update-status");
  await expect(status).toHaveText("Checking tools…");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  gate.resolve();
  await expect(page.locator("#tool-update-notice")).toHaveText("2 tool updates available");
  await expect(page.locator("#tool-update-rows code")).toContainText("npx");
  const check = page.getByRole("button", { name: "Check for tool updates" });
  await check.evaluate(button => {
    if (button instanceof HTMLButtonElement) button.click();
    document.querySelector("#tool-update-rows button")?.dispatchEvent(new Event("click"));
  });
  await expect(status).toHaveText("No tools set up.");
  offline = true;
  await check.click();
  await expect(status).toHaveText("Control unavailable");
  await expect(check).toBeEnabled();
  expect(checks).toBe(1);
});

test("refresh preserves keyboard focus, row timestamps, platform guidance and copy feedback", async ({ page, control }) => {
  covers("settings.tool-updates");
  const checkedAt = Date.now() - 3_600_000;
  const rows = [
    { tool: "pi", manager: "npm", path: "/prefix/bin/pi", installed: "1.0.0", latest: "2.0.0", id: "one", checkedAt },
    { tool: "kilo", manager: "Not found", npx: "npx @kilocode/cli@latest" },
    { tool: "codex", manager: "npm", failed: true, checkedAt, message: "Previous result. Check failed." },
  ];
  const gate = Promise.withResolvers<void>();
  let checking = false;
  let due = false;
  let missed = false;
  await page.route("**/api/tool-updates", async route => {
    if (route.request().method() === "POST") {
      checking = true;
      await gate.promise;
      checking = false;
    }
    if (checking && !missed) {
      missed = true;
      return route.fulfill({ status: 503, json: { error: "Try again" } });
    }
    const partial = [{ ...rows[0], id: undefined, checking: true }, ...rows.slice(1)];
    await route.fulfill({ json: { due, rows: checking ? partial : rows, checking, attemptedAt: Date.now(), manualOnly: checking } });
  });
  await page.goto(`${control.origin}/?view=settings&section=updates${new URL(control.launchUrl()).hash}`);
  const update = page.getByRole("button", { name: "Update Pi" });
  await update.focus();
  const response = page.waitForResponse("**/api/tool-updates");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await response;
  const list = page.locator("#tool-update-rows");
  await expect(list.locator("time").first()).toHaveAttribute("datetime", new Date(checkedAt).toISOString());
  await expect(update).toBeFocused();
  await expect(list).toContainText("Previous result");
  await page.getByRole("button", { name: "Details for Kilo via Not found" }).click();
  const copy = page.getByRole("button", { name: "Copy command for Kilo" });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("npx @kilocode/cli@latest");
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error("blocked"); }; });
  await copy.click();
  await expect(page.locator("#tool-update-status")).toContainText("Select the command");
  await update.focus();
  due = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  try {
    await expect(list).toContainText("Checking…");
    await expect(page.locator("#tool-update-platform")).toContainText("original installer");
    await expect(list).toContainText("Previous result");
  } finally { gate.resolve(); }
  await expect(update).toBeEnabled();
  await expect(update).toBeFocused();
});

test("tool rows use the inventory logos and disclose details independently", async ({ page, control }) => {
  covers("settings.tool-updates");
  const rows = ["codex", "pi"].map(tool => ({ tool, manager: "npm", path: "/bin/" + tool }));
  await page.route("**/api/tool-updates", route => route.fulfill({ json: { rows, due: false } }));
  await page.goto(control.origin + "/?view=settings&section=updates&theme=dark" + new URL(control.launchUrl()).hash);
  for (const { tool, path } of rows) {
    const row = page.locator(".update-entry").filter({ hasText: path });
    const logo = row.locator("img:visible");
    await expect(logo).toHaveAttribute("src", "/control-logos/" + tool + "-dark.svg");
    await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(row.getByText(path)).toBeHidden();
    await row.getByRole("button", { name: /Details/ }).press("Enter");
    await expect(row.getByText(path)).toBeVisible();
  }
  await expect(page.locator(".update-detail:visible")).toHaveCount(2);
  await page.locator(".update-disclosure").first().click();
  await expect(page.locator(".update-detail:visible")).toHaveText("/bin/pi");
});

test("a failed tool update keeps the error on its row when the cache still offers a retry", async ({ page, control }) => {
  covers("settings.tool-updates");
  const rows = ["codex", "pi"].map(tool => ({ tool, id: tool, manager: "npm", path: "/bin/" + tool }));
  await page.route("**/api/tool-updates", route => route.request().method() === "GET"
    ? route.fulfill({ json: { rows, due: false } })
    : route.fulfill({ status: 409, json: { error: "Another operation is running." } }));
  await page.goto(control.origin + "/?view=settings&section=updates" + new URL(control.launchUrl()).hash);
  await page.getByRole("button", { name: "Update Pi" }).click();
  const entries = page.locator(".update-entry");
  await expect(entries.filter({ hasText: "/bin/pi" }).locator(".update-error")).toHaveText("Another operation is running.");
  await expect(entries.filter({ hasText: "/bin/codex" }).locator(".update-error")).toHaveCount(0);
});

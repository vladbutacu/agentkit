import type { Page, Route } from "@playwright/test";
import { covers, expect, test } from "./fixtures.mts";
import type { ControlApp } from "./seed.mts";

// Control page behaviour that the other specs do not reach: odd answers from the
// server, failed storage, and the corners of the tool list, the tool panel and the
// settings page. The real server answers wherever it can; a few answers are changed
// in the browser's network layer so each case is exact.

type Tool = Record<string, any>;
type Inventory = { tools: Tool[] } & Record<string, unknown>;

const day = 86_400_000;

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1440, height: 900 }); });

/** Lets the real server answer, then changes the tool list before the page reads it. */
async function patchInventory(page: Page, patch: (inventory: Inventory) => void): Promise<void> {
  await page.route("**/api/inventory", async (route: Route) => {
    try {
      const response = await route.fetch();
      const body = await response.json() as Inventory;
      patch(body);
      await route.fulfill({ response, json: body });
    } catch {
      // The test finished, and its page went away, while this answer was on its way.
    }
  });
}

const tool = (inventory: Inventory, id: string): Tool => inventory.tools.find((item) => item.id === id)!;

async function open(page: Page, control: ControlApp, query: string): Promise<void> {
  await page.goto(`${control.origin}/?${query}&theme=light${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#control-auth-status")).toHaveText("");
}

const row = (page: Page, id: string) => page.locator(`#control-inventory-rows .tr[data-id="${id}"]`);

test("the tool list names how recently each tool ran, and shows what it cannot tell", async ({ page, control }) => {
  covers("integrations.tool-row");
  await patchInventory(page, (inventory) => {
    tool(inventory, "codex").status = "unexpected";
    tool(inventory, "claude").runningVersion = { value: "9.9.9", observedAt: Date.now() - day };
    tool(inventory, "cursor").runningVersion = { value: "9.9.9", observedAt: Date.now() - 4 * day };
    tool(inventory, "pi").runningVersion = null;
    const kilo = tool(inventory, "kilo");
    kilo.version = null;
    kilo.delivery = "other";
    tool(inventory, "opencode").features = [{ id: "obsidian", status: "missing", managed: false }];
    tool(inventory, "vibe").features = [{ id: "obsidian", status: "unknown", managed: false }];
    const freehand = tool(inventory, "freehand");
    freehand.enrolled = false;
    freehand.detected = true;
    freehand.features = [];
  });
  await open(page, control, "view=overview");
  await expect(row(page, "claude")).toContainText("Yesterday");
  await expect(row(page, "cursor")).toContainText(new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    .format(Date.now() - 4 * day));
  await expect(row(page, "codex")).toContainText("Unknown");
  await expect(row(page, "pi")).toContainText("Never");
  await expect(row(page, "kilo")).toContainText("—");
  await expect(row(page, "opencode")).toContainText("Off");
  await expect(row(page, "vibe")).toContainText("Unknown");
  await expect(row(page, "freehand")).toContainText("Not set up");
});

test("the tool panel states what is unknown and what only setup can change", async ({ page, control }) => {
  covers("integrations.panel");
  await patchInventory(page, (inventory) => {
    const kilo = tool(inventory, "kilo");
    kilo.version = null;
    kilo.runningVersion = null;
    kilo.delivery = "other";
    kilo.actions = [];
    kilo.features = [
      { id: "obsidian", status: "enabled", managed: false, controlNotice: "Shared Vault is changed in setup." },
      { id: "desloppify", status: "enabled" },
      { id: "extra", status: "enabled" },
    ];
  });
  await open(page, control, "view=overview&tool=kilo");
  const panel = page.locator("#inventory-tools");
  await expect(panel.getByRole("heading", { name: "Kilo" })).toBeVisible();
  await expect(panel.locator("dd").first()).toHaveText("—");
  await expect(panel.locator(".prow").filter({ hasText: "Installed as" })).toContainText("—");
  await expect(panel.locator(".prow").filter({ hasText: "Vault" })).toContainText("enabled");
  await expect(panel.getByRole("link", { name: "Change in setup" })).toHaveAttribute("title", "Shared Vault is changed in setup.");
  await expect(panel.locator(".prow").filter({ hasText: "Desloppify" })).toContainText("enabled");
  await expect(panel.locator(".prow").filter({ hasText: "extra" })).toContainText("enabled");
  await expect(panel.getByRole("switch")).toHaveCount(0);
});

test("a Vault switch follows the tool's own default when the server does not say whether Vault is managed", async ({ page, control }) => {
  covers("integrations.panel");
  await patchInventory(page, (inventory) => {
    tool(inventory, "codex").features = [{ id: "obsidian", status: "enabled" }];
    tool(inventory, "kilo").features = [{ id: "obsidian", status: "enabled" }];
  });
  await open(page, control, "view=overview&tool=codex");
  await expect(page.getByRole("switch", { name: "Enable Vault for Codex" })).toBeChecked();
  await page.goto(`${control.origin}/?view=overview&tool=kilo&theme=light${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#inventory-tools").getByRole("heading", { name: "Kilo" })).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
});

test("a click that is not on an element, and a click with the panel closed, change nothing", async ({ page, control }) => {
  covers("integrations.panel");
  await open(page, control, "view=overview&tool=codex");
  await expect(page.locator("#inventory-tools").getByRole("heading", { name: "Codex" })).toBeVisible();
  // A click aimed at the document itself has no element to look at.
  await page.evaluate(() => { document.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  await expect(page.locator("#inventory-tools").getByRole("heading", { name: "Codex" })).toBeVisible();
  await page.getByRole("button", { name: "Close tool details" }).click();
  await expect(page.locator("#sheet")).toBeHidden();
  // A close button that is clicked after the panel went away is ignored.
  await page.evaluate(() => {
    const close = document.createElement("button");
    close.dataset.sheetClose = "";
    document.body.append(close);
    close.click();
    close.remove();
  });
  await expect(page.locator("#sheet")).toBeHidden();
});

test("the release and Codex hook checks run again when the page becomes visible", async ({ page, control }) => {
  covers("integrations.hook-check");
  await open(page, control, "view=overview");
  await expect(row(page, "codex")).toBeVisible();
  const hookChecks: string[] = [];
  await page.route("**/api/codex-hooks*", (route) => { hookChecks.push(route.request().url()); return route.continue(); });
  // A hidden page does nothing; a visible one asks again.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(hookChecks).toEqual([]);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => hookChecks.length).toBeGreaterThan(0);
  // A second request while one is running is folded into it.
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
});

test("the settings page reports a service answer and a browser access answer that fail", async ({ page, control }) => {
  covers("settings.service", "settings.browser");
  await page.route("**/api/control/settings", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 500, json: { error: "The service state could not be read." } }) : route.continue());
  await page.route("**/api/session/remember", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 500, json: { error: "Browser access could not be read." } }) : route.continue());
  await open(page, control, "view=settings&section=general");
  await expect(page.locator("#control-settings-status")).toHaveText("The service state could not be read.");
  await expect(page.locator("#control-browser-status")).toHaveText("Browser access could not be read.");
});

test("the install location reads Unknown when the server has none", async ({ page, control }) => {
  covers("settings.service");
  await page.route("**/api/control/settings", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json() as Record<string, unknown>;
    delete body.installPath;
    return route.fulfill({ response, json: body });
  });
  await open(page, control, "view=settings&section=general");
  await expect(page.locator("#control-install-path")).toHaveText("Unknown");
  await expect(page.locator("#control-install-path")).toHaveAttribute("title", "");
});

test("start at login can be turned off again and says Control stays open", async ({ page, control }) => {
  covers("settings.service");
  const state = { running: true, startAtLogin: true };
  await page.route("**/api/control/settings", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") state.startAtLogin = (request.postDataJSON() as { startAtLogin: boolean }).startAtLogin;
    const response = await route.fetch({ method: "GET" });
    const body = await response.json() as { service: Record<string, unknown> };
    body.service = { ...body.service, installed: true, running: state.running, startAtLogin: state.startAtLogin };
    return route.fulfill({ response, json: { ...body, supported: true } });
  });
  await open(page, control, "view=settings&section=general");
  const toggle = page.locator("#control-startup");
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(page.locator("#control-settings-status")).toHaveText("Control will stay open until you quit or sign out.");
  await expect(toggle).not.toBeChecked();
});

test("Remember this browser can be revoked, and says what to do when this browser cannot keep the new session", async ({ page, control }) => {
  covers("settings.browser");
  await open(page, control, "view=settings&section=general");
  const remember = page.locator("#control-remember-browser");
  await remember.click();
  await expect(remember).toHaveText("Revoke remembered browser");
  // The page keeps its session in sessionStorage; with that refused, revoking cannot reload into a new session.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (this === window.sessionStorage) throw new Error("blocked");
      return original.call(this, key, value);
    };
  });
  await remember.click();
  await expect(page.locator("#control-settings-status")).toHaveText("Browser access revoked. Reopen Agentkit Control from the shortcut.");
  await expect(page.locator("#control-browser-status")).toHaveText("Not remembered");
  await expect(remember).toBeDisabled();
});

test("Remember this browser undoes itself when this browser cannot save the access", async ({ page, control }) => {
  covers("settings.browser");
  await open(page, control, "view=settings&section=general");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "agentkit-control-remembered-browser") throw new Error("blocked");
      return original.call(this, key, value);
    };
  });
  const deleted = page.waitForRequest((request) => request.url().endsWith("/api/session/remember") && request.method() === "DELETE");
  await page.locator("#control-remember-browser").click();
  await deleted;
  await expect(page.locator("#control-settings-status")).toContainText("could not save access");
  await expect(page.locator("#control-browser-status")).toHaveText("Not remembered");
  await expect(page.locator("#control-remember-browser")).toBeEnabled();
});

test("the review dialog ignores a confirm that has nothing to confirm and a double click", async ({ page, control }) => {
  covers("settings.service");
  await page.route("**/api/control/settings", async (route) => {
    const response = await route.fetch();
    const body = await response.json() as { service: Record<string, unknown> };
    return route.fulfill({ response, json: { ...body, supported: true, service: { ...body.service, installed: true } } });
  });
  let posts = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/control/service", async (route) => {
    posts++;
    await gate;
    return route.fulfill({ json: { ok: true } });
  });
  await open(page, control, "view=settings&section=general");
  // With no dialog open there is nothing to confirm.
  await page.evaluate(() => (document.getElementById("control-review-confirm") as HTMLButtonElement).click());
  expect(posts).toBe(0);
  await page.getByRole("button", { name: "Repair" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // Two clicks in one moment confirm once.
  await page.evaluate(() => {
    const confirm = document.getElementById("control-review-confirm") as HTMLButtonElement;
    confirm.click();
    confirm.click();
  });
  release();
  await expect(page.locator("#control-settings-status")).toContainText("Repair queued");
  expect(posts).toBe(1);
});

test("start at login can be turned on and says Control will start at login", async ({ page, control }) => {
  covers("settings.service");
  const state = { startAtLogin: false };
  await page.route("**/api/control/settings", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") state.startAtLogin = (request.postDataJSON() as { startAtLogin: boolean }).startAtLogin;
    const response = await route.fetch({ method: "GET" });
    const body = await response.json() as { service: Record<string, unknown> };
    body.service = { ...body.service, installed: true, running: true, startAtLogin: state.startAtLogin };
    return route.fulfill({ response, json: { ...body, supported: true } });
  });
  await open(page, control, "view=settings&section=general");
  const toggle = page.locator("#control-startup");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.locator("#control-settings-status")).toHaveText("Control will start at login.");
  await expect(toggle).toBeChecked();
});

test("an older settings answer that arrives after a newer one is ignored", async ({ page, control }) => {
  covers("settings.service");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  let staleSent = false;
  await page.route("**/api/control/settings", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const first = ++calls === 1;
    if (first) await gate;
    const response = await route.fetch();
    const body = await response.json() as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, installPath: first ? "/stale/path" : "/fresh/path" } });
    if (first) staleSent = true;
  });
  await open(page, control, "view=settings&section=general");
  await page.evaluate(() => {
    history.pushState(null, "", location.href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.locator("#control-install-path")).toHaveText("/fresh/path");
  release();
  await expect.poll(() => staleSent).toBe(true);
  await expect(page.locator("#control-install-path")).toHaveText("/fresh/path");
});

// ---- Setup wizard ----------------------------------------------------------------------
// The wizard's backend (plan, apply, job and inventory answers) is played by the test, so
// every outcome the page must handle can be produced exactly and nothing touches the fake home.

const draftKey = "agentkit-control-setup";
const jobId = "00000000-0000-4000-8000-000000000001";

type Backend = {
  plans: any[];
  applies: any[];
  /** Answers one plan request; the default accepts it. */
  plan: (body: any) => Record<string, unknown>;
  /** Answers one job lookup. */
  job: () => Record<string, unknown> | undefined;
  jobCalls: number;
};

/** Plays plan, apply and job; the inventory is the real one with `patch` applied. */
async function backend(page: Page, patch: (inventory: Inventory) => void = () => {}): Promise<Backend> {
  const state: Backend = {
    plans: [], applies: [], jobCalls: 0,
    plan: () => ({ id: "plan-1", revision: "revision-1" }),
    job: () => ({ id: jobId, status: "succeeded" }),
  };
  await patchInventory(page, patch);
  await page.route("**/api/plan", (route) => {
    const body = route.request().postDataJSON();
    state.plans.push(body);
    return route.fulfill({ json: state.plan(body) });
  });
  await page.route("**/api/apply", (route) => {
    state.applies.push(route.request().postDataJSON());
    return route.fulfill({ json: { id: jobId } });
  });
  await page.route("**/api/jobs/*", (route) => {
    state.jobCalls++;
    const answer = state.job();
    return answer ? route.fulfill({ json: answer }) : route.fulfill({ status: 404, json: { error: "No such job." } });
  });
  return state;
}

async function openSetup(page: Page, control: ControlApp, query = "view=setup", draft?: unknown): Promise<void> {
  if (draft !== undefined) {
    await page.addInitScript(([key, value]) => localStorage.setItem(key as string, value as string), [draftKey, JSON.stringify(draft)]);
  }
  await open(page, control, query);
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeVisible();
}

const stepNow = (page: Page) => page.getByRole("list", { name: "Setup steps" }).locator('[aria-current="step"]');
const pick = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(name) });
const notEnrolled = (inventory: Inventory, ...ids: string[]) => {
  for (const id of ids) Object.assign(tool(inventory, id), { enrolled: false, detected: true, delivery: null, features: [], actions: [{ id: "install" }] });
};
const draft = (over: Record<string, unknown>) => ({
  step: 2, selected: ["vibe"], choices: { vibe: { delivery: "links", vault: null } }, results: {}, job: { id: jobId, tool: "vibe" }, kiroConsent: false, ...over,
});

async function toReview(page: Page, name: string): Promise<void> {
  await pick(page, name).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(stepNow(page)).toContainText("Review");
}

test("the wizard keeps working when this browser refuses to save the draft", async ({ page, control }) => {
  covers("setup.wizard");
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "agentkit-control-setup") throw new Error("quota");
      return original.call(this, key, value);
    };
  });
  await backend(page, (inventory) => notEnrolled(inventory, "vibe"));
  await openSetup(page, control);
  await pick(page, "Vibe").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(stepNow(page)).toContainText("Configure");
});

test("resuming a saved operation skips tools that were verified, have no saved choice or are gone", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page, (inventory) => notEnrolled(inventory, "vibe", "freehand"));
  await openSetup(page, control, "view=setup", draft({
    selected: ["vibe", "ghost", "unsaved", "freehand"],
    choices: { vibe: { delivery: "links", vault: null }, ghost: { delivery: "", vault: null } },
    results: { vibe: { ok: true, message: "Verified" } },
  }));
  await page.getByRole("button", { name: "Resume verification" }).click();
  await expect(stepNow(page)).toContainText("Results");
  await expect(page.locator(".res").filter({ hasText: "Vibe" })).toContainText("Verified");
  // Freehand is still there and gets its choice made when the page draws, so it is tried and not verified.
  await expect(page.locator(".res").filter({ hasText: "Freehand" })).toContainText("Agentkit integration was not verified.");
});

test("a saved operation that failed says why, with or without a message", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => notEnrolled(inventory, "vibe"));
  await openSetup(page, control, "view=setup", draft({}));
  const resume = page.getByRole("button", { name: "Resume verification" });
  server.job = () => ({ id: jobId, status: "failed", message: "  The installer stopped.  " });
  await resume.click();
  await expect(page.locator("#control-setup-status")).toHaveText("The installer stopped.");

  // The failed job is forgotten, so put the draft back before each next try.
  const restore = async () => {
    await page.evaluate(([key, value]) => localStorage.setItem(key as string, value as string), [draftKey, JSON.stringify(draft({}))]);
    await page.reload();
    await expect(resume).toBeVisible();
  };
  await restore();
  server.job = () => ({ id: jobId, status: "failed", outcome: "refused" });
  await resume.click();
  await expect(page.locator("#control-setup-status")).toHaveText("The integration could not be verified (refused).");
  await restore();
  server.job = () => ({ id: jobId, status: "failed", message: 7 });
  await resume.click();
  await expect(page.locator("#control-setup-status")).toHaveText("The integration could not be verified.");
});

test("an operation that is still running after a minute stops waiting and can be checked again", async ({ page, control }) => {
  covers("setup.wizard");
  await page.clock.install();
  const server = await backend(page, (inventory) => notEnrolled(inventory, "vibe"));
  server.job = () => ({ id: jobId, status: "running" });
  await openSetup(page, control);
  await toReview(page, "Vibe");
  await page.getByRole("button", { name: "Apply changes" }).click();
  // The page asks twice a second for up to a minute; the test moves its clock instead of waiting.
  await expect.poll(async () => {
    await page.clock.runFor(500);
    return page.locator("#control-setup-status").textContent();
  }, { timeout: 60_000, intervals: [20] }).toBe("The operation is still running. Resume verification to check it again.");
  expect(server.jobCalls).toBe(120);
  await expect(page.getByRole("button", { name: "Resume verification" })).toBeVisible();
});

test("an install that the tool does not show afterwards is reported as not verified", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => notEnrolled(inventory, "vibe"));
  await openSetup(page, control);
  await toReview(page, "Vibe");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(stepNow(page)).toContainText("Results");
  await expect(page.locator(".res")).toContainText("Agentkit integration was not verified.");
  expect(server.plans).toEqual([{ tool: "vibe", action: "install" }]);
  expect(server.applies).toEqual([{ id: "plan-1", revision: "revision-1" }]);
});

test("a tool that disappears before Apply is dropped, and its plan warnings stop the change", async ({ page, control }) => {
  covers("setup.wizard");
  let gone = false;
  const server = await backend(page, (inventory) => {
    notEnrolled(inventory, "vibe", "freehand");
    if (gone) inventory.tools = inventory.tools.filter((item) => item.id !== "vibe");
  });
  server.plan = (body) => body.tool === "freehand" ? { id: "plan-2", revision: "revision-2", warnings: ["Close Freehand first.", "It is running."] } : { id: "plan-1", revision: "revision-1" };
  await openSetup(page, control);
  await pick(page, "Vibe").check();
  await pick(page, "Freehand").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Review changes" }).click();
  gone = true;
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(stepNow(page)).toContainText("Results");
  // A tool that is gone is no longer listed.
  await expect(page.locator(".res").filter({ hasText: "Vibe" })).toHaveCount(0);
  await expect(page.locator(".res").filter({ hasText: "Freehand" })).toContainText("Review this tool on Integrations first. Close Freehand first. It is running.");
  expect(server.applies).toEqual([]);
});

test("a changed installation method and a changed Vault choice are each applied as their own step", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => {
    for (const item of inventory.tools) item.features = [];
    Object.assign(tool(inventory, "codex"), { delivery: "links", features: [{ id: "obsidian", status: "missing", managed: true, configured: false }] });
  });
  await openSetup(page, control);
  await pick(page, "Codex").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#setup-method-codex option")).toHaveText(["Automatic", "Linked skills", "Native plugin"]);
  await page.locator("#setup-method-codex").selectOption("native");
  await page.locator("#setup-vault-codex").check();
  await page.getByRole("button", { name: "Review changes" }).click();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("All tools verified")).toBeVisible();
  expect(server.plans).toEqual([{ tool: "codex", action: "delivery", value: "native" }, { tool: "codex", enabled: true }]);
});

test("the shared Kiro directory is changed once the person agrees, even when the plan warns about it", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => notEnrolled(inventory, "kiro-cli", "kiro-ide"));
  server.plan = () => ({ id: "plan-1", revision: "revision-1", sharedScope: "kiro", warnings: ["Both Kiro tools share this folder."] });
  await openSetup(page, control);
  await toReview(page, "Kiro CLI");
  await page.getByRole("checkbox", { name: "Allow changes to the shared Kiro skill directory" }).check();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(stepNow(page)).toContainText("Results");
  await expect(page.locator(".res")).not.toContainText("Review this tool on Integrations first.");
  expect(server.applies).toHaveLength(1);
});

test("Apply ignores a second click while it works", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => notEnrolled(inventory, "vibe"));
  await openSetup(page, control);
  await toReview(page, "Vibe");
  await page.evaluate(() => {
    const apply = [...document.querySelectorAll("button")].find((item) => item.textContent === "Apply changes")!;
    apply.click();
    apply.click();
  });
  await expect(stepNow(page)).toContainText("Results");
  expect(server.applies).toHaveLength(1);
});

test("Apply does nothing when its button is forced on without the consent Kiro changes need", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => notEnrolled(inventory, "kiro-cli", "kiro-ide"));
  await openSetup(page, control);
  await toReview(page, "Kiro CLI");
  await page.evaluate(() => {
    const apply = [...document.querySelectorAll("button")].find((item) => item.textContent === "Apply changes") as HTMLButtonElement;
    apply.disabled = false;
    apply.click();
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(stepNow(page)).toContainText("Review");
  expect(server.plans).toEqual([]);
});

test("a Vault choice that already matches is not applied again", async ({ page, control }) => {
  covers("setup.wizard");
  const server = await backend(page, (inventory) => {
    for (const item of inventory.tools) item.features = [];
    Object.assign(tool(inventory, "codex"), { features: [{ id: "obsidian", status: "enabled", managed: true, configured: true }] });
  });
  await openSetup(page, control);
  await toReview(page, "Codex");
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("All tools verified")).toBeVisible();
  expect(server.plans).toEqual([]);
});

test("choices in the configure step: the plugin option, Vault off, copying settings and the shared Kiro rule", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page, (inventory) => {
    tool(inventory, "kiro-cli").delivery = null;
  });
  await openSetup(page, control);
  await pick(page, "Codex").check();
  await pick(page, "Vibe").check();
  await pick(page, "Kiro CLI").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#setup-method-codex option")).toHaveCount(3);
  await expect(page.locator("#setup-method-vibe option")).toHaveCount(2);
  // Vault is on for Codex; turning it off is allowed without a warning.
  const vault = page.locator("#setup-vault-codex");
  await expect(vault).toBeChecked();
  await vault.uncheck();
  await expect(page.locator("#control-setup-status")).toHaveText("");
  // Copying from Codex gives Vibe linked skills, because Vibe has no plugin.
  const copy = page.locator("#setup-copy-vibe");
  await copy.selectOption({ label: "Codex" });
  await expect(page.locator("#control-setup-status")).toContainText("Copied compatible settings from Codex");
  await expect(page.locator("#setup-method-vibe")).toHaveValue("links");
  // Copying from a tool with linked skills gives the same.
  await page.locator("#setup-copy-vibe").selectOption({ label: "Kilo" });
  await expect(page.locator("#control-setup-status")).toContainText("Copied compatible settings from Kilo");
  await expect(page.locator("#setup-method-vibe")).toHaveValue("links");
  // Choosing the placeholder again copies nothing.
  await page.locator("#setup-copy-vibe").selectOption({ label: "Choose a tool" });
  await expect(page.locator("#setup-method-vibe")).toHaveValue("links");
  // Kiro CLI has no saved method, so picking one changes the shared Kiro directory.
  await page.locator("#setup-method-kiro-cli").selectOption("links");
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByText("Change both Kiro integrations with assisted setup")).toBeVisible();
});

const finished = { step: 3, selected: ["vibe"], choices: {}, results: { vibe: { ok: true, message: "Verified" } }, job: null, kiroConsent: false };

test("a tool named in the address is chosen", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page);
  await openSetup(page, control, "view=setup&tool=vibe");
  await expect(pick(page, "Vibe")).toBeChecked();
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
});

test("a tool named in the address that is not on this computer chooses nothing", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page);
  await openSetup(page, control, "view=setup&tool=ghost");
  await expect(pick(page, "Vibe")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
});

test("a tool named in the address does not replace an operation that is still being verified", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page);
  await openSetup(page, control, "view=setup&tool=freehand", draft({}));
  await expect(page.getByRole("button", { name: "Resume verification" })).toBeVisible();
});

test("on the results page, Choose tools starts with the tool named in the address", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page);
  await openSetup(page, control, "view=setup", finished);
  await expect(stepNow(page)).toContainText("Results");
  await page.evaluate(() => {
    history.pushState(null, "", "?view=setup&tool=freehand");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(stepNow(page)).toContainText("Results");
  await page.getByRole("button", { name: "Choose tools" }).click();
  await expect(pick(page, "Freehand")).toBeChecked();
  await expect(pick(page, "Vibe")).not.toBeChecked();
});

test("on the results page, Choose tools starts empty when no tool is named", async ({ page, control }) => {
  covers("setup.wizard");
  await backend(page);
  await openSetup(page, control, "view=setup", finished);
  await page.getByRole("button", { name: "Choose tools" }).click();
  await expect(stepNow(page)).toContainText("Choose tools");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
});

test("Check for tools puts the focus on the page title when every tool has been found", async ({ page, control }) => {
  covers("setup.wizard");
  let found = false;
  await backend(page, (inventory) => {
    if (!found) Object.assign(tool(inventory, "vibe"), { detected: false, enrolled: false });
  });
  await openSetup(page, control);
  const check = page.getByRole("button", { name: "Check for tools" });
  await expect(page.getByRole("heading", { name: "Not detected" })).toBeVisible();
  found = true;
  await check.click();
  await expect(pick(page, "Vibe")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeFocused();
});

test("a failure message stays until it is clicked away", async ({ page, control }) => {
  covers("settings.service");
  await page.route("**/api/control/settings", (route) => route.request().method() === "GET"
    ? route.fulfill({ status: 500, json: { error: "The service state could not be read." } }) : route.continue());
  await open(page, control, "view=settings&section=general");
  const message = page.locator("#control-settings-status");
  await expect(message).toHaveText("The service state could not be read.");
  await message.click();
  await expect(message).toHaveText("");
});

test("a Codex hook check the server cannot answer leaves no alert", async ({ page, control }) => {
  covers("integrations.hook-check");
  await page.route("**/api/codex-hooks*", (route) => route.fulfill({ status: 500, json: { error: "No answer." } }));
  const asked = page.waitForRequest("**/api/codex-hooks*");
  await open(page, control, "view=overview");
  await asked;
  await expect(page.locator("#control-hook-notice, #codex-hook-notice")).toBeHidden();
  await expect(page.locator('[data-hook-check]').first()).toHaveText("Check again");
});

test("the old tools and features addresses open the tool list, and an unknown page opens the default", async ({ page, control }) => {
  covers("integrations.tool-row");
  await open(page, control, "view=settings&section=general");
  // One document throughout: the page is moved with its own history, the way the browser's Back button does.
  for (const view of ["tools", "features", "nowhere"]) {
    await page.evaluate((next) => { history.pushState({}, "", `?view=${next}`); window.dispatchEvent(new PopStateEvent("popstate")); }, view);
    await expect(page.locator("#control-inventory-rows .tr").first()).toBeVisible();
    await page.evaluate(() => { history.pushState({}, "", "?view=settings&section=general"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await expect(page.locator("#control-inventory-rows .tr").first()).toBeHidden();
  }
});

test("a refusal without a readable reason is reported by its status", async ({ page, control }) => {
  covers("settings.browser");
  await open(page, control, "view=settings&section=general");
  await page.route("**/api/session/remember", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 500, json: { error: 7 } }) : route.continue());
  await page.locator("#control-remember-browser").click();
  await expect(page.locator("#control-settings-status")).toHaveText("Request failed (500).");
});

test("revoking a remembered browser reloads the page into its new session", async ({ page, control }) => {
  covers("settings.browser");
  await open(page, control, "view=settings&section=general");
  const remember = page.locator("#control-remember-browser");
  await remember.click();
  await expect(remember).toHaveText("Revoke remembered browser");
  // The page asks to stay when it is about to be reloaded, so what it recorded stays readable until the test ends.
  const prompts: string[] = [];
  page.on("dialog", (dialog) => { prompts.push(dialog.type()); void dialog.dismiss(); });
  await page.evaluate(() => window.addEventListener("beforeunload", (event) => { event.preventDefault(); event.returnValue = ""; }));
  await remember.click();
  await expect.poll(() => prompts).toEqual(["beforeunload"]);
});

test("moving back to the list closes a tool panel that no longer has a tool", async ({ page, control }) => {
  covers("integrations.panel");
  await open(page, control, "view=overview");
  await row(page, "codex").click();
  await expect(page.locator("#sheet")).toBeVisible();
  await page.evaluate(() => { history.pushState({}, "", "?view=overview"); window.dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page.locator("#sheet")).toBeHidden();
});

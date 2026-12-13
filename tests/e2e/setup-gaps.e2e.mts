import type { Page, Route } from "@playwright/test";
import { covers, expect, test } from "./fixtures.mts";
import type { ControlApp } from "./seed.mts";

// Setup wizard corners that need an exact tool list or an exact job answer. The tool
// list and the jobs are answered in the browser's network layer; the page is the real one.

type Tool = Record<string, any>;
const draftKey = "agentkit-control-setup";
const jobId = "00000000-0000-4000-8000-000000000001";

const installed = (id: string, vault: Record<string, unknown> | null): Tool => ({
  id, detected: true, enrolled: true, delivery: "links", status: "ok", features: vault ? [{ id: "obsidian", ...vault }] : [],
  version: null, runningVersion: null, actions: [],
});

/** Lets the real server answer, then replaces the tool list. */
async function useTools(page: Page, tools: Tool[]): Promise<void> {
  await page.route("**/api/inventory", async (route: Route) => {
    try {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json() as object), tools } });
    } catch {
      // The test finished, and its page went away, while this answer was on its way.
    }
  });
}

const save = (page: Page, draft: unknown) =>
  page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, JSON.stringify(draft)]);

async function open(page: Page, control: ControlApp, draft: unknown): Promise<void> {
  await page.goto(`${control.origin}/?view=setup${new URL(control.launchUrl()).hash}`);
  await expect(page.locator("#control-auth-status")).toHaveText("");
  await save(page, draft);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Set up tools" })).toBeVisible();
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 1440, height: 900 }); });

test("a tool without a saved result shows that there is none", async ({ page, control }) => {
  covers("setup.wizard");
  await useTools(page, [installed("vibe", null), installed("freehand", null)]);
  await open(page, control, {
    step: 3, selected: ["vibe", "freehand"], choices: {}, job: null, kiroConsent: false,
    results: { vibe: { ok: true, message: "Verified" } },
  });
  await expect(page.locator(".res").filter({ hasText: "Mistral Vibe" })).toContainText("Verified");
  await expect(page.locator(".res").filter({ hasText: "Freehand" })).toContainText("No result");
});

test("a failed job names its message, its outcome, or neither", async ({ page, control }) => {
  covers("setup.wizard");
  // Each tool's change is accepted as a job named after the tool, and each job ends its own way.
  const answers: Record<string, Record<string, unknown>> = {
    vibe: { status: "failed", message: "  The installer refused.  " },
    freehand: { status: "failed", message: "  ", outcome: "conflict" },
    kilo: { status: "failed", message: 4 },
  };
  await useTools(page, Object.keys(answers).map((id) => installed(id, null)));
  await page.route("**/api/plan", (route) => route.fulfill({ json: { id: route.request().postDataJSON().tool, revision: "r1" } }));
  await page.route("**/api/apply", (route) => route.fulfill({ json: { id: route.request().postDataJSON().id } }));
  await page.route("**/api/jobs/*", (route) => route.fulfill({ json: answers[route.request().url().split("/").pop()!] }));
  const choice = { delivery: "native", vault: null };
  await open(page, control, {
    step: 2, selected: Object.keys(answers), choices: { vibe: choice, freehand: choice, kilo: choice }, results: {}, job: null, kiroConsent: false,
  });
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("0 of 3 tools verified")).toBeVisible();
  await expect(page.locator(".res").filter({ hasText: "Mistral Vibe" })).toContainText("The installer refused.");
  await expect(page.locator(".res").filter({ hasText: "Freehand" })).toContainText("The integration could not be verified (conflict).");
  await expect(page.locator(".res").filter({ hasText: "Kilo" })).toContainText("The integration could not be verified.");
});

test("Vault is changed only where the saved choice differs from what the tool reports", async ({ page, control }) => {
  covers("setup.wizard");
  await useTools(page, [
    installed("vibe", { managed: true, status: "enabled" }),
    installed("freehand", { managed: true, status: "missing" }),
    installed("kilo", { managed: true, configured: true, status: "enabled" }),
    installed("opencode", { managed: false, status: "missing" }),
    installed("pi", { managed: true, configured: false, status: "missing" }),
  ]);
  const planned: unknown[] = [];
  await page.route("**/api/plan", (route) => { planned.push(route.request().postDataJSON()); return route.fulfill({ json: { id: "plan", revision: "r1" } }); });
  await page.route("**/api/apply", (route) => route.fulfill({ json: { id: jobId } }));
  await page.route("**/api/jobs/*", (route) => route.fulfill({ json: { status: "succeeded" } }));
  const choice = (vault: boolean | null) => ({ delivery: "links", vault });
  await open(page, control, {
    step: 2, selected: ["vibe", "freehand", "kilo", "opencode", "pi"], results: {}, job: null, kiroConsent: false,
    choices: { vibe: choice(true), freehand: choice(true), kilo: choice(false), opencode: choice(true), pi: choice(null) },
  });
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("All tools verified")).toBeVisible();
  expect(planned).toEqual([{ tool: "freehand", enabled: true }, { tool: "kilo", enabled: false }]);
});

test("the Vault switch looks past a selected tool that was never configured", async ({ page, control }) => {
  covers("setup.wizard");
  const missing = { ...installed("freehand", null), detected: false, enrolled: false };
  const other = { ...installed("kilo", null), enrolled: false };
  await useTools(page, [installed("vibe", { managed: true, status: "missing" }), missing, other]);
  await open(page, control, { step: 1, selected: ["vibe", "freehand", "kilo"], choices: {}, results: {}, job: null, kiroConsent: false });
  const vault = page.locator("#setup-vault-vibe");
  await vault.check();
  await expect(vault).toBeChecked();
});

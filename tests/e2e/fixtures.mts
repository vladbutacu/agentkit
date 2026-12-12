import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test as playwright, expect } from "@playwright/test";
import { portableBrowserCoverage } from "../../src/distribution/coverage-raw.mts";
import { startControl, type ControlApp } from "./seed.mts";

export { expect };

/** Names the inventory entries a test covers; tests/e2e/inventory.test.mts reads these calls. */
export function covers(...ids: string[]): void {
  playwright.info().annotations.push(...ids.map((id) => ({ type: "inventory", description: id })));
}

const telemetry = fileURLToPath(new URL("../../hooks/telemetry/", import.meta.url));
let saved = 0;

/** Every page records script coverage when AGENTKIT_BROWSER_COVERAGE names a folder; the merged job counts it. */
export const browserTest = playwright.extend({
  page: async ({ page }, use, testInfo) => {
    const out = process.env.AGENTKIT_BROWSER_COVERAGE;
    if (out) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use(page);
    if (!out) return;
    const result = portableBrowserCoverage(await page.coverage.stopJSCoverage(), telemetry);
    if (result.length === 0) return;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `browser-${process.pid}-${testInfo.workerIndex}-${saved++}.json`), JSON.stringify({ result }));
  },
});

/** Each worker starts the real dashboard once on its own seeded fake home. */
export const test = browserTest.extend<object, { control: ControlApp }>({
  control: [async ({}, use) => {
    const control = await startControl();
    try { await use(control); } finally { await control.close(); }
  }, { scope: "worker" }],
});

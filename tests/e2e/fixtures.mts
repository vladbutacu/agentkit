import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test as playwright, expect } from "@playwright/test";
import { PORTABLE_SCHEME } from "../../src/distribution/coverage-raw.mts";
import { startControl, type ControlApp } from "./seed.mts";

export { expect };

/** Names the inventory entries a test covers; tests/e2e/inventory.test.mts reads these calls. */
export function covers(...ids: string[]): void {
  playwright.info().annotations.push(...ids.map((id) => ({ type: "inventory", description: id })));
}

const telemetry = new URL("../../hooks/telemetry/", import.meta.url);
let saved = 0;

/**
 * Turns Chromium's coverage of the page scripts Control serves from hooks/telemetry into
 * portable V8 files, so the merged coverage job counts the browser tests. Scripts whose
 * source differs from the file on disk are skipped, since their offsets would not match.
 */
export function portableBrowserCoverage(
  entries: readonly { url: string; scriptId: string; source?: string; functions: unknown[] }[],
): { scriptId: string; url: string; functions: unknown[] }[] {
  const result: { scriptId: string; url: string; functions: unknown[] }[] = [];
  for (const entry of entries) {
    let name: string;
    try {
      name = new URL(entry.url).pathname.slice(1);
    } catch {
      continue;
    }
    if (!/^[a-z0-9-]+\.js$/.test(name)) continue;
    let source: string;
    try {
      source = readFileSync(new URL(name, telemetry), "utf8");
    } catch {
      continue;
    }
    if (entry.source !== undefined && entry.source !== source) continue;
    result.push({ scriptId: entry.scriptId, url: `${PORTABLE_SCHEME}hooks/telemetry/${name}`, functions: entry.functions });
  }
  return result;
}

/** Every page records script coverage when AGENTKIT_BROWSER_COVERAGE names a folder. */
export const browserTest = playwright.extend({
  page: async ({ page }, use, testInfo) => {
    const out = process.env.AGENTKIT_BROWSER_COVERAGE;
    if (out) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use(page);
    if (!out) return;
    const result = portableBrowserCoverage(await page.coverage.stopJSCoverage());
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

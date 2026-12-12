import { test as base, expect } from "@playwright/test";
import { startControl, type ControlApp } from "./seed.mts";

export { expect };

/** Names the inventory entries a test covers; tests/e2e/inventory.test.mts reads these calls. */
export function covers(...ids: string[]): void {
  base.info().annotations.push(...ids.map((id) => ({ type: "inventory", description: id })));
}

/** Each worker starts the real dashboard once on its own seeded fake home. */
export const test = base.extend<object, { control: ControlApp }>({
  control: [async ({}, use) => {
    const control = await startControl();
    try { await use(control); } finally { await control.close(); }
  }, { scope: "worker" }],
});

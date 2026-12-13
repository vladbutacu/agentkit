// Shared by the review-dialog browser tests: one Control per test, and a stand-in
// for the release's job runner so a test chooses how an applied change ends.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { test as base, expect } from "./fixtures.mts";
import { startControl, type ControlApp } from "./seed.mts";

export { expect };

/** How the stand-in runner ends the next job. */
export type Ending = { kind: "succeed" } | { kind: "unverified" } | { kind: "fail"; message: string };

const jobs = pathToFileURL(join(import.meta.dirname, "..", "..", "hooks", "runtime", "control-jobs.mts")).href;
const files = pathToFileURL(join(import.meta.dirname, "..", "..", "src", "installer", "files.mts")).href;

/** The real job bookkeeping with a stand-in for the installer's work; it only edits the fake state folder. */
const runner = (root: string) => `// Stand-in installer: runs the real job record with a scripted ending.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const { runVaultJob, vaultJobContext } = await import(${JSON.stringify(jobs)});
const { ReportableError } = await import(${JSON.stringify(files)});
const root = ${JSON.stringify(root)};
const state = join(root, "home", ".local", "state", "agentkit");
const read = (name) => JSON.parse(readFileSync(join(state, name), "utf8"));
const id = process.argv[3];
const result = await runVaultJob(vaultJobContext(join(root, "release")), id, (choice) => {
  const ending = JSON.parse(readFileSync(join(root, "ending.json"), "utf8"));
  appendFileSync(join(root, "applied.log"), JSON.stringify(choice) + "\\n");
  if (ending.kind === "fail") throw new ReportableError(ending.message);
  if (ending.kind === "unverified") return { verified: false, changed: false };
  if ("enabled" in choice) {
    const profiles = read("vault-profiles.json");
    profiles.tools[choice.tool] = choice.enabled;
    writeFileSync(join(state, "vault-profiles.json"), JSON.stringify(profiles));
  }
  return { verified: true, changed: true };
});
console.log(JSON.stringify(result));
process.exit(result?.status === "succeeded" ? 0 : 1);
`;

export type Isolated = ControlApp & {
  /** Chooses how the next applied change ends. */
  ending: (ending: Ending) => void;
  /** The changes the stand-in runner applied, in order. */
  applied: () => unknown[];
  /** Replaces a JSON file in the fake state folder. */
  writeState: (name: string, value: unknown) => void;
};

export const test = base.extend<{ isolated: Isolated }>({
  isolated: async ({}, use) => {
    const control = await startControl();
    try {
      const release = join(control.root, "release", "hooks", "runtime");
      mkdirSync(release, { recursive: true });
      writeFileSync(join(release, "install.mjs"), runner(control.root));
      const ending = (value: Ending) => writeFileSync(join(control.root, "ending.json"), JSON.stringify(value));
      ending({ kind: "succeed" });
      await use({
        ...control,
        ending,
        applied: () => { try { return readFileSync(join(control.root, "applied.log"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)); } catch { return []; } },
        writeState: (name, value) => writeFileSync(join(control.state, name), JSON.stringify(value)),
      });
    } finally { await control.close(); }
  },
});

/** Opens the Integrations page with one tool's detail panel showing. */
export async function openTool(page: Page, control: ControlApp, tool: string): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${control.origin}/?view=overview&theme=light${new URL(control.launchUrl()).hash}`);
  await page.locator(`#control-inventory-rows .tr[data-id="${tool}"]`).click();
  await expect(page.locator("#inventory-tools [data-sheet-close]")).toBeVisible();
}

import { defineConfig } from "@playwright/test";

// Chromium only. Each worker seeds its own fake home, so workers never share state.
export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.mts",
  outputDir: "../../test-results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  // GitHub's Linux runners have four cores; the default would use only two.
  workers: process.env.CI ? 4 : undefined,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { browserName: "chromium", launchOptions: { args: process.env.AGENTKIT_E2E_NO_SANDBOX ? ["--no-sandbox"] : [] } },
});

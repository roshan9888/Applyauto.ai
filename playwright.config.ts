import { defineConfig, devices } from "@playwright/test";

// Fixture-based tests need no app server. PW_CHANNEL=chrome uses an installed browser.
// workers: 1 — tests share one isolated Postgres/Redis (see global-setup.ts),
// not a fresh directory per worker the way the old JSON store allowed, so DB-
// and queue-touching tests must run serially.
export default defineConfig({
  testDir: "./tests",
  globalSetup: "./tests/global-setup.ts",
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL || undefined } }],
});

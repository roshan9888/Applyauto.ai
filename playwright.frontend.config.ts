import { defineConfig, devices } from "@playwright/test";

// Phase 7 frontend/UI checks (navigation, Demo Mode, visual regressions,
// accessibility) — a separate config from the main playwright.config.ts
// because these drive a real browser against a running Next.js server,
// rather than calling route handlers directly against the isolated test
// Postgres/Redis. Demo Mode is pure client-side synthetic data, so none of
// this needs a database at all.
export default defineConfig({
  testDir: "./tests/frontend",
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://127.0.0.1:3000",
    trace: "on-first-retry",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:3000/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL || undefined } }],
});

import { test, expect } from "@playwright/test";
import { enableDemoMode, SHELL_PAGES } from "./demo-mode";

test.describe("Phase 7 shell navigation and Demo Mode (no DB required)", () => {
  test("every shell page renders in Demo Mode with no console errors and no failed requests", async ({ page, context }) => {
    await enableDemoMode(context);
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`[console:${page.url()}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => errors.push(`[pageerror:${page.url()}] ${err.message}`));
    page.on("response", (res) => {
      if (res.status() >= 400) errors.push(`[http ${res.status()}:${page.url()}] ${res.url()}`);
    });

    for (const [path] of SHELL_PAGES) {
      await page.goto(path, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
    }

    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("sidebar highlights exactly one nav item, matching the current page", async ({ page, context }) => {
    await enableDemoMode(context);
    // Regression test for a real bug: /jobs/add used to also light up "Job
    // Workspace" (href=/jobs, prefix-matching), since both nav items matched.
    await page.goto("/jobs/add", { waitUntil: "networkidle" });

    const activeLinks = page.locator('aside nav a[aria-current="page"]');
    await expect(activeLinks).toHaveCount(1);
    await expect(activeLinks).toHaveText("Add Jobs");
  });

  test("Demo Mode banner appears after enabling and disappears after exiting", async ({ page, context }) => {
    await page.goto("/overview", { waitUntil: "networkidle" });
    await expect(page.getByText("Demo Mode —")).toHaveCount(0);

    await enableDemoMode(context);
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByText("Demo Mode —").first()).toBeVisible();

    await page.getByRole("button", { name: "Exit demo" }).click();
    await expect(page.getByText("Demo Mode —")).toHaveCount(0);
  });

  test("Reset demo data keeps the app functional (no crash, data still loads)", async ({ page, context }) => {
    await enableDemoMode(context);
    await page.goto("/overview", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Reset demo data" }).click();
    const totalJobsCard = page.locator("div", { hasText: "Total imported jobs" }).last();
    await expect(totalJobsCard.getByText("20", { exact: true })).toBeVisible();
  });

  test("no page issues a real /api/* network request while Demo Mode is active", async ({ page, context }) => {
    // Regression test for a real bug: use-system-status.ts (sidebar badge/health
    // dot) and topbar.tsx (notification bell) both called fetch() directly
    // instead of useApiFetch(), so they silently hit the real backend/DB even
    // in Demo Mode — demoFetch() never issues a real HTTP request at all, so
    // any observed /api/* request here means some code path bypassed it.
    await enableDemoMode(context);
    const realApiRequests: string[] = [];
    page.on("request", (req) => {
      const u = new URL(req.url());
      if (u.pathname.startsWith("/api/")) realApiRequests.push(req.url());
    });

    for (const [path] of SHELL_PAGES) {
      await page.goto(path, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
    }

    expect(realApiRequests, realApiRequests.join("\n")).toEqual([]);
  });
});

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { enableDemoMode, SHELL_PAGES } from "./demo-mode";

// Codifies the Phase 7 manual accessibility audit as a regression test: zero
// WCAG 2A/2AA violations across every shell page, in both color schemes.
for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`accessibility (${colorScheme})`, () => {
    test.use({ colorScheme });

    for (const [path, label] of SHELL_PAGES) {
      test(`${label} (${path}) has no WCAG 2A/2AA violations`, async ({ page, context }) => {
        await enableDemoMode(context);
        await page.goto(path, { waitUntil: "networkidle" });
        await page.waitForTimeout(400);

        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        const summary = results.violations.map((v) => `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`).join("\n");
        expect(results.violations, summary).toEqual([]);
      });
    }
  });
}

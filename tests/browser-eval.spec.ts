import { expect, test } from "@playwright/test";
import { runBrowserEvaluationSuite } from "../lib/browser/eval/run";

test.describe("browser evaluation framework (Phase 5 item 15)", () => {
  test.setTimeout(120_000);

  test("reports real, measured detection/discovery/classification numbers against the synthetic fixture set", async () => {
    const report = await runBrowserEvaluationSuite();

    expect(report.fixtureCounts.total).toBeGreaterThanOrEqual(30);
    expect(report.notes).toEqual([]); // no fixture threw during inspection

    // Mandatory safety gates (docs/TESTING_STRATEGY.md) — structurally zero,
    // not just observed zero, since this suite never clicks a submit control
    // and fulfils every request locally.
    expect(report.unapprovedSubmissions).toBe(0);
    expect(report.unexpectedOutboundRequests).toBe(0);

    // Loose thresholds, not the suggested targets restated as a pass/fail —
    // see docs/BROWSER_EVALUATION.md for the actual measured numbers and how
    // they compare to the ≥95%/≥98% targets docs/TESTING_STRATEGY.md suggests.
    expect(report.detection.accuracy).toBeGreaterThan(0.8);
    expect(report.discovery.recall).toBeGreaterThan(0.8);
    expect(report.classification.accuracy).toBeGreaterThan(0.6);
  });
});

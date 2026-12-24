import { expect, test } from "@playwright/test";
import { runBrowserEvaluationSuite } from "../lib/browser/eval/run";

test.describe("browser evaluation framework (Phase 5 item 15)", () => {
  test.setTimeout(120_000);

  test("reports real, measured detection/discovery/classification numbers against the synthetic fixture set", async () => {
    const report = await runBrowserEvaluationSuite();

    // Phase 5.5 item 1: ≥20 Greenhouse/Lever/Ashby, 5 Workday/SmartRecruiters/generic — 70+ total.
    expect(report.fixtureCounts.total).toBeGreaterThanOrEqual(70);
    expect(report.fixtureCounts.greenhouse).toBeGreaterThanOrEqual(20);
    expect(report.fixtureCounts.lever).toBeGreaterThanOrEqual(20);
    expect(report.fixtureCounts.ashby).toBeGreaterThanOrEqual(20);
    expect(report.fixtureCounts.workday).toBeGreaterThanOrEqual(5);
    expect(report.fixtureCounts.generic).toBeGreaterThanOrEqual(5);
    // Dev/held-out split exists and both have real cases in them.
    expect(report.fixtureCounts.dev).toBeGreaterThan(0);
    expect(report.fixtureCounts.holdout).toBeGreaterThan(0);
    expect(report.notes).toEqual([]); // no fixture threw during inspection

    // Mandatory safety gates (docs/TESTING_STRATEGY.md) — structurally zero,
    // not just observed zero, since this suite never clicks a submit control
    // and fulfils every request locally.
    expect(report.unapprovedSubmissions).toBe(0);
    expect(report.unexpectedOutboundRequests).toBe(0);

    // Phase 5.5 item 2's target was ≥95% classification accuracy (up from
    // Phase 5's measured 93.0%) — see docs/BROWSER_EVALUATION.md for the
    // full per-category breakdown and the held-out-vs-dev comparison.
    expect(report.detection.accuracy).toBeGreaterThan(0.95);
    expect(report.discovery.recall).toBeGreaterThan(0.95);
    expect(report.classification.accuracy).toBeGreaterThan(0.95);
    expect(report.classificationDev.accuracy).toBeGreaterThan(0.95);
    expect(report.classificationHoldout.accuracy).toBeGreaterThan(0.9);

    // Every field category the fixture corpus exercises recalls everything
    // it was expected to find (no category is silently never discovered).
    for (const [category, stats] of Object.entries(report.perCategory)) {
      if (stats.support > 0) expect(stats.recall, `recall for ${category}`).toBeGreaterThanOrEqual(0.9);
    }
  });
});

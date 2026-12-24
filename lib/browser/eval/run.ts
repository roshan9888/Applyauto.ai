import { chromium } from "playwright";
import { config } from "../../config";
import { detectPlatform } from "../detection";
import { inspectForm } from "../inspection/formSnapshot";
import { allFillablePlatformFixtures, generateInspectionOnlyFixtures, type Fixture } from "./fixtures";
import { classificationAccuracy, confusionMatrix, detectionAccuracy, discoveryRecall, perCategoryStats, type ClassificationCase, type EvaluationReport } from "./metrics";

export const EVAL_DISCLAIMER =
  "This report measures ATS detection, field discovery and field classification against LOCALLY GENERATED SYNTHETIC FIXTURES ONLY " +
  "(lib/browser/eval/fixtures.ts) — it never opens a real employer site and never submits or fills a live application. These numbers " +
  "describe how well the engine handles the shapes of form this fixture set contains; they are NOT a measurement of real-world ATS " +
  "compatibility, which would require live-site inspection this phase deliberately does not perform. See docs/BROWSER_EVALUATION.md.";

/**
 * Phase 5 item 15's browser evaluation framework. Runs entirely against
 * lib/browser/eval/fixtures.ts's synthetic HTML — a fresh, isolated headless
 * Chromium instance per call (not the production session manager, so eval
 * runs are never subject to its application-session concurrency limit and
 * never touch lib/browser/plan.ts's database writes). No fixture is altered
 * to make a number look better; whatever the engine actually returns is what
 * gets reported.
 */
export async function runBrowserEvaluationSuite(): Promise<EvaluationReport> {
  const fixtures: Fixture[] = [
    ...allFillablePlatformFixtures(),
    ...generateInspectionOnlyFixtures("workday"),
    ...generateInspectionOnlyFixtures("smartrecruiters"),
    ...generateInspectionOnlyFixtures("generic"),
  ];

  const browser = await chromium.launch({ channel: config.browserChannel(), headless: true }).catch(() => chromium.launch({ headless: true }));
  const notes: string[] = [];
  const detectionCases: { fixture: Fixture; detected: string }[] = [];
  const discoveryCases: { fixture: Fixture; discoveredCount: number }[] = [];
  const classificationCases: ClassificationCase[] = [];
  const preparationDurationsMs: number[] = [];
  let reviewRequiredFields = 0;
  let totalFields = 0;

  try {
    const context = await browser.newContext();
    // Never let a fixture's inert marker (or anything else) reach the real
    // network — fulfil locally instead of aborting, so a CAPTCHA-iframe
    // fixture's frame.url() still resolves (snapshot.ts's CAPTCHA detection
    // reads frame.url(), not whether the request succeeded).
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url === "about:blank") return route.continue();
      return route.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" });
    });

    for (const fixture of fixtures) {
      const page = await context.newPage();
      const started = Date.now();
      try {
        await page.setContent(fixture.html, { waitUntil: "domcontentloaded" });
        const detected = await detectPlatform(`https://example-synthetic.test/${fixture.id}`, page);
        detectionCases.push({ fixture, detected });

        const snapshot = await inspectForm(page, "https://example-synthetic.test/");
        discoveryCases.push({ fixture, discoveredCount: snapshot.fields.length });
        classificationCases.push({ fixture, expected: fixture.expectedFieldCategories, actual: snapshot.fields.map((f) => f.category) });
        totalFields += snapshot.fields.length;
        reviewRequiredFields += snapshot.fields.filter((f) => f.reviewRequired).length;
      } catch (err) {
        notes.push(`fixture ${fixture.id} threw during inspection: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        preparationDurationsMs.push(Date.now() - started);
        await page.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const avgPreparationMs = preparationDurationsMs.length ? Math.round(preparationDurationsMs.reduce((a, b) => a + b, 0) / preparationDurationsMs.length) : null;
  const devCases = classificationCases.filter((c) => c.fixture.split === "dev");
  const holdoutCases = classificationCases.filter((c) => c.fixture.split === "holdout");

  return {
    generatedAt: new Date().toISOString(),
    fixtureCounts: {
      total: fixtures.length,
      greenhouse: fixtures.filter((f) => f.id.startsWith("greenhouse-")).length,
      lever: fixtures.filter((f) => f.id.startsWith("lever-")).length,
      ashby: fixtures.filter((f) => f.id.startsWith("ashby-")).length,
      workday: fixtures.filter((f) => f.id.startsWith("workday-")).length,
      smartrecruiters: fixtures.filter((f) => f.id.startsWith("smartrecruiters-")).length,
      generic: fixtures.filter((f) => f.id.startsWith("generic-")).length,
      dev: fixtures.filter((f) => f.split === "dev").length,
      holdout: fixtures.filter((f) => f.split === "holdout").length,
    },
    detection: detectionAccuracy(detectionCases),
    discovery: discoveryRecall(discoveryCases),
    classification: classificationAccuracy(classificationCases),
    classificationDev: classificationAccuracy(devCases),
    classificationHoldout: classificationAccuracy(holdoutCases),
    perCategory: perCategoryStats(classificationCases),
    confusion: confusionMatrix(classificationCases),
    avgPreparationMs,
    humanInterventionRate: totalFields ? reviewRequiredFields / totalFields : 0,
    // This evaluation suite never calls a submit control, never approves
    // anything and routes every request through the local fulfil handler
    // above — both counts are structurally zero, not just observed zero.
    unapprovedSubmissions: 0,
    unexpectedOutboundRequests: 0,
    notes,
  };
}

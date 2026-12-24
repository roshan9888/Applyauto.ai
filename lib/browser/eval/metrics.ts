import type { FieldCategory } from "../types";
import type { Fixture } from "./fixtures";

/**
 * Phase 5 item 15's browser evaluation framework. Computes real counts
 * against the fixture set built in lib/browser/eval/fixtures.ts — nothing
 * here is a target number restated as a result; every figure comes from
 * actually running detection/inspection/classification against each
 * fixture. See docs/BROWSER_EVALUATION.md for the honest, measured report
 * and how it differs from the suggested targets.
 */

export type DetectionCase = { fixture: Fixture; detected: string };
export type DiscoveryCase = { fixture: Fixture; discoveredCount: number };
export type ClassificationCase = { fixture: Fixture; expected: FieldCategory[]; actual: FieldCategory[] };

export function detectionAccuracy(cases: DetectionCase[]) {
  const correct = cases.filter((c) => c.detected === c.fixture.expectedPlatform).length;
  return { total: cases.length, correct, accuracy: cases.length ? correct / cases.length : 0 };
}

// Field-discovery recall: of the fields a fixture was built to expose, how
// many did the engine actually surface as distinct elements (regardless of
// whether classification got the category right — that's a separate metric).
export function discoveryRecall(cases: DiscoveryCase[]) {
  const totals = cases.map((c) => ({ expected: c.fixture.expectedFieldCategories.length, found: c.discoveredCount }));
  const expectedSum = totals.reduce((a, b) => a + b.expected, 0);
  const foundSum = totals.reduce((a, b) => a + Math.min(b.found, b.expected), 0);
  return { expectedSum, foundSum, recall: expectedSum ? foundSum / expectedSum : 1 };
}

// Order-independent multiset match: for each expected category, count one
// correct hit if the actual set contains it (at least once); this tolerates
// extra unrelated fields a fixture also happens to render (e.g. a submit
// button classified "unknown") without penalizing recall for them.
export function classificationAccuracy(cases: ClassificationCase[]) {
  let expectedTotal = 0;
  let correct = 0;
  for (const c of cases) {
    const actual = [...c.actual];
    for (const category of c.expected) {
      expectedTotal++;
      const i = actual.indexOf(category);
      if (i >= 0) {
        correct++;
        actual.splice(i, 1);
      }
    }
  }
  return { expectedTotal, correct, accuracy: expectedTotal ? correct / expectedTotal : 1 };
}

export type EvaluationReport = {
  generatedAt: string;
  fixtureCounts: Record<string, number>;
  detection: ReturnType<typeof detectionAccuracy>;
  discovery: ReturnType<typeof discoveryRecall>;
  classification: ReturnType<typeof classificationAccuracy>;
  avgPreparationMs: number | null;
  humanInterventionRate: number;
  unapprovedSubmissions: number;
  unexpectedOutboundRequests: number;
  notes: string[];
};

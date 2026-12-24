import { FIELD_CATEGORIES, type FieldCategory } from "../types";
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

export type CategoryStats = {
  support: number; // how many times this category was actually expected across the corpus
  truePositive: number;
  falsePositive: number;
  falseNegative: number;
  precision: number;
  recall: number;
  f1: number;
};

/**
 * Phase 5.5 item 2's per-category precision/recall/F1 — "micro"/multiset
 * based, not element-aligned: for each fixture, `min(expectedCount,
 * actualCount)` of a category counts as a true positive (the same tolerant
 * bag-match classificationAccuracy already uses), any expected-but-unmatched
 * remainder is a false negative, and any actual-but-unmatched remainder (the
 * engine assigned this category more often than the fixture called for) is a
 * false positive. This does not require a literal one-to-one element
 * alignment between "expected" and "actual" (a single fixture blueprint can
 * legitimately render as more than one DOM element, e.g. a radio-button
 * fieldset), which the fixture format doesn't track — see
 * docs/BROWSER_EVALUATION.md for the full methodology note.
 */
export function perCategoryStats(cases: ClassificationCase[]): Record<FieldCategory, CategoryStats> {
  const counts: Record<string, { support: number; tp: number; actual: number }> = {};
  const bump = (cat: string, key: "support" | "tp" | "actual", n = 1) => {
    counts[cat] ??= { support: 0, tp: 0, actual: 0 };
    counts[cat][key] += n;
  };
  for (const c of cases) {
    const actualPool = [...c.actual];
    for (const cat of c.actual) bump(cat, "actual");
    for (const cat of c.expected) {
      bump(cat, "support");
      const i = actualPool.indexOf(cat);
      if (i >= 0) {
        bump(cat, "tp");
        actualPool.splice(i, 1);
      }
    }
  }
  const out = {} as Record<FieldCategory, CategoryStats>;
  for (const category of FIELD_CATEGORIES) {
    const { support = 0, tp = 0, actual = 0 } = counts[category] ?? {};
    const falsePositive = Math.max(0, actual - tp);
    const falseNegative = Math.max(0, support - tp);
    const precision = actual > 0 ? tp / actual : support === 0 ? 1 : 0;
    const recall = support > 0 ? tp / support : 1;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    out[category] = { support, truePositive: tp, falsePositive, falseNegative, precision, recall, f1 };
  }
  return out;
}

/**
 * A best-effort confusion matrix: expectedCategory -> { actualCategoryOrMissing: count }.
 * Diagonal entries come from the same bag-match classificationAccuracy uses.
 * Off-diagonal entries are a POSITIONAL pairing of each fixture's leftover
 * unmatched expected categories against its leftover unmatched actual
 * categories (not an identity-verified "this exact element was mislabeled
 * as that" trace) — accurate when a fixture has at most one mismatch, which
 * is the common case, and documented as such rather than overclaimed.
 */
export function confusionMatrix(cases: ClassificationCase[]): Record<string, Record<string, number>> {
  const matrix: Record<string, Record<string, number>> = {};
  const bump = (expected: string, actual: string) => {
    matrix[expected] ??= {};
    matrix[expected][actual] = (matrix[expected][actual] ?? 0) + 1;
  };
  for (const c of cases) {
    const actualPool = [...c.actual];
    const unmatchedExpected: string[] = [];
    for (const cat of c.expected) {
      const i = actualPool.indexOf(cat);
      if (i >= 0) {
        bump(cat, cat);
        actualPool.splice(i, 1);
      } else {
        unmatchedExpected.push(cat);
      }
    }
    for (const cat of unmatchedExpected) bump(cat, actualPool.shift() ?? "(missing)");
  }
  return matrix;
}

export type EvaluationReport = {
  generatedAt: string;
  fixtureCounts: Record<string, number>;
  detection: ReturnType<typeof detectionAccuracy>;
  discovery: ReturnType<typeof discoveryRecall>;
  classification: ReturnType<typeof classificationAccuracy>;
  classificationDev: ReturnType<typeof classificationAccuracy>;
  classificationHoldout: ReturnType<typeof classificationAccuracy>;
  perCategory: Record<FieldCategory, CategoryStats>;
  confusion: Record<string, Record<string, number>>;
  avgPreparationMs: number | null;
  humanInterventionRate: number;
  unapprovedSubmissions: number;
  unexpectedOutboundRequests: number;
  notes: string[];
};

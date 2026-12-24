import {
  skillMatchPrecisionRecall,
  questionClassificationAccuracy,
  matchEngineRegression,
  unsupportedClaimDetectionRate,
  structuredOutputValidity,
  cacheEffectiveness,
} from "./metrics";
import { JOB_FIXTURES, CANDIDATE_FIXTURES, SCREENING_QUESTION_FIXTURES, VALIDATION_SCENARIOS } from "./fixtures";

export const EVAL_DISCLAIMER =
  "This report runs the deterministic mock AI provider only — it never calls a real model and never makes a paid API request. " +
  "It measures the deterministic/code-level components of the AI intelligence engine (skill matching, question classification, " +
  "the match-scoring engine, the factual validation layer, caching) and basic plumbing (structured-output validity against " +
  "injected-instruction input). It does NOT measure real generation quality, and its numbers must never be presented as a " +
  "real-model benchmark. A real-provider evaluation run is a separate, explicitly-opted-into path (see docs/AI_EVALUATION.md) " +
  "that this function never invokes on its own.";

export type EvaluationReport = Awaited<ReturnType<typeof runEvaluationSuite>>;

/**
 * The AI evaluation framework (Phase 4 item 12). Requires a real
 * ProfileVersion with Facts already seeded for `ownerId`/`profileVersionId`
 * (lib/repo/profile.ts's ensureCurrentProfileVersion) — see
 * tests/ai-eval.spec.ts for how to set that up.
 */
export async function runEvaluationSuite(params: { ownerId: string; profileVersionId: string }) {
  // Run sequentially, not via Promise.all: structuredOutputValidity and
  // cacheEffectiveness both create AiUsageEvent rows for the same owner and
  // taskType ("job_analysis"), and cacheEffectiveness identifies its own
  // cache-hit event by querying "the most recent job_analysis event for
  // this owner" — a concurrent call from another metric would race that.
  const skillMatching = skillMatchPrecisionRecall();
  const questionClassification = questionClassificationAccuracy();
  const matching = await matchEngineRegression();
  const validation = await unsupportedClaimDetectionRate(params);
  const structuredOutput = await structuredOutputValidity(params);
  const cache = await cacheEffectiveness(params);

  return {
    disclaimer: EVAL_DISCLAIMER,
    provider: "mock" as const,
    fixtureCounts: {
      jobDescriptions: JOB_FIXTURES.length,
      candidateProfiles: CANDIDATE_FIXTURES.length,
      screeningQuestions: SCREENING_QUESTION_FIXTURES.length,
      validationScenarios: VALIDATION_SCENARIOS.length,
    },
    skillMatching,
    questionClassification,
    matching,
    validation,
    structuredOutput,
    cache,
  };
}

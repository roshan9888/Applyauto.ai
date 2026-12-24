import type { AiTaskType } from "@prisma/client";

/**
 * Prompt versioning (Phase 4 item 1 / docs/PROMPT_MANAGEMENT.md): every
 * agent module names its own version constant (e.g.
 * `JOB_ANALYSIS_PROMPT_VERSION`) that it passes to the gateway alongside
 * its instructions string. This registry is the single place that lists
 * every version that exists, so a cache keyed on (task, promptVersion) —
 * JobAnalysis, MatchResult — can be invalidated deliberately by bumping the
 * constant in the owning module, and a usage event always says which
 * prompt revision produced it.
 */
export const PROMPT_VERSIONS: Record<AiTaskType, string> = {
  job_analysis: "job_analysis@v1",
  matching: "matching@v1",
  evidence_retrieval: "evidence_retrieval@v1",
  resume_tailoring: "resume_tailoring@v1",
  cover_letter: "cover_letter@v1",
  screening_answer: "screening_answer@v1",
  validation: "validation@v1",
  field_classification: "browser-field-classify-v1",
};

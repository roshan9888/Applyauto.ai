import type { FormSnapshot, MissingInformationItem, ProposedAnswer } from "../types";

/**
 * Phase 5 item 10's missing-information workflow support: groups unresolved
 * required fields from one FormSnapshot + answer-mapping pass into a single
 * batch so the candidate is asked once per page, not once per field — "group
 * related missing fields to minimize interruptions." Pure data shaping; the
 * actual NEEDS_INPUT transition and resume-from-checkpoint behavior live in
 * lib/browser/orchestrator.ts, reusing lib/workflow/engine.ts unchanged.
 */
export function collectMissingInformation(snapshot: FormSnapshot, answers: ProposedAnswer[]): MissingInformationItem[] {
  const byId = new Map(snapshot.fields.map((f) => [f.id, f]));
  return answers
    .filter((a) => a.source === "missing_information")
    .map((a) => {
      const field = byId.get(a.fieldId);
      return {
        fieldId: a.fieldId,
        question: a.question,
        category: a.category,
        constraints: { required: field?.required ?? false, maxLength: field?.validation.maxLength, options: field?.validation.options },
      };
    });
}

export function collectValidationErrors(answers: ProposedAnswer[]): string[] {
  const errors: string[] = [];
  for (const a of answers) {
    if (a.validationResult === "unsupported") errors.push(`"${a.question}": proposed answer is not supported by any evidence — needs a candidate-provided value.`);
    if (a.validationResult === "contradictory") errors.push(`"${a.question}": proposed answer contradicts the candidate's resume/profile — needs review.`);
  }
  return errors;
}

export function collectRequiredHumanDecisions(answers: ProposedAnswer[]): string[] {
  return answers.filter((a) => a.reviewRequired && a.source !== "missing_information").map((a) => `"${a.question}" (${a.category}) — ${a.source === "ai_generated" ? "AI-generated, confirm before sending" : "sensitive field, confirm before sending"}`);
}

export function formIsReady(snapshot: FormSnapshot, answers: ProposedAnswer[]): boolean {
  const missing = collectMissingInformation(snapshot, answers).some((m) => m.constraints.required);
  const errors = collectValidationErrors(answers);
  return !missing && errors.length === 0 && !snapshot.meta.captchaPresent;
}

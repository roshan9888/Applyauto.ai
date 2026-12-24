import type { ExecutionOutcome } from "./types";

const CONFIRMED_PATTERN = /reference\s*#[a-z0-9-]+/i;
const DUPLICATE_PATTERN = /already applied/i;
const CLOSED_PATTERN = /no longer accepting|closed|position.*filled/i;

/**
 * Phase 6 item 6F: "never treat a button click alone ... as confirmation —
 * require positive confirmation evidence." This never trusts that the
 * submit click succeeded by itself — it requires the resulting page text to
 * match one of a small set of known, specific patterns. Anything else
 * (ambiguous wording, a result panel that never appeared, an error banner
 * still attached to the form) maps to `unknown`/`rejected`, never silently
 * to `confirmed`.
 */
export function classifyConfirmation(params: { resultVisible: boolean; resultText: string | null; validationErrorVisible: boolean; receiptRef?: string }): ExecutionOutcome {
  if (params.validationErrorVisible) {
    return { status: "rejected", reason: "The form reported a validation error after submission.", evidence: { kind: "validation_error" } };
  }
  if (!params.resultVisible || !params.resultText) {
    return { status: "unknown", reason: "No confirmation panel appeared within the wait window.", evidence: { kind: "timeout" } };
  }
  if (DUPLICATE_PATTERN.test(params.resultText)) {
    return { status: "rejected", reason: "The employer reported a duplicate application.", evidence: { kind: "duplicate", text: params.resultText } };
  }
  if (CLOSED_PATTERN.test(params.resultText)) {
    return { status: "rejected", reason: "The posting reported itself closed.", evidence: { kind: "closed", text: params.resultText } };
  }
  if (CONFIRMED_PATTERN.test(params.resultText)) {
    return { status: "confirmed", receiptRef: params.receiptRef, evidence: { kind: "confirmed", text: params.resultText } };
  }
  return { status: "unknown", reason: "The response text didn't match any known confirmation or rejection pattern.", evidence: { kind: "ambiguous", text: params.resultText } };
}

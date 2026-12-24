import type { Page } from "playwright";
import { demographicBlock, fillField } from "../../agent/actions";
import { takeSnapshot } from "../../agent/snapshot";
import type { ProposedAnswer } from "../types";

/**
 * Phase 5 item 8's fixture-mode form filling engine. Deterministic,
 * Playwright-driven filling against a local synthetic fixture page already
 * open in `page` — never a live third-party form (see
 * lib/browser/orchestrator.ts's doc comment: that pipeline is inspection-
 * only; this function is the only place in lib/browser/ that actually calls
 * lib/agent/actions.ts's fillField against a ProposedAnswer).
 *
 * Reuses the existing, tested field-type handling (select/combobox/radio/
 * checkbox/type-ahead) and its built-in post-fill verification (fillField
 * throws if a value didn't stick — "never silently substitute an incorrect
 * option") rather than reimplementing any of it. This function adds exactly
 * one more rule on top: never auto-fill a consent field, and never fill a
 * demographic field the candidate hasn't explicitly set (demographicBlock,
 * also reused unchanged).
 */
export type FixtureFillResult = { filled: string[]; failed: { fieldId: string; reason: string }[]; skipped: { fieldId: string; reason: string }[] };

export async function fillPlanAgainstFixture(page: Page, answers: ProposedAnswer[]): Promise<FixtureFillResult> {
  const snap = await takeSnapshot(page);
  const filled: string[] = [];
  const failed: { fieldId: string; reason: string }[] = [];
  const skipped: { fieldId: string; reason: string }[] = [];

  for (const a of answers) {
    // Category checks come before the generic missing_information check —
    // defense in depth: consent is never auto-filled even if some future
    // change to mapField ever proposed a value for it.
    if (a.category === "consent") {
      skipped.push({ fieldId: a.fieldId, reason: "consent fields are never auto-filled" });
      continue;
    }
    if (a.category === "resume_upload" || a.category === "cover_letter") {
      skipped.push({ fieldId: a.fieldId, reason: "file uploads are handled by upload_file, not fillPlanAgainstFixture" });
      continue;
    }
    if (a.source === "missing_information") {
      skipped.push({ fieldId: a.fieldId, reason: "no candidate-backed answer available" });
      continue;
    }
    const blocked = demographicBlock(snap, a.fieldId, a.answer);
    if (blocked) {
      skipped.push({ fieldId: a.fieldId, reason: blocked });
      continue;
    }
    try {
      await fillField(snap, a.fieldId, a.answer);
      filled.push(a.fieldId);
    } catch (err) {
      failed.push({ fieldId: a.fieldId, reason: err instanceof Error ? err.message : String(err) });
    }
  }

  return { filled, failed, skipped };
}

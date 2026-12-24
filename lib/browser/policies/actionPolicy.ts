import { isFormSubmitControl, isSubmitLike } from "../../agent/actions";
import type { Snapshot } from "../../agent/snapshot";
import type { ActionPolicyDecision, ClassifiedField } from "../types";

/**
 * Phase 5 item 9's centralized browser action policy — the single place a
 * proposed browser action is classified into one of 8 categories, generalizing
 * the two signals lib/agent/runner.ts's click handler already checks
 * (isSubmitLike/isFormSubmitControl) into the full action surface. This is a
 * pure, independently-testable function: it does not itself perform or block
 * anything — callers (the fixture-mode filling engine, the live runner) are
 * responsible for pausing on a decision whose `requiresApproval` is true.
 *
 * "Do not rely exclusively on button labels" (item 9): every click decision
 * here consults isFormSubmitControl (DOM/form structure) in addition to
 * isSubmitLike (wording) — neither alone decides FINAL_SUBMISSION.
 */

const PREVIEW_WORDING = /\bpreview\b|\breview\s*(my\s*)?application\b|\bsave\s*(and\s*)?(draft|for later)\b/i;
const CONSENT_WORDING = /\bi\s*agree\b|\bi\s*accept\b|\backnowledge\b|\bconsent\b|\bterms\s*(of\s*(service|use))?\b|\bprivacy\s*policy\b/i;

export type ProposedAction =
  | { type: "fill"; field: ClassifiedField }
  | { type: "click"; snap: Snapshot; elementId: string }
  | { type: "upload"; field: ClassifiedField }
  | { type: "navigate"; targetUrl: string; currentUrl: string };

export function classifyAction(action: ProposedAction): ActionPolicyDecision {
  switch (action.type) {
    case "fill": {
      if (action.field.category === "demographic_info" || action.field.category === "consent")
        return { category: "CONSENT", reason: `"${action.field.category}" field — never auto-filled`, requiresApproval: true };
      return { category: "FIELD_MUTATION", reason: `setting a "${action.field.category}" field`, requiresApproval: false };
    }
    case "upload":
      return { category: "FILE_UPLOAD", reason: `uploading into a "${action.field.category}" field`, requiresApproval: false };
    case "navigate": {
      try {
        const same = new URL(action.targetUrl).origin === new URL(action.currentUrl).origin;
        return same
          ? { category: "NAVIGATION", reason: "same-origin navigation", requiresApproval: false }
          : { category: "UNKNOWN", reason: "navigation to a different origin", requiresApproval: true };
      } catch {
        return { category: "UNKNOWN", reason: "unparseable navigation target", requiresApproval: true };
      }
    }
    case "click": {
      const el = action.snap.elements.find((e) => e.id === action.elementId);
      const label = el?.label ?? "";
      if (isSubmitLike(label) || isFormSubmitControl(action.snap, action.elementId))
        return { category: "FINAL_SUBMISSION", reason: "submit-like wording or a native submit control inside a form", requiresApproval: true };
      if (CONSENT_WORDING.test(label))
        return { category: "CONSENT", reason: "consent/legal acknowledgement wording", requiresApproval: true };
      if (PREVIEW_WORDING.test(label))
        return { category: "LOCAL_PREVIEW", reason: "preview/review wording, not a final action", requiresApproval: false };
      if (el?.kind === "link" || el?.href)
        return { category: "NAVIGATION", reason: "a link, possibly leaving the form", requiresApproval: false };
      if (el?.kind === "button" || el?.kind === "option")
        return { category: "FIELD_MUTATION", reason: "an in-page control (tab, toggle, dropdown option)", requiresApproval: false };
      return { category: "UNKNOWN", reason: "action could not be classified from available signals", requiresApproval: true };
    }
  }
}

/** READ_ONLY actions (inspecting, reading page text/screenshots) never go through classifyAction — they carry no policy risk by construction. */
export const READ_ONLY: ActionPolicyDecision = { category: "READ_ONLY", reason: "read-only inspection", requiresApproval: false };

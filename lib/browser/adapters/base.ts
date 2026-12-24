import type { Page } from "playwright";
import type { FormSnapshot } from "../types";

/**
 * Phase 5 item 3's adapter interface. Field discovery, field classification
 * and form-change detection are deliberately NOT per-adapter methods here —
 * they are already generic, platform-independent engines
 * (lib/browser/inspection/formSnapshot.ts, lib/browser/mapping/classify.ts,
 * FormSnapshot.meta.digest) that every adapter shares unchanged. An adapter
 * only supplies what genuinely differs per platform: how to recognize it,
 * how to confirm the loaded page is really the expected posting, and what
 * capabilities it can honestly claim.
 */

export type AdapterCapabilities = {
  /** Can this adapter fill a form against a local synthetic fixture? Never implies live-site compatibility — see capabilityNote. */
  fixtureFillSupported: boolean;
  /** Read-only DOM inspection of a live posting of this platform. */
  liveInspectionSupported: boolean;
  /** Human-readable caveat shown in the UI/report — e.g. "detection and inspection only; fixture filling not implemented for Workday." */
  capabilityNote: string;
};

export type PostingIdentity = { company: string; title: string; matched: boolean; reason: string };

export interface AtsAdapter {
  readonly platform: string;
  capabilities(): AdapterCapabilities;
  /** Confirms the page actually reached the expected posting (not a login wall, a "job closed" page, or an unrelated redirect) before any field work begins. */
  verifyPostingIdentity(page: Page, expected: { company: string; title: string }): Promise<PostingIdentity>;
  /** Platform-specific pre-inspection step (e.g. dismissing a platform's own cookie banner, waiting for its SPA shell to render) before the generic FormSnapshot engine runs. Most adapters no-op here. */
  prepareForInspection(page: Page): Promise<void>;
  /** The submit-control id within a freshly-taken FormSnapshot, if this adapter knows a platform-specific heuristic better than the generic formSubmit/isSubmitLike signals. Returning null defers entirely to the generic signals. */
  locateSubmitControl(snapshot: FormSnapshot): string | null;
}

export abstract class BaseAdapter implements AtsAdapter {
  abstract readonly platform: string;
  abstract capabilities(): AdapterCapabilities;

  async verifyPostingIdentity(page: Page, expected: { company: string; title: string }): Promise<PostingIdentity> {
    const pageText = await page.textContent("body").catch(() => "");
    const text = (pageText || "").toLowerCase();
    const titleMatch = expected.title ? text.includes(expected.title.toLowerCase()) : true;
    const companyMatch = expected.company ? text.includes(expected.company.toLowerCase()) : true;
    const matched = titleMatch && companyMatch;
    return {
      company: expected.company,
      title: expected.title,
      matched,
      reason: matched ? "title and company text found on the page" : "title or company text not found on the loaded page",
    };
  }

  async prepareForInspection(_page: Page): Promise<void> {
    // no-op by default
  }

  locateSubmitControl(_snapshot: FormSnapshot): string | null {
    return null; // defer to the generic isSubmitLike/isFormSubmitControl signals
  }
}

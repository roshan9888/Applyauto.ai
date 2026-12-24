import { createHash } from "crypto";
import type { Page } from "playwright";
import { takeSnapshot } from "../../agent/snapshot";
import { detectPlatform } from "../detection";
import { classifyElements, type AiClassifyContext } from "../mapping/classify";
import type { AtsPlatform, FormSnapshot } from "../types";

const MULTI_STEP_MARKERS = /\bstep\s*\d+\s*(of|\/)\s*\d+\b|\bcontinue\b|\bnext\s*step\b/i;

function digestOf(fields: FormSnapshot["fields"]) {
  // Order-independent, label-keyed so trivial re-renders (ids change every
  // page load in lib/agent/snapshot.ts) don't look like a form change, but a
  // real added/removed/retyped field does.
  const sorted = [...fields]
    .map((f) => `${f.category}|${f.element.label}|${f.element.kind}|${f.required}`)
    .sort();
  return createHash("sha256").update(sorted.join("\n")).digest("hex").slice(0, 24);
}

/**
 * Phase 5 item 4's typed FormSnapshot: wraps lib/agent/snapshot.ts's
 * takeSnapshot() (the existing, tested DOM-inspection engine) with the
 * semantic field-category layer (lib/browser/mapping/classify.ts) and a
 * stable digest for plan-invalidation comparisons. Does not re-walk the DOM.
 */
export async function inspectForm(page: Page, originalUrl: string, aiContext?: AiClassifyContext): Promise<FormSnapshot> {
  const snap = await takeSnapshot(page);
  const platform = await detectPlatform(page.url() || originalUrl, page);
  const fields = await classifyElements(snap.elements, aiContext);
  const multiStep = MULTI_STEP_MARKERS.test(snap.text) || MULTI_STEP_MARKERS.test(snap.title);
  return {
    meta: {
      url: snap.url,
      title: snap.title,
      platform,
      multiStep,
      modalOpen: snap.modal,
      captchaPresent: snap.captcha,
      errors: snap.errors,
      digest: digestOf(fields),
    },
    fields,
  };
}

export function platformOf(snapshot: FormSnapshot): AtsPlatform {
  return snapshot.meta.platform;
}

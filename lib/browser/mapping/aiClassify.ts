import { z } from "zod";
import { generateStructured } from "../../ai/gateway";
import { PROMPT_VERSIONS } from "../../ai/prompts";
import type { SnapElement } from "../../agent/snapshot";
import { FIELD_CATEGORIES, type FieldCategory } from "../types";
import { SENSITIVE_CATEGORIES, type AiClassifyContext } from "./classify";

/**
 * Phase 5.5 item 2's "controlled AI fallback" — the one place in
 * lib/browser/* that calls generateStructured(). Called only from
 * classify.ts#classifyElements, and only for a field the deterministic
 * engine already left as low-confidence "unknown" — never for a field it
 * was already confident about.
 *
 * Sensitive categories are excluded from the schema's enum entirely, not
 * just discouraged by prompt wording, so a model cannot assign
 * demographic_info/consent/work_authorization/sponsorship here even if it
 * ignores its instructions (item 5: "never guess sensitive personal
 * information" applies to this fallback exactly as it does to the
 * deterministic cascade).
 */

const NON_SENSITIVE_CATEGORIES = FIELD_CATEGORIES.filter((c) => !SENSITIVE_CATEGORIES.has(c)) as [FieldCategory, ...FieldCategory[]];

const ClassificationSchema = z.object({
  category: z.enum(NON_SENSITIVE_CATEGORIES),
  confidence: z.number().min(0).max(1),
});

export type { AiClassifyContext };

export async function classifyFieldWithAi(
  el: SnapElement,
  ctx: AiClassifyContext,
): Promise<{ category: FieldCategory; confidence: number } | null> {
  try {
    const result = await generateStructured({
      task: "field_classification",
      schema: ClassificationSchema,
      schemaName: "field_classification",
      instructions:
        "Classify one job-application form field into exactly one category from the allowed list, based only on its own label, " +
        "group heading and nearby context. If genuinely unclear, return \"unknown\" with low confidence. Demographic, consent, " +
        "work-authorization and sponsorship categories are not in your allowed list and must never be approximated with a " +
        "different category either — if the field looks like one of those, return \"unknown\".",
      input: JSON.stringify({
        kind: el.kind,
        type: el.type ?? null,
        label: el.label,
        group: el.group ?? null,
        context: el.context ?? null,
        options: el.options?.slice(0, 20) ?? null,
      }),
      promptVersion: PROMPT_VERSIONS.field_classification,
      ownerId: ctx.ownerId,
      applicationId: ctx.applicationId,
      maxOutputTokens: 200,
    });
    return result.data;
  } catch {
    // Best-effort only: any failure (budget exceeded, provider error,
    // timeout) leaves the field "unknown" for human review — it must never
    // block or fail the inspection pipeline.
    return null;
  }
}

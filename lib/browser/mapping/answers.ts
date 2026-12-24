import { DECLINE } from "../../agent/actions";
import { answerScreeningQuestion } from "../../ai/screening";
import type { Job, Profile } from "../../types";
import type { AnswerSource, ClassifiedField, FieldCategory, ProposedAnswer, ValidationResult } from "../types";

/**
 * Phase 5 item 6's intelligent answer mapping. Resolves each discovered,
 * classified field through the required priority order:
 *   1. verified candidate preferences (Profile.preferences — explicit, candidate-set)
 *   2. verified candidate profile facts (Profile.resume — contact/experience/education)
 *   3. context-compatible approved-answer memory / evidence-grounded generation
 *      (delegated to lib/ai/screening.ts's answerScreeningQuestion for anything
 *      free-text, so the exact same cascade and cited-fact filtering Phase 4
 *      already built is reused, not reimplemented)
 *   4. missing_information — never fabricated.
 *
 * Consent, demographic and legal-declaration fields are never auto-selected:
 * they always come back with reviewRequired=true (see classify.ts's
 * SENSITIVE_CATEGORIES) regardless of which tier supplied a candidate value,
 * and a bare CONSENT field never gets a proposed value at all.
 */

const name = (profile: Profile) => {
  const full = profile.resume?.name.trim() ?? "";
  const [first, ...rest] = full.split(/\s+/);
  return { full, first: first ?? "", last: rest.join(" ") };
};

const missing = (field: ClassifiedField, question: string): ProposedAnswer => ({
  fieldId: field.id,
  question,
  category: field.category,
  answer: "",
  source: "missing_information",
  evidenceFactIds: [],
  confidence: 0,
  validationResult: "not_applicable",
  reviewRequired: field.required,
});

const verified = (
  field: ClassifiedField,
  question: string,
  answer: string,
  source: AnswerSource,
  opts: { reviewRequired?: boolean; validationResult?: ValidationResult } = {},
): ProposedAnswer => ({
  fieldId: field.id,
  question,
  category: field.category,
  answer,
  source,
  evidenceFactIds: [],
  confidence: 1,
  validationResult: opts.validationResult ?? "verified",
  reviewRequired: opts.reviewRequired ?? field.reviewRequired,
});

function questionLabel(field: ClassifiedField) {
  const el = field.element;
  return (el.group ? `${el.group} — ${el.label}` : el.label) || el.context || field.id;
}

/** Deterministic resolution only — no model call. Returns null when this category needs the free-text/generation cascade instead. */
function resolveDeterministic(field: ClassifiedField, job: Job, profile: Profile, question: string): ProposedAnswer | null {
  const p = profile.preferences;
  const r = profile.resume;
  const n = name(profile);

  switch (field.category as FieldCategory) {
    case "consent":
      return missing(field, question);
    case "demographic_info": {
      const stated = p.demographics.trim();
      const answer = stated || "Decline to self-identify";
      return verified(field, question, answer, "profile_preference", { reviewRequired: true, validationResult: DECLINE.test(answer) || !stated ? "not_applicable" : "needs_review" });
    }
    case "first_name":
      return n.first ? verified(field, question, n.first, "profile_fact") : missing(field, question);
    case "last_name":
      return n.last ? verified(field, question, n.last, "profile_fact") : missing(field, question);
    case "full_name":
      return n.full ? verified(field, question, n.full, "profile_fact") : missing(field, question);
    case "email":
      return r?.contact.email ? verified(field, question, r.contact.email, "profile_fact") : missing(field, question);
    case "phone":
      return r?.contact.phone ? verified(field, question, r.contact.phone, "profile_fact") : missing(field, question);
    case "location":
      return r?.contact.location ? verified(field, question, r.contact.location, "profile_fact") : missing(field, question);
    case "address":
      return r?.contact.location
        ? verified(field, question, r.contact.location, "profile_fact", { reviewRequired: field.required, validationResult: "needs_review" })
        : missing(field, question);
    case "linkedin_url":
      return r?.contact.linkedin ? verified(field, question, r.contact.linkedin, "profile_fact") : missing(field, question);
    case "github_url":
      return r?.contact.github ? verified(field, question, r.contact.github, "profile_fact") : missing(field, question);
    case "portfolio_url":
      return r?.contact.website ? verified(field, question, r.contact.website, "profile_fact") : missing(field, question);
    case "current_company":
      return r?.experience[0]?.company ? verified(field, question, r.experience[0].company, "profile_fact") : missing(field, question);
    case "current_title":
      return r?.experience[0]?.title ? verified(field, question, r.experience[0].title, "profile_fact") : missing(field, question);
    case "education": {
      const ed = r?.education[0];
      if (!ed) return missing(field, question);
      return verified(field, question, [ed.degree, ed.field, ed.school].filter(Boolean).join(", "), "profile_fact");
    }
    case "graduation_year": {
      const end = r?.education[0]?.end?.trim();
      const year = end?.match(/\d{4}/)?.[0];
      return year ? verified(field, question, year, "profile_fact", { validationResult: "needs_review" }) : missing(field, question);
    }
    case "total_experience":
    case "relevant_experience":
      return p.yearsOfExperience.trim()
        ? verified(field, question, p.yearsOfExperience, "profile_preference", { validationResult: field.category === "relevant_experience" ? "needs_review" : "verified" })
        : missing(field, question);
    case "current_compensation":
      return p.currentCompensation.trim() ? verified(field, question, p.currentCompensation, "profile_preference") : missing(field, question);
    case "expected_compensation":
      return p.expectedCompensation.trim() ? verified(field, question, p.expectedCompensation, "profile_preference") : missing(field, question);
    case "notice_period":
    case "availability":
      return p.noticePeriod.trim() ? verified(field, question, p.noticePeriod, "profile_preference") : missing(field, question);
    case "work_authorization":
      return p.workAuthorization.trim() ? verified(field, question, p.workAuthorization, "profile_preference", { reviewRequired: true }) : missing(field, question);
    case "sponsorship":
      return p.requiresSponsorship.trim() ? verified(field, question, p.requiresSponsorship, "profile_preference", { reviewRequired: true }) : missing(field, question);
    case "relocation":
      return p.willingToRelocate.trim() ? verified(field, question, p.willingToRelocate, "profile_preference") : missing(field, question);
    case "how_did_you_hear":
      return verified(field, question, job.source === "web" ? "Company careers page" : "Company careers page / job board", "profile_preference", { reviewRequired: false });
    case "resume_upload":
      return verified(field, question, "resume file (uploaded as a file, not typed)", "profile_fact", { reviewRequired: false, validationResult: "not_applicable" });
    case "cover_letter":
      return null; // may be a text box (generation cascade) or a file upload — caller decides based on field.element.kind
    default:
      return null; // technical_question / behavioral_question / unknown — needs the generation cascade
  }
}

export async function mapField(params: {
  field: ClassifiedField;
  job: Job;
  profile: Profile;
  profileVersionId: string;
  ownerId: string;
  applicationId?: string;
  coverLetterText?: string;
}): Promise<ProposedAnswer> {
  const { field, job, profile } = params;
  const question = questionLabel(field);

  if (field.category === "cover_letter" && field.element.kind !== "file") {
    return params.coverLetterText
      ? verified(field, question, params.coverLetterText, "profile_fact", { reviewRequired: true })
      : missing(field, question);
  }

  const deterministic = resolveDeterministic(field, job, profile, question);
  if (deterministic) return deterministic;

  // Free-text / unresolved: delegate to the existing, tested priority cascade
  // (approved memory -> evidence-grounded generation), never duplicated here.
  const result = await answerScreeningQuestion({
    question,
    job,
    profile,
    profileVersionId: params.profileVersionId,
    ownerId: params.ownerId,
    applicationId: params.applicationId,
    characterLimit: field.validation.maxLength,
  });

  if (result.source === "missing_information") return missing(field, question);

  const sourceMap: Record<Exclude<typeof result.source, "missing_information">, AnswerSource> = {
    profile_field: "profile_preference",
    approved_memory: "approved_answer",
    generated: "ai_generated",
  };

  return {
    fieldId: field.id,
    question,
    category: field.category,
    answer: result.answer,
    source: sourceMap[result.source],
    evidenceFactIds: result.citedFactIds,
    confidence: result.confidence,
    validationResult: result.confidence >= 0.6 ? "verified" : "needs_review",
    reviewRequired: field.reviewRequired || result.confidence < 0.6,
  };
}

export async function mapFields(params: {
  fields: ClassifiedField[];
  job: Job;
  profile: Profile;
  profileVersionId: string;
  ownerId: string;
  applicationId?: string;
  coverLetterText?: string;
  concurrency?: number;
}): Promise<ProposedAnswer[]> {
  const limit = Math.max(1, params.concurrency ?? 4);
  const results: ProposedAnswer[] = new Array(params.fields.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= params.fields.length) return;
      results[i] = await mapField({ ...params, field: params.fields[i] });
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, params.fields.length) }, worker));
  return results;
}

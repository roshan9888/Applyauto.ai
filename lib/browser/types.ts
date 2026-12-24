import type { SnapElement } from "../agent/snapshot";

/**
 * Phase 5 shared types for the browser automation engine (lib/browser/).
 * See docs/BROWSER_ARCHITECTURE.md for the module map these support.
 */

// Mirrors prisma/schema.prisma's AtsPlatform enum — kept as a plain string
// union here (not imported from @prisma/client) so pure functions in this
// directory (detection, classification, mapping) have zero Prisma/DB
// dependency and can be unit-tested without a database.
export type AtsPlatform = "greenhouse" | "lever" | "ashby" | "workday" | "smartrecruiters" | "generic" | "unsupported";

// Platforms Phase 5 can both detect/inspect AND fill against local fixtures.
export const FIXTURE_FILLABLE_PLATFORMS: readonly AtsPlatform[] = ["greenhouse", "lever", "ashby"];

// ~30 semantic categories a discovered form field can be classified into
// (Phase 5 item 5). This is a semantic layer on top of SnapElement.kind
// (which is DOM-structural: select/checkbox/radio/...), not a replacement.
export const FIELD_CATEGORIES = [
  "first_name",
  "last_name",
  "full_name",
  "email",
  "phone",
  "address",
  "location",
  "linkedin_url",
  "github_url",
  "portfolio_url",
  "current_company",
  "current_title",
  "total_experience",
  "relevant_experience",
  "education",
  "graduation_year",
  "current_compensation",
  "expected_compensation",
  "notice_period",
  "availability",
  "work_authorization",
  "sponsorship",
  "relocation",
  "how_did_you_hear",
  "technical_question",
  "behavioral_question",
  "cover_letter",
  "resume_upload",
  "demographic_info",
  "consent",
  "unknown",
] as const;
export type FieldCategory = (typeof FIELD_CATEGORIES)[number];

export type ClassificationSource = "label_match" | "type_attribute" | "group_context" | "ai_classification";

export type ClassifiedField = {
  id: string;
  element: SnapElement;
  category: FieldCategory;
  confidence: number; // 0-1
  source: ClassificationSource;
  required: boolean;
  reviewRequired: boolean; // sensitive/demographic/consent/legal — never auto-answered
  validation: { maxLength?: number; pattern?: string; options?: string[] };
};

export type FormSnapshotMeta = {
  url: string;
  title: string;
  platform: AtsPlatform;
  multiStep: boolean;
  modalOpen: boolean;
  captchaPresent: boolean;
  errors: string[];
  digest: string; // stable hash of the classified field set, for plan-invalidation comparisons
};

export type FormSnapshot = {
  meta: FormSnapshotMeta;
  fields: ClassifiedField[];
};

export type AnswerSource = "profile_preference" | "profile_fact" | "approved_answer" | "ai_generated" | "missing_information";

export type ValidationResult = "verified" | "needs_review" | "unsupported" | "contradictory" | "not_applicable";

export type ProposedAnswer = {
  fieldId: string;
  question: string;
  category: FieldCategory;
  answer: string;
  source: AnswerSource;
  evidenceFactIds: string[];
  confidence: number; // 0-1
  validationResult: ValidationResult;
  reviewRequired: boolean;
};

// Phase 5 item 9's centralized browser action policy. A generalization of
// lib/agent/actions.ts's isSubmitLike/isFormSubmitControl (which remain the
// FINAL_SUBMISSION detectors here) to the full action surface.
export const ACTION_POLICY_CATEGORIES = [
  "READ_ONLY",
  "LOCAL_PREVIEW",
  "FIELD_MUTATION",
  "FILE_UPLOAD",
  "NAVIGATION",
  "CONSENT",
  "FINAL_SUBMISSION",
  "UNKNOWN",
] as const;
export type ActionPolicyCategory = (typeof ACTION_POLICY_CATEGORIES)[number];

export type ActionPolicyDecision = {
  category: ActionPolicyCategory;
  reason: string;
  requiresApproval: boolean;
};

export type MissingInformationItem = {
  fieldId: string;
  question: string;
  category: FieldCategory;
  constraints: { required: boolean; maxLength?: number; options?: string[] };
};

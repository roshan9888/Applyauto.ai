import type { SnapElement } from "../../agent/snapshot";
import type { ClassificationSource, ClassifiedField, FieldCategory } from "../types";

/**
 * Phase 5 item 5's deterministic field classification engine. Keyword/regex
 * matching only — this never calls a model. The one explicit exception the
 * spec allows ("use AI classification only for unresolved fields") is
 * implemented by lib/browser/mapping/classify.ts#classifyElements calling
 * lib/browser/mapping/aiClassify.ts *only* for fields this function returns
 * as "unknown" with low confidence, never for anything this function is
 * already confident about (Phase 5.5 item 2).
 *
 * Phase 5.5 hardening (docs/PHASE_5_5_REPORT.md's error taxonomy): the
 * original version concatenated label+group+context into one string and ran
 * every keyword rule against it. Two real failure modes came from that:
 *   1. lib/agent/snapshot.ts's groupOf() heuristic can attribute an unrelated
 *      *preceding* field's label as a checkbox's "group" when the page has no
 *      real <fieldset> around it (seen on a standalone consent checkbox
 *      sharing a form with an unrelated checkbox group elsewhere). Matching
 *      against that polluted group text let an early, generic rule (e.g.
 *      first_name) win over the checkbox's own, highly specific label text
 *      ("I agree to the ... privacy policy"). Fixed by trying the element's
 *      *own label alone* first — the most authoritative signal — before ever
 *      consulting group/context.
 *   2. A free-text question whose wording happens to contain a keyword like
 *      "experience" (e.g. "Describe your relevant technical experience for
 *      this role.") was classified as total_experience/relevant_experience
 *      instead of technical_question. Fixed by detecting a long/question-like
 *      textarea prompt *before* running the generic keyword rules against it
 *      (item 2's "context-aware deterministic rules" + "field attributes").
 */

type Rule = { category: FieldCategory; keywords: RegExp; types?: RegExp; weight?: number; excludeKinds?: string[] };

// Ordered most-specific-first: "last name" must win over a bare "name" rule,
// "expected compensation" over a bare "compensation" rule, etc.
const RULES: Rule[] = [
  { category: "first_name", keywords: /\bfirst\s*name\b|\bgiven\s*name\b/i },
  { category: "last_name", keywords: /\blast\s*name\b|\bsurname\b|\bfamily\s*name\b/i },
  { category: "full_name", keywords: /\bfull\s*name\b|^name$|\byour\s*name\b/i, types: /^text$/ },
  { category: "email", keywords: /\be-?mail\b/i, types: /^email$/ },
  { category: "phone", keywords: /\bphone\b|\bmobile\b|\bcell\b|\btelephone\b|\bcontact\s*number\b/i, types: /^tel$/ },
  { category: "linkedin_url", keywords: /\blinkedin\b/i },
  { category: "github_url", keywords: /\bgithub\b/i },
  { category: "portfolio_url", keywords: /\bportfolio\b|\bwebsite\b|\bpersonal\s*site\b/i },
  { category: "address", keywords: /\baddress\b|\bstreet\b|\bzip\s*code\b|\bpostal\s*code\b/i },
  { category: "location", keywords: /\b(current\s*)?location\b|\bcity\b|\bwhere\s+are\s+you\s+based\b/i },
  { category: "current_company", keywords: /\bcurrent\s*(employer|company)\b|\bemployer\b/i },
  { category: "current_title", keywords: /\b(current\s*)?(job\s*)?title\b|\bdesignation\b|\bposition\b/i, excludeKinds: ["textarea"] },
  { category: "graduation_year", keywords: /\bgraduation\s*year\b|\byear\s*of\s*graduation\b|\bpass(ing)?\s*(out\s*)?year\b/i },
  { category: "education", keywords: /\beducation\b|\bdegree\b|\buniversity\b|\bcollege\b|\bqualification\b|\bschool\b/i, excludeKinds: ["textarea"] },
  { category: "relevant_experience", keywords: /\brelevant\s*experience\b/i, excludeKinds: ["textarea"] },
  { category: "total_experience", keywords: /\b(years?\s*of\s*)?(total\s*)?(professional\s*)?experience\b/i, excludeKinds: ["textarea"] },
  { category: "expected_compensation", keywords: /\bexpected\s*(salary|compensation|pay|ctc)\b|\bsalary\s*expectation|\bctc\s*expect/i },
  { category: "current_compensation", keywords: /\bcurrent\s*(salary|compensation|ctc|pay)\b|^ctc$|\bctc\b/i },
  { category: "notice_period", keywords: /\bnotice\s*period\b|\bearliest\s*start\b/i },
  { category: "availability", keywords: /\bavailability\b|\bstart\s*date\b|\bwhen\s+can\s+you\s+start\b/i },
  { category: "sponsorship", keywords: /\bsponsorship\b|\bvisa\b/i },
  { category: "work_authorization", keywords: /\bwork\s*authoriz|\blegally\s*(authorized|eligible)|\bauthoriz(ed|ation)\s*to\s*work\b/i },
  { category: "relocation", keywords: /\brelocat/i },
  { category: "how_did_you_hear", keywords: /\bhow\s*did\s*you\s*hear\b|\breferral\s*source\b/i },
  { category: "cover_letter", keywords: /\bcover\s*letter\b/i },
  { category: "resume_upload", keywords: /\bresume\b|\bcv\b/i, types: /^file$/ },
  {
    category: "demographic_info",
    keywords:
      /\b(gender|sex|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w*|sexual orientation|transgender|lgbt\w*)\b/i,
  },
  { category: "consent", keywords: /\bconsent\b|\bprivacy\s*policy\b|\bterms\s*(of\s*(service|use))?\b|\bagree\b|\backnowledge\b/i },
];

const QUESTION_WORDS = /\b(why|how|what|describe|tell us|explain)\b/i;
const BEHAVIORAL_WORDS =
  /\btell us about a time\b|\bdescribe a (situation|time|challenge|conflict)\b|\bconflict\b|\bteamwork\b|\bchallenge\b|\bfailure\b|\bmistake\b|\bweakness\b|\bwhy (do you want|are you interested|should we)\b|\bmotivat\w*\b/i;
const TECHNICAL_WORDS = /\btechnical\b|\bprogramming\b|\bcod(e|ing)\b|\barchitecture\b|\bsystem\s*design\b|\bdebug\w*\b|\balgorithm\b|\bstack\b|\bframework\b|\bengineering\b/i;

function questionText(el: SnapElement) {
  return `${el.group ?? ""} ${el.label} ${el.context ?? ""}`.trim();
}

/** Runs the ordered RULES list against `text`, skipping any rule that excludes this element's kind. Returns null when nothing matches. */
function matchRules(text: string, el: SnapElement): { category: FieldCategory; confidence: number; source: ClassificationSource } | null {
  for (const rule of RULES) {
    if (rule.excludeKinds?.includes(el.kind)) continue;
    if (rule.keywords.test(text)) {
      const source: ClassificationSource = rule.types && rule.types.test(el.type ?? "") ? "type_attribute" : "label_match";
      return { category: rule.category, confidence: rule.weight ?? 0.85, source };
    }
  }
  return null;
}

/** A long or visibly question-shaped free-text prompt — classified as a question before any generic keyword rule gets a chance to misfire on an incidental word inside it (e.g. "experience" inside "describe your technical experience"). */
function isFreeTextQuestion(el: SnapElement, label: string): boolean {
  return el.kind === "textarea" && (label.length > 40 || QUESTION_WORDS.test(label) || /\?\s*$/.test(label));
}

function classifyQuestionText(label: string, group: string, context: string): { category: FieldCategory; confidence: number; source: ClassificationSource } {
  if (BEHAVIORAL_WORDS.test(label)) return { category: "behavioral_question", confidence: 0.7, source: "label_match" };
  if (TECHNICAL_WORDS.test(label)) return { category: "technical_question", confidence: 0.7, source: "label_match" };
  const combined = `${group} ${context}`.trim();
  if (BEHAVIORAL_WORDS.test(combined)) return { category: "behavioral_question", confidence: 0.55, source: "group_context" };
  // Most free-text ATS prompts that aren't explicitly behavioral are role/technical in nature — a reasonable deterministic default, not a guess at sensitive content.
  return { category: "technical_question", confidence: 0.6, source: "label_match" };
}

/** Deterministic classification for one discovered field. Never guesses sensitive categories from weak signal — demographic_info/consent require an explicit keyword match, not an inference. */
export function classifyField(el: SnapElement): { category: FieldCategory; confidence: number; source: ClassificationSource } {
  if (el.kind === "file") {
    const text = questionText(el);
    if (/\bcover\s*letter\b/i.test(text)) return { category: "cover_letter", confidence: 0.9, source: "type_attribute" };
    return { category: "resume_upload", confidence: 0.85, source: "type_attribute" };
  }

  const label = el.label ?? "";
  const group = el.group ?? "";
  const context = el.context ?? "";

  // Pass 1: the field's own label, alone — the most authoritative signal,
  // and immune to a polluted/unrelated `group` value (see file header).
  const byLabel = matchRules(label, el);
  if (byLabel) return byLabel;

  // Pass 2: a long/question-shaped free-text prompt, before weaker
  // group/context-based keyword matching gets a chance to misfire on it.
  if (isFreeTextQuestion(el, label)) return classifyQuestionText(label, group, context);

  // Pass 3: label + group + context combined — handles radio/checkbox
  // options whose own label is just "Yes"/"No" and relies on a fieldset
  // legend (a genuine, structurally-grounded group) to supply the question.
  const combined = `${group} ${label} ${context}`.trim();
  const byGroupContext = matchRules(combined, el);
  if (byGroupContext) {
    // A match that only exists once group/context text is added is a weaker
    // signal than one found on the label alone — cap its confidence and
    // attribute it accordingly (item 2's "confidence calibration").
    const capped = Math.min(byGroupContext.confidence, 0.75);
    return { ...byGroupContext, confidence: capped, source: byGroupContext.source === "label_match" ? "group_context" : byGroupContext.source };
  }

  // Type-attribute-only fallback when wording didn't match any keyword rule.
  if (el.type === "email") return { category: "email", confidence: 0.7, source: "type_attribute" };
  if (el.type === "tel") return { category: "phone", confidence: 0.7, source: "type_attribute" };

  if ((el.kind === "textbox" || (el.kind === "input" && !el.type)) && (QUESTION_WORDS.test(combined) || label.length > 40))
    return classifyQuestionText(label, group, context);

  return { category: "unknown", confidence: 0.2, source: "group_context" };
}

export const SENSITIVE_CATEGORIES: ReadonlySet<FieldCategory> = new Set([
  "demographic_info",
  "consent",
  "work_authorization",
  "sponsorship",
]);

export type AiClassifyContext = { ownerId: string; applicationId?: string };

/**
 * Phase 5.5 item 2's "controlled AI fallback". Async only because of this
 * optional step — with no `aiContext` passed (the default: every unit test,
 * the evaluation suite's primary reported numbers), this is a pure,
 * synchronous-equivalent deterministic pass, unchanged from Phase 5.
 */
export async function classifyElements(elements: SnapElement[], aiContext?: AiClassifyContext): Promise<ClassifiedField[]> {
  const base = elements
    .filter((el) => !["link", "button", "option"].includes(el.kind) || el.formSubmit)
    .map((el) => {
      const { category, confidence, source } = classifyField(el);
      return {
        id: el.id,
        element: el,
        category,
        confidence,
        source,
        required: Boolean(el.required),
        reviewRequired: SENSITIVE_CATEGORIES.has(category) || confidence < 0.5,
        validation: { options: el.options },
      } satisfies ClassifiedField;
    });

  if (!aiContext) return base;

  // Lazy import: keeps the AI gateway (and its Prisma/provider dependencies)
  // out of every caller that never enables the fallback.
  const { classifyFieldWithAi } = await import("./aiClassify");
  return Promise.all(
    base.map(async (field) => {
      if (field.category !== "unknown" || field.confidence >= 0.3) return field;
      const ai = await classifyFieldWithAi(field.element, aiContext);
      if (!ai || ai.category === "unknown" || SENSITIVE_CATEGORIES.has(ai.category)) return field;
      // AI-derived categories are never auto-trusted at full confidence and
      // always require human review, regardless of what the model reported —
      // the deterministic engine remains the only source of an unreviewed answer.
      return {
        ...field,
        category: ai.category,
        confidence: Math.min(ai.confidence, 0.6),
        source: "ai_classification" as const,
        reviewRequired: true,
      } satisfies ClassifiedField;
    }),
  );
}

import type { SnapElement } from "../../agent/snapshot";
import type { ClassificationSource, ClassifiedField, FieldCategory } from "../types";

/**
 * Phase 5 item 5's deterministic field classification engine. Keyword/regex
 * matching only — this never calls a model. The one explicit exception the
 * spec allows ("use AI classification only for unresolved fields") is
 * implemented by lib/browser/mapping/answers.ts falling back to an AI
 * category guess *only* for fields this function returns as "unknown" with
 * low confidence, never for anything this function is confident about.
 */

type Rule = { category: FieldCategory; keywords: RegExp; types?: RegExp; weight?: number };

// Ordered most-specific-first: "last name" must win over a bare "name" rule,
// "expected compensation" over a bare "compensation" rule, etc.
const RULES: Rule[] = [
  { category: "first_name", keywords: /\bfirst\s*name\b|\bgiven\s*name\b/i },
  { category: "last_name", keywords: /\blast\s*name\b|\bsurname\b|\bfamily\s*name\b/i },
  { category: "full_name", keywords: /\bfull\s*name\b|^name$|\byour\s*name\b/i, types: /^text$/ },
  { category: "email", keywords: /\be-?mail\b/i, types: /^email$/ },
  { category: "phone", keywords: /\bphone\b|\bmobile\b|\bcell\b|\btelephone\b/i, types: /^tel$/ },
  { category: "linkedin_url", keywords: /\blinkedin\b/i },
  { category: "github_url", keywords: /\bgithub\b/i },
  { category: "portfolio_url", keywords: /\bportfolio\b|\bwebsite\b|\bpersonal\s*site\b/i },
  { category: "address", keywords: /\baddress\b|\bstreet\b|\bzip\s*code\b|\bpostal\s*code\b/i },
  { category: "location", keywords: /\b(current\s*)?location\b|\bcity\b|\bwhere\s+are\s+you\s+based\b/i },
  { category: "current_company", keywords: /\bcurrent\s*(employer|company)\b|\bemployer\b/i },
  { category: "current_title", keywords: /\b(current\s*)?(job\s*)?title\b|\bdesignation\b|\bposition\b/i },
  { category: "graduation_year", keywords: /\bgraduation\s*year\b|\byear\s*of\s*graduation\b/i },
  { category: "education", keywords: /\beducation\b|\bdegree\b|\buniversity\b|\bcollege\b|\bschool\b/i },
  { category: "relevant_experience", keywords: /\brelevant\s*experience\b/i },
  { category: "total_experience", keywords: /\b(years?\s*of\s*)?(total\s*)?(professional\s*)?experience\b/i },
  { category: "expected_compensation", keywords: /\bexpected\s*(salary|compensation|pay)\b|\bsalary\s*expectation/i },
  { category: "current_compensation", keywords: /\bcurrent\s*(salary|compensation|ctc|pay)\b/i },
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

function questionText(el: SnapElement) {
  return `${el.group ?? ""} ${el.label} ${el.context ?? ""}`.trim();
}

/** Deterministic classification for one discovered field. Never guesses sensitive categories from weak signal — demographic_info/consent require an explicit keyword match, not an inference. */
export function classifyField(el: SnapElement): { category: FieldCategory; confidence: number; source: ClassificationSource } {
  if (el.kind === "file") {
    const text = questionText(el);
    if (/\bcover\s*letter\b/i.test(text)) return { category: "cover_letter", confidence: 0.9, source: "type_attribute" };
    return { category: "resume_upload", confidence: 0.85, source: "type_attribute" };
  }

  const text = questionText(el);
  for (const rule of RULES) {
    if (rule.keywords.test(text)) {
      const source: ClassificationSource = rule.types && rule.types.test(el.type ?? "") ? "type_attribute" : "label_match";
      return { category: rule.category, confidence: rule.weight ?? 0.85, source };
    }
  }
  // Type-attribute-only fallback when wording didn't match any keyword rule.
  if (el.type === "email") return { category: "email", confidence: 0.7, source: "type_attribute" };
  if (el.type === "tel") return { category: "phone", confidence: 0.7, source: "type_attribute" };

  if ((el.kind === "textarea" || (el.kind === "input" && !el.type)) && (QUESTION_WORDS.test(text) || text.length > 40))
    return { category: "technical_question", confidence: 0.4, source: "group_context" };

  return { category: "unknown", confidence: 0.2, source: "group_context" };
}

const SENSITIVE_CATEGORIES: ReadonlySet<FieldCategory> = new Set([
  "demographic_info",
  "consent",
  "work_authorization",
  "sponsorship",
]);

export function classifyElements(elements: SnapElement[]): ClassifiedField[] {
  return elements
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
      };
    });
}

import { z } from "zod";
import { GROUNDING_RULES } from "../ai";
import type { Job, Profile } from "../types";
import { generateStructured } from "./gateway";
import { PROMPT_VERSIONS } from "./prompts";
import { retrieveEvidence } from "./retrieval";
import { findSimilarApprovedAnswers } from "./answerMemory";

export type QuestionCategory =
  | "about_you"
  | "why_company"
  | "why_hire_you"
  | "technical_experience"
  | "achievements"
  | "project_explanation"
  | "availability"
  | "notice_period"
  | "expected_salary"
  | "relocation"
  | "sponsorship"
  | "work_authorization"
  | "demographics"
  | "other";

const PATTERNS: [QuestionCategory, RegExp][] = [
  ["why_hire_you", /why should (we|the company) hire you|why are you the (best|right) (fit|candidate)|what makes you (a good|the ideal) fit/i],
  ["why_company", /why.*(join|work (for|at)|interested in (joining|working)|want to work (here|at|for))/i],
  ["about_you", /tell (us|me) about yourself|walk (us|me) through your background|introduce yourself/i],
  ["expected_salary", /salary|compensation expectations?|pay expectations?|rate expectations?|desired (salary|compensation)/i],
  ["notice_period", /notice period|how soon can you start|when (could|can) you start/i],
  ["availability", /availability|available (to start|hours)|hours (per week|available)/i],
  ["relocation", /relocat/i],
  ["sponsorship", /sponsor(ship)?/i],
  ["work_authorization", /authoriz(ed|ation) to work|work permit|visa status|eligib(le|ility) to work/i],
  ["demographics", /gender|race|ethnicity|disability status|veteran status|self-identify/i],
  ["project_explanation", /describe a project|tell.*about a project|walk.*through a project|project you('ve| have) worked on/i],
  ["technical_experience", /technical experience|experience with|years? of experience (in|with)|hands-on experience/i],
  ["achievements", /achievement|accomplishment|proud(est)? of|biggest (win|success)/i],
];

export function classifyQuestion(question: string): QuestionCategory {
  for (const [category, pattern] of PATTERNS) if (pattern.test(question)) return category;
  return "other";
}

/** Categories whose answer must come verbatim from an explicit candidate-provided field — never generated, never guessed (PRD R5, CLAUDE.md). */
export const FIELD_BACKED_CATEGORIES: QuestionCategory[] = ["expected_salary", "notice_period", "availability", "relocation", "sponsorship", "work_authorization", "demographics"];

function fieldFor(category: QuestionCategory, profile: Profile): { value: string; fieldLabel: string } {
  const p = profile.preferences;
  switch (category) {
    case "expected_salary":
      return { value: p.expectedCompensation, fieldLabel: "expected compensation" };
    case "notice_period":
    case "availability":
      return { value: p.noticePeriod, fieldLabel: "notice period / availability" };
    case "relocation":
      return { value: p.willingToRelocate, fieldLabel: "willingness to relocate" };
    case "sponsorship":
      return { value: p.requiresSponsorship, fieldLabel: "sponsorship requirement" };
    case "work_authorization":
      return { value: p.workAuthorization, fieldLabel: "work authorization" };
    case "demographics":
      return { value: p.demographics, fieldLabel: "demographic disclosure" };
    default:
      return { value: "", fieldLabel: category };
  }
}

export type AnswerResult = {
  question: string;
  category: QuestionCategory;
  answer: string;
  confidence: number;
  source: "profile_field" | "approved_memory" | "generated" | "missing_information";
  citedFactIds: string[];
  missingField?: string;
};

export const generationSchema = z.object({
  answer: z.string(),
  citedFactIds: z.array(z.string()).describe("Evidence IDs (from the list given) this answer draws on — empty if none were used"),
  confidence: z.number().min(0).max(1).describe("Your confidence the answer is well-supported by the given evidence, not a measure of writing quality"),
});

/**
 * ApplicationAnswerAgent (Phase 4 item 8). Field-backed categories
 * (salary, work authorization, sponsorship, demographics, notice
 * period/availability/relocation) are never generated — they come
 * verbatim from the candidate's own saved preferences, or the result is
 * `missing_information` asking for exactly that field. Everything else
 * first checks approved-answer memory (item 9), then generates grounded
 * only in retrieved evidence.
 */
export async function answerScreeningQuestion(params: {
  question: string;
  job: Job;
  profile: Profile;
  profileVersionId: string;
  ownerId: string;
  applicationId?: string;
  characterLimit?: number;
}): Promise<AnswerResult> {
  const category = classifyQuestion(params.question);

  if (FIELD_BACKED_CATEGORIES.includes(category)) {
    const { value, fieldLabel } = fieldFor(category, params.profile);
    if (!value.trim())
      return { question: params.question, category, answer: "", confidence: 0, source: "missing_information", citedFactIds: [], missingField: fieldLabel };
    return { question: params.question, category, answer: truncate(value, params.characterLimit), confidence: 1, source: "profile_field", citedFactIds: [] };
  }

  const memory = await findSimilarApprovedAnswers({ ownerId: params.ownerId, question: params.question, category, company: params.job.company });
  const bestMemory = memory[0];
  if (bestMemory && bestMemory.similarity >= 0.75 && !bestMemory.needsAdaptationReview) {
    return { question: params.question, category, answer: truncate(bestMemory.answer, params.characterLimit), confidence: bestMemory.similarity, source: "approved_memory", citedFactIds: [] };
  }

  const evidence = await retrieveEvidence({ ownerId: params.ownerId, profileVersionId: params.profileVersionId, query: `${params.question} ${params.job.title}`, limit: 5 });
  const evidenceList = evidence.length ? evidence.map((e) => `[${e.factId}] (${e.category}) ${e.supportingText}`).join("\n") : "(no specific evidence retrieved)";

  const result = await generateStructured({
    task: "screening_answer",
    schema: generationSchema,
    schemaName: "screening_answer",
    promptVersion: PROMPT_VERSIONS.screening_answer,
    ownerId: params.ownerId,
    applicationId: params.applicationId,
    instructions: `You answer one job-application screening question for the candidate.
${GROUNDING_RULES}
Only make specific claims backed by the EVIDENCE list below — cite each fact ID you use in citedFactIds. If the evidence is thin, write a shorter, more general but still truthful answer and report lower confidence rather than inventing specifics.${params.characterLimit ? ` Keep the answer under ${params.characterLimit} characters.` : ""}`,
    input: `QUESTION: ${params.question}\n\nJOB: ${params.job.title} at ${params.job.company}\n\nEVIDENCE (cite by ID)\n${evidenceList}`,
  });

  const offeredFactIds = new Set(evidence.map((e) => e.factId));
  const citedFactIds = result.data.citedFactIds.filter((id) => offeredFactIds.has(id));

  return {
    question: params.question,
    category,
    answer: truncate(result.data.answer, params.characterLimit),
    confidence: result.data.confidence,
    source: "generated",
    citedFactIds,
  };
}

function truncate(text: string, limit?: number) {
  return limit && text.length > limit ? text.slice(0, limit - 1).trimEnd() + "…" : text;
}

export const STANDARD_SCREENING_QUESTIONS = [
  "Tell us about yourself.",
  "Why do you want to join this company?",
  "Why should we hire you?",
  "Describe your relevant technical experience for this role.",
  "What professional achievement are you most proud of?",
  "Describe a project you've worked on that's relevant to this role.",
  "What is your availability to start?",
  "What is your notice period?",
  "What are your salary expectations?",
  "Are you willing to relocate for this role?",
];

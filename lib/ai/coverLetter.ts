import { z } from "zod";
import { GROUNDING_RULES } from "../ai";
import type { Job, Profile } from "../types";
import { generateStructured } from "./gateway";
import { PROMPT_VERSIONS } from "./prompts";
import type { EvidenceItem } from "./retrieval";

export type CoverLetterVariant = "short" | "standard" | "custom";

const WORD_LIMITS: Record<Exclude<CoverLetterVariant, "custom">, number> = { short: 130, standard: 220 };

export const coverLetterSchema = z.object({
  letter: z.string().describe("Plain text, paragraphs separated by blank lines, salutation to start, candidate's name to sign off, no placeholders like [Company] or [Your Name]"),
  citedFactIds: z.array(z.string()).describe("Which of the given evidence IDs this letter's claims draw on — empty if none were used"),
});

/**
 * Personalized cover letter generation (Phase 4 item 7). Grounded only in
 * the evidence list passed in (candidate facts + explicitly available
 * company/job information) — the model is told exactly which fact IDs it
 * may cite, which is what `citedFactIds` lets the validation layer
 * (lib/ai/validate.ts) and the review UI cross-check afterward.
 */
export async function generateCoverLetter(params: {
  job: Job;
  profile: Profile;
  evidence: EvidenceItem[];
  variant: CoverLetterVariant;
  tone?: string;
  wordLimit?: number;
  ownerId: string;
  applicationId?: string;
}): Promise<{ letter: string; citedFactIds: string[] }> {
  const wordLimit = params.variant === "custom" ? params.wordLimit ?? 200 : WORD_LIMITS[params.variant];
  const tone = params.tone?.trim() || "professional, direct, specific";
  const evidenceList = params.evidence.length
    ? params.evidence.map((e) => `[${e.factId}] (${e.category}) ${e.supportingText}`).join("\n")
    : "(no specific evidence retrieved — write generally from the resume facts in CANDIDATE RESUME below and do not invent specifics)";

  const result = await generateStructured({
    task: "cover_letter",
    schema: coverLetterSchema,
    schemaName: "cover_letter",
    promptVersion: PROMPT_VERSIONS.cover_letter,
    ownerId: params.ownerId,
    applicationId: params.applicationId,
    instructions: `You write a cover letter for one specific job application.
${GROUNDING_RULES}
Tone: ${tone}. Target length: about ${wordLimit} words (plain text, no markdown, no placeholders — if you don't know the hiring manager's name, address "Hiring Team").
Only make specific claims (named projects, technologies, outcomes) that are backed by one of the EVIDENCE items given below — cite its ID in citedFactIds. General statements about the candidate's field that need no citation are fine, but do not invent a company fact or candidate achievement.`,
    input: `JOB\n${jobSummary(params.job)}\n\nEVIDENCE (cite by ID; candidate-owned, already verified)\n${evidenceList}\n\nCANDIDATE RESUME SUMMARY\n${params.profile.resume?.summary ?? ""}\n${params.profile.resume?.name ?? ""}`,
  });

  const offeredFactIds = new Set(params.evidence.map((e) => e.factId));
  const citedFactIds = result.data.citedFactIds.filter((id) => offeredFactIds.has(id));

  return { letter: result.data.letter, citedFactIds };
}

function jobSummary(job: Job) {
  return `${job.title} at ${job.company} (${job.location})\n${(job.description || "").slice(0, 6000)}`;
}

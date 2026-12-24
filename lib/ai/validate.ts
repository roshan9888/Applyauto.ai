import { z } from "zod";
import type { Fact } from "@prisma/client";
import { prisma } from "../db";
import { GROUNDING_RULES } from "../ai";
import type { ResumeData } from "../types";
import { generateStructured } from "./gateway";
import { PROMPT_VERSIONS } from "./prompts";

export type ValidationStatus = "VERIFIED" | "NEEDS_REVIEW" | "UNSUPPORTED" | "CONTRADICTORY";
export type ClaimCheck = { claim: string; status: ValidationStatus; reason: string; source: "deterministic" | "llm_secondary"; factId?: string };
export type ValidationReport = { status: ValidationStatus; checks: ClaimCheck[] };

const SEVERITY: Record<ValidationStatus, number> = { VERIFIED: 0, NEEDS_REVIEW: 1, UNSUPPORTED: 2, CONTRADICTORY: 3 };
const worstOf = (checks: ClaimCheck[]): ValidationStatus =>
  checks.reduce<ValidationStatus>((worst, c) => (SEVERITY[c.status] > SEVERITY[worst] ? c.status : worst), "VERIFIED");

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#.]/g, "");
const NUMBER_RE = /\d[\d,.]*\s*(%|x|k|m|million|billion|years?|yrs?)?/gi;

function jaccard(a: string, b: string): number {
  const toSet = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean));
  const sa = toSet(a);
  const sb = toSet(b);
  if (!sa.size || !sb.size) return 0;
  let intersection = 0;
  for (const t of sa) if (sb.has(t)) intersection++;
  return intersection / (sa.size + sb.size - intersection);
}

/** 1-2: employment dates and titles must exactly match the base resume — defense in depth alongside lib/resume/tailor.ts's own code-level guardrail. */
function checkEmploymentDatesAndTitles(tailored: ResumeData, base: ResumeData): ClaimCheck[] {
  const checks: ClaimCheck[] = [];
  for (const job of tailored.experience) {
    const match = base.experience.find((b) => norm(b.company) === norm(job.company));
    if (!match) {
      checks.push({ claim: `${job.title} at ${job.company}`, status: "UNSUPPORTED", reason: "Employer does not appear in the original resume.", source: "deterministic" });
      continue;
    }
    if (norm(match.title) !== norm(job.title)) checks.push({ claim: `${job.title} at ${job.company}`, status: "CONTRADICTORY", reason: `Original resume lists the title as "${match.title}".`, source: "deterministic" });
    if (match.start !== job.start || match.end !== job.end) checks.push({ claim: `${job.company} dates ${job.start}–${job.end}`, status: "CONTRADICTORY", reason: `Original resume shows ${match.start}–${match.end}.`, source: "deterministic" });
  }
  return checks;
}

/** 3: every listed skill must appear, normalized, somewhere in the candidate's own resume text. */
function checkSkillsAgainstSource(tailored: ResumeData, resumeText: string): ClaimCheck[] {
  const source = norm(resumeText);
  const checks: ClaimCheck[] = [];
  for (const group of tailored.skills)
    for (const item of group.items)
      if (!source.includes(norm(item))) checks.push({ claim: `Skill: ${item}`, status: "UNSUPPORTED", reason: "Does not appear anywhere in the candidate's original resume text.", source: "deterministic" });
  return checks;
}

/** 4: numeric achievement claims in generated prose must trace back to a digit sequence present in the original resume text (a fabricated "50%" or "10x" has no such anchor). */
function checkNumericMetrics(generatedText: string, resumeText: string): ClaimCheck[] {
  const checks: ClaimCheck[] = [];
  const numbers = generatedText.match(NUMBER_RE) ?? [];
  for (const n of numbers) {
    const digits = n.replace(/[^\d]/g, "");
    if (digits.length < 2) continue; // single digits are too common to be meaningful anchors (page numbers, list counts)
    if (!resumeText.includes(digits)) checks.push({ claim: `Numeric claim "${n.trim()}"`, status: "UNSUPPORTED", reason: "This figure does not appear in the candidate's original resume.", source: "deterministic" });
  }
  return checks;
}

/** 7-8: an answer's factId must exist, belong to this candidate, and actually support the answer's text — not just be a syntactically valid id. */
function checkFactReferences(answers: { question: string; answer: string; factId?: string }[], facts: Map<string, Fact>): ClaimCheck[] {
  const checks: ClaimCheck[] = [];
  for (const a of answers) {
    if (!a.factId) continue;
    const fact = facts.get(a.factId);
    if (!fact) {
      checks.push({ claim: a.question, status: "UNSUPPORTED", reason: "References a fact ID that does not exist for this candidate.", source: "deterministic" });
      continue;
    }
    const overlap = jaccard(a.answer, fact.claim);
    if (overlap < 0.08) checks.push({ claim: a.question, status: "NEEDS_REVIEW", reason: `Low overlap between the answer and the cited evidence ("${fact.claim.slice(0, 80)}").`, source: "deterministic", factId: fact.id });
    else checks.push({ claim: a.question, status: "VERIFIED", reason: "Answer is grounded in a cited candidate fact.", source: "deterministic", factId: fact.id });
  }
  return checks;
}

/** 9: a profile edited after the snapshot this draft was built from means its facts may no longer reflect the candidate's current, approved profile. */
function checkStaleProfileVersion(usedVersionId: string, currentVersionId: string | null): ClaimCheck[] {
  if (currentVersionId && usedVersionId !== currentVersionId)
    return [{ claim: "Profile version", status: "NEEDS_REVIEW", reason: "The candidate's profile changed after this draft was generated — regenerate to use the latest facts.", source: "deterministic" }];
  return [];
}

const secondarySchema = z.object({
  claims: z.array(z.object({ claim: z.string(), status: z.enum(["VERIFIED", "NEEDS_REVIEW", "UNSUPPORTED", "CONTRADICTORY"]), reason: z.string() })),
});

/**
 * Secondary LLM evaluator — "an additional review mechanism" only (Phase 4
 * item 6): it can surface something the deterministic checks miss (a subtle
 * contradiction in phrasing, an implausible combination of claims) but can
 * never clear something the deterministic checks already flagged — see
 * `validateDraft`'s worst-of merge.
 */
async function secondaryLlmReview(params: { ownerId: string; applicationId?: string; content: string; evidenceDigest: string }): Promise<ClaimCheck[]> {
  try {
    const result = await generateStructured({
      task: "validation",
      schema: secondarySchema,
      schemaName: "secondary_validation",
      promptVersion: PROMPT_VERSIONS.validation,
      ownerId: params.ownerId,
      applicationId: params.applicationId,
      instructions: `You are a second, independent reviewer checking generated job-application content for fabrication.
${GROUNDING_RULES}
You are given the candidate's verified evidence and the generated content. List any claim in the generated content that is not clearly supported by the evidence, is internally contradictory, or looks fabricated. If everything is well-supported, return an empty claims array.`,
      input: `VERIFIED CANDIDATE EVIDENCE:\n${params.evidenceDigest}\n\nGENERATED CONTENT TO CHECK:\n${params.content.slice(0, 12_000)}`,
    });
    return result.data.claims.map((c) => ({ ...c, source: "llm_secondary" as const }));
  } catch {
    // The secondary review is advisory — its failure must never block or
    // corrupt the deterministic verdict, which is the authoritative one.
    return [];
  }
}

export async function validateDraft(params: {
  ownerId: string;
  applicationId?: string;
  profileVersionId: string;
  tailoredResume: ResumeData;
  baseResume: ResumeData;
  resumeText: string;
  coverLetter: string;
  answers: { question: string; answer: string; factId?: string }[];
  runSecondaryReview?: boolean;
}): Promise<ValidationReport> {
  const [candidateProfile, factRows] = await Promise.all([
    prisma.candidateProfile.findUnique({ where: { ownerId: params.ownerId } }),
    prisma.fact.findMany({ where: { ownerId: params.ownerId, profileVersionId: params.profileVersionId } }),
  ]);
  const facts = new Map(factRows.map((f) => [f.id, f]));

  const deterministic: ClaimCheck[] = [
    ...checkEmploymentDatesAndTitles(params.tailoredResume, params.baseResume),
    ...checkSkillsAgainstSource(params.tailoredResume, params.resumeText),
    ...checkNumericMetrics(params.coverLetter, params.resumeText),
    ...checkNumericMetrics(params.tailoredResume.experience.flatMap((e) => e.bullets).join(" "), params.resumeText),
    ...checkFactReferences(params.answers, facts),
    ...checkStaleProfileVersion(params.profileVersionId, candidateProfile?.currentVersionId ?? null),
  ];

  let secondary: ClaimCheck[] = [];
  if (params.runSecondaryReview) {
    const evidenceDigest = factRows.map((f) => `- [${f.id}] ${f.claim}`).join("\n").slice(0, 8000);
    const content = `COVER LETTER:\n${params.coverLetter}\n\nRESUME BULLETS:\n${params.tailoredResume.experience.flatMap((e) => e.bullets).join("\n")}`;
    secondary = await secondaryLlmReview({ ownerId: params.ownerId, applicationId: params.applicationId, content, evidenceDigest });
  }

  const checks = [...deterministic, ...secondary];
  return { status: checks.length ? worstOf(checks) : "VERIFIED", checks };
}

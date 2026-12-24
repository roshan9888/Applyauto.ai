import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import type { Profile, ResumeData } from "../types";
import { ensureCurrentProfileVersion } from "../repo/profile";
import { analyzeJob, type JobAnalysisResult } from "./jobAnalysis";
import { getEmbedder, cosineSimilarity } from "./embeddings";
import { aiConfig } from "./config";
import { matchSkills } from "./skills";
import { retrieveEvidenceForRequirements, type EvidenceItem } from "./retrieval";
import type { Job } from "../types";

/**
 * Configurable weights (Phase 4 item 3's suggested defaults), overridable
 * via MATCH_WEIGHT_* env vars so tuning never needs a code change. They are
 * re-normalized to sum to 1 in case of partial overrides.
 */
export function matchWeights() {
  const raw = {
    requiredSkills: Number(process.env.MATCH_WEIGHT_REQUIRED_SKILLS ?? 0.3),
    experience: Number(process.env.MATCH_WEIGHT_EXPERIENCE ?? 0.25),
    titleRelevance: Number(process.env.MATCH_WEIGHT_TITLE ?? 0.15),
    education: Number(process.env.MATCH_WEIGHT_EDUCATION ?? 0.1),
    projectRelevance: Number(process.env.MATCH_WEIGHT_PROJECTS ?? 0.1),
    location: Number(process.env.MATCH_WEIGHT_LOCATION ?? 0.1),
  };
  const sum = Object.values(raw).reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v / sum])) as Record<keyof typeof raw, number>;
}

export type MatchComponent = { key: string; label: string; score: number; weight: number; detail: string };
export type MatchEngineResult = {
  score: number;
  confidence: "low" | "medium" | "high";
  components: MatchComponent[];
  matchedRequirements: string[];
  missingRequirements: string[];
  transferableSkills: string[];
  experienceGaps: string[];
  eligibilityConcerns: string[];
  eligibilityStatus: "clear" | "needs_confirmation" | "blocked";
  evidence: { requirement: string; items: EvidenceItem[] }[];
  explanation: string;
};

function parseYears(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function jaccard(a: string, b: string): number {
  const toSet = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean));
  const sa = toSet(a);
  const sb = toSet(b);
  if (!sa.size || !sb.size) return 0;
  let intersection = 0;
  for (const t of sa) if (sb.has(t)) intersection++;
  return intersection / (sa.size + sb.size - intersection);
}

/**
 * Deterministic, reproducible compatibility score (Phase 4 item 3) —
 * "Do not allow an LLM to arbitrarily assign the final score." Every
 * component below is computed from facts already extracted by
 * JobAnalysisAgent + retrieved evidence, combined with fixed, auditable
 * arithmetic. Mandatory eligibility is evaluated separately and never
 * folded into `score`.
 */
export async function computeMatch(params: {
  analysis: JobAnalysisResult;
  profile: Profile;
  evidenceByRequirement: Map<string, EvidenceItem[]>;
}): Promise<MatchEngineResult> {
  const { analysis, profile } = params;
  const weights = matchWeights();
  const resume = profile.resume!;
  const candidateSkills = resume.skills.flatMap((g) => g.items);

  // 1. Required skills — exact/alias matching (lib/ai/skills.ts), never an LLM judgment call.
  const requiredSkillTexts = analysis.requiredSkills.map((s) => s.text);
  const { matched: matchedSkills, missing: missingSkills, unmatchedCandidateSkills } = matchSkills(requiredSkillTexts, candidateSkills);
  const requiredSkillsScore = requiredSkillTexts.length ? matchedSkills.length / requiredSkillTexts.length : 1;

  // 2. Experience — stated years vs. the posting's stated minimum. Unstated on either side never penalizes.
  const candidateYears = parseYears(profile.preferences.yearsOfExperience) ?? estimateYearsFromHistory(resume.experience);
  let experienceScore = 1;
  let experienceDetail = "No minimum experience stated in the posting.";
  const experienceGaps: string[] = [];
  if (analysis.minimumExperienceYears > 0) {
    if (candidateYears === null) {
      experienceScore = 0.6;
      experienceDetail = `Posting requires ${analysis.minimumExperienceYears}+ years; candidate years of experience not stated.`;
    } else if (candidateYears >= analysis.minimumExperienceYears) {
      experienceScore = 1;
      experienceDetail = `Candidate has ~${candidateYears} years; posting requires ${analysis.minimumExperienceYears}+.`;
    } else {
      experienceScore = Math.max(0, candidateYears / analysis.minimumExperienceYears);
      experienceDetail = `Candidate has ~${candidateYears} years; posting requires ${analysis.minimumExperienceYears}+.`;
      experienceGaps.push(`Posting wants ${analysis.minimumExperienceYears}+ years; candidate shows ~${candidateYears}.`);
    }
  }

  // 3. Job-title relevance — lexical overlap between the candidate's most recent title/headline and the posting's title.
  const recentTitle = resume.experience[0]?.title || resume.headline || "";
  const titleRelevanceScore = analysis.jobTitle ? jaccard(recentTitle, analysis.jobTitle) : 0.5;

  // 4. Education — requirement text matched against the candidate's degree/field strings.
  const educationTexts = resume.education.map((e) => `${e.degree} ${e.field}`);
  let educationScore = 1;
  const missingEducation: string[] = [];
  if (analysis.educationRequirements.length) {
    const hits = analysis.educationRequirements.filter((req) => educationTexts.some((e) => jaccard(e, req.text) > 0.2));
    educationScore = hits.length / analysis.educationRequirements.length;
    for (const req of analysis.educationRequirements) if (!educationTexts.some((e) => jaccard(e, req.text) > 0.2)) missingEducation.push(req.text);
  }

  // 5. Project relevance — embedding similarity between the posting's responsibilities and the candidate's project bullets.
  const embedder = getEmbedder(aiConfig.provider("matching"));
  const responsibilityText = analysis.responsibilities.join(". ") || analysis.jobTitle;
  const projectText = resume.projects.map((p) => `${p.name}: ${p.bullets.join(" ")}`).join(" ") || resume.summary;
  let projectRelevanceScore = 0.5;
  if (responsibilityText && projectText) {
    const [a, b] = await embedder.embed([responsibilityText, projectText]);
    projectRelevanceScore = Math.max(0, cosineSimilarity(a, b));
  }

  // 6. Location compatibility.
  let locationScore = 1;
  let locationDetail = "Remote or unspecified — not penalized.";
  if (analysis.workMode === "hybrid" || analysis.workMode === "onsite") {
    const willing = /yes|true/i.test(profile.preferences.willingToRelocate);
    const sameArea = analysis.location && resume.contact.location ? jaccard(analysis.location, resume.contact.location) > 0.2 : false;
    locationScore = willing || sameArea ? 1 : 0.5;
    locationDetail = willing
      ? "Candidate indicated willingness to relocate."
      : sameArea
        ? `Candidate location overlaps with posting location "${analysis.location}".`
        : `Posting is ${analysis.workMode} in "${analysis.location}" and no location match/relocation signal was found.`;
  }

  const components: MatchComponent[] = [
    { key: "requiredSkills", label: "Required skills", score: requiredSkillsScore, weight: weights.requiredSkills, detail: `${matchedSkills.length}/${requiredSkillTexts.length || 0} required skills matched.` },
    { key: "experience", label: "Experience", score: experienceScore, weight: weights.experience, detail: experienceDetail },
    { key: "titleRelevance", label: "Job title relevance", score: titleRelevanceScore, weight: weights.titleRelevance, detail: `"${recentTitle || "—"}" vs. "${analysis.jobTitle || "—"}".` },
    { key: "education", label: "Education", score: educationScore, weight: weights.education, detail: analysis.educationRequirements.length ? `${analysis.educationRequirements.length - missingEducation.length}/${analysis.educationRequirements.length} education requirements evidenced.` : "No education requirement stated." },
    { key: "projectRelevance", label: "Project relevance", score: projectRelevanceScore, weight: weights.projectRelevance, detail: "Embedding similarity between responsibilities and project experience." },
    { key: "location", label: "Location compatibility", score: locationScore, weight: weights.location, detail: locationDetail },
  ];
  const rawScore = components.reduce((sum, c) => sum + c.score * c.weight, 0);
  const score = Math.round(Math.max(0, Math.min(1, rawScore)) * 100);

  // Mandatory eligibility — kept separate from `score` entirely, per spec.
  const eligibilityConcerns: string[] = [];
  for (const req of analysis.mandatoryQualifications) {
    const evidenced = (params.evidenceByRequirement.get(req.text) ?? []).some((e) => e.relevanceScore > 0.35);
    if (!evidenced) eligibilityConcerns.push(`Not evidenced: ${req.text}`);
  }
  for (const req of analysis.workAuthorizationRequirements) {
    if (!profile.preferences.workAuthorization) eligibilityConcerns.push(`Posting states: "${req}" — candidate's work authorization is not on file.`);
  }
  // "blocked" is reserved for a candidate-confirmed disqualification (not
  // determined here, since nothing in this function actively asks the
  // candidate anything) — this engine only ever produces "clear" or
  // "needs_confirmation".
  const eligibilityStatus: MatchEngineResult["eligibilityStatus"] = eligibilityConcerns.length === 0 ? "clear" : "needs_confirmation";

  // Confidence reflects how much the posting actually stated, not the score itself.
  const statedSignals = [
    requiredSkillTexts.length > 0,
    analysis.minimumExperienceYears > 0,
    analysis.educationRequirements.length > 0,
    analysis.responsibilities.length > 0,
    analysis.workMode !== "unspecified",
  ].filter(Boolean).length;
  const confidence: MatchEngineResult["confidence"] = statedSignals >= 4 ? "high" : statedSignals >= 2 ? "medium" : "low";

  const missingRequirements = [...missingSkills, ...missingEducation, ...analysis.mandatoryQualifications.filter((q) => eligibilityConcerns.some((c) => c.includes(q.text))).map((q) => q.text)];

  const explanation = `${score}/100 — ` + components.map((c) => `${c.label} ${Math.round(c.score * 100)}%`).join(", ") + (eligibilityConcerns.length ? `. Eligibility needs confirmation: ${eligibilityConcerns.length} item(s).` : ". No eligibility concerns detected.");

  return {
    score,
    confidence,
    components,
    matchedRequirements: matchedSkills.map((m) => m.requirement),
    missingRequirements,
    transferableSkills: unmatchedCandidateSkills,
    experienceGaps,
    eligibilityConcerns,
    eligibilityStatus,
    evidence: [...params.evidenceByRequirement.entries()].map(([requirement, items]) => ({ requirement, items })),
    explanation,
  };
}

function estimateYearsFromHistory(experience: ResumeData["experience"]): number | null {
  if (!experience.length) return null;
  let totalMonths = 0;
  for (const job of experience) {
    const start = Date.parse(job.start.length === 4 ? `${job.start}-01-01` : job.start);
    const end = /present/i.test(job.end) || !job.end ? Date.now() : Date.parse(job.end.length === 4 ? `${job.end}-01-01` : job.end);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;
    totalMonths += (end - start) / (1000 * 60 * 60 * 24 * 30);
  }
  return totalMonths > 0 ? Math.round(totalMonths / 12) : null;
}

/**
 * End-to-end: analyze the job (cached), snapshot/reuse the candidate's
 * current ProfileVersion, retrieve evidence per requirement, compute the
 * deterministic score, and persist a MatchResult row for this application
 * (overwriting any previous one — the Application's audit trail, not this
 * row, is the history).
 */
export async function analyzeJobMatch(job: Job, profile: Profile, params: { ownerId: string; applicationId: string }): Promise<MatchEngineResult & { profileVersionId: string }> {
  const analysis = await analyzeJob(job, { ownerId: params.ownerId, applicationId: params.applicationId });
  const profileVersion = await ensureCurrentProfileVersion(params.ownerId);

  const requirementTexts = [
    ...analysis.requiredSkills.map((r) => r.text),
    ...analysis.mandatoryQualifications.map((r) => r.text),
    ...analysis.educationRequirements.map((r) => r.text),
  ];
  const evidenceByRequirement = await retrieveEvidenceForRequirements({
    ownerId: params.ownerId,
    profileVersionId: profileVersion.id,
    requirements: requirementTexts,
  });

  const result = await computeMatch({ analysis, profile, evidenceByRequirement });

  await prisma.matchResult.upsert({
    where: { applicationId: params.applicationId },
    create: {
      applicationId: params.applicationId,
      profileVersionId: profileVersion.id,
      jobAnalysisId: job.id,
      score: result.score,
      confidence: result.confidence,
      result: result as unknown as Prisma.InputJsonValue,
    },
    update: {
      profileVersionId: profileVersion.id,
      jobAnalysisId: job.id,
      score: result.score,
      confidence: result.confidence,
      result: result as unknown as Prisma.InputJsonValue,
    },
  });

  return { ...result, profileVersionId: profileVersion.id };
}

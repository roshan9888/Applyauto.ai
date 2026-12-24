import { createHash } from "crypto";
import { promises as fs } from "fs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { UserFacingError } from "../ai";
import { getProfile, resumeFilePath } from "../store";
import { tailorForJob } from "../resume/service";
import type { Job } from "../types";
import { analyzeJob } from "./jobAnalysis";
import { ensureCurrentProfileVersion } from "../repo/profile";
import { retrieveEvidenceForRequirements } from "./retrieval";
import { validateDraft, type ValidationReport } from "./validate";

/**
 * Wraps the existing, already-guardrailed lib/resume/service.ts tailorForJob
 * (unchanged — same PDF rendering, same code-level fact restoration) with
 * Phase 4's evidence/validation layer: job analysis, evidence retrieval
 * against the candidate's current ProfileVersion, an independent factual
 * validation pass, and a persisted Draft/Document/DraftFact history row so
 * the generated content has an auditable trail tied to the application.
 */
export async function tailorForJobWithEvidence(job: Job, params: { ownerId: string; applicationId: string; runSecondaryReview?: boolean }) {
  const profile = await getProfile();
  if (!profile.resume) throw new UserFacingError("Upload your resume first.");
  if (!job.description) throw new UserFacingError("This job has no description to tailor against.");

  const analysis = await analyzeJob(job, { ownerId: params.ownerId, applicationId: params.applicationId });
  const profileVersion = await ensureCurrentProfileVersion(params.ownerId);

  const { version, gaps, resume } = await tailorForJob(job, { applicationId: params.applicationId });

  const requirementTexts = [...analysis.requiredSkills.map((r) => r.text), ...analysis.preferredSkills.map((r) => r.text)];
  const evidenceByRequirement = await retrieveEvidenceForRequirements({
    ownerId: params.ownerId,
    profileVersionId: profileVersion.id,
    requirements: requirementTexts,
    limitPerRequirement: 2,
  });
  const citedFactIds = new Set<string>();
  for (const items of evidenceByRequirement.values()) for (const item of items) citedFactIds.add(item.factId);

  const validation = await validateDraft({
    ownerId: params.ownerId,
    applicationId: params.applicationId,
    profileVersionId: profileVersion.id,
    tailoredResume: resume,
    baseResume: profile.resume,
    resumeText: profile.resumeText,
    coverLetter: version.coverLetter ?? "",
    answers: [],
    runSecondaryReview: params.runSecondaryReview ?? false,
  });

  const draft = await persistDraft({
    applicationId: params.applicationId,
    profileVersionId: profileVersion.id,
    resumeVersionId: version.id,
    matchRef: { jobAnalysisJobId: job.id },
    validation,
    factIds: [...citedFactIds],
  });

  return { version, gaps, resume, validation, draftId: draft.id };
}

async function persistDraft(params: {
  applicationId: string;
  profileVersionId: string;
  resumeVersionId: string;
  matchRef: Prisma.InputJsonValue;
  validation: ValidationReport;
  factIds: string[];
}) {
  const resumeVersionRow = await prisma.resumeVersion.findUniqueOrThrow({ where: { id: params.resumeVersionId } });
  const last = await prisma.draft.findFirst({ where: { applicationId: params.applicationId }, orderBy: { revision: "desc" }, select: { revision: true } });
  const revision = (last?.revision ?? 0) + 1;
  const coverLetterDigest = resumeVersionRow.coverLetterFile
    ? createHash("sha256").update(await fs.readFile(resumeFilePath(resumeVersionRow.coverLetterFile)).catch(() => Buffer.alloc(0))).digest("hex")
    : null;

  return prisma.draft.create({
    data: {
      applicationId: params.applicationId,
      revision,
      profileVersionId: params.profileVersionId,
      resumeVersionId: params.resumeVersionId,
      matchRef: params.matchRef,
      validationStatus: params.validation.status,
      validationReport: params.validation as unknown as Prisma.InputJsonValue,
      facts: params.factIds.length ? { create: params.factIds.map((factId) => ({ factId })) } : undefined,
      documents: {
        create: [
          { kind: "resume", objectRef: resumeVersionRow.fileName, contentDigest: resumeVersionRow.contentDigest, mimeType: resumeVersionRow.mimeType },
          ...(resumeVersionRow.coverLetterFile && coverLetterDigest
            ? [{ kind: "cover_letter" as const, objectRef: resumeVersionRow.coverLetterFile, contentDigest: coverLetterDigest, mimeType: "application/pdf" }]
            : []),
        ],
      },
    },
  });
}

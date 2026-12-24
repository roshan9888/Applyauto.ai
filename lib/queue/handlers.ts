import type { Job as BullJob } from "bullmq";
import { prisma } from "../db";
import { fetchAtsJob, importJobFromUrl } from "../jobs/ats";
import { processImportRow, type ImportRowInput } from "../jobs/ingest";
import { tailorForJob } from "../resume/service";
import { extractResumeText, structureResume } from "../resume/parse";
import { getJob, getProfile, resumeFilePath, saveJobs, saveProfile } from "../store";
import type { Job as PostingJob } from "../types";
import { promises as fs } from "fs";
import { runAiPipeline } from "../ai/orchestrator";
import { runBrowserInspectionPipeline } from "../browser/orchestrator";

// Each handler is real, working code that calls the same library functions
// the synchronous UI paths use — not a stub. See docs/PHASE_3_REPORT.md for
// which of these are wired into the live product flow in Phase 3 versus
// available as tested, standalone infrastructure for a later phase to call.

export type JobIngestionPayload = { row: ImportRowInput; requestId: string; ownerId: string };
export async function handleJobIngestion(data: JobIngestionPayload, job: BullJob) {
  await job.updateProgress(10);
  const seen = new Map<string, string>();
  const result = await processImportRow(data.row, data.requestId, data.ownerId, seen);
  await job.updateProgress(100);
  return result;
}

export type JobExtractionPayload = { jobId: string; applicationId?: string };
export async function handleJobExtraction(data: JobExtractionPayload, job: BullJob) {
  await job.updateProgress(10);
  const existing = await prisma.job.findUniqueOrThrow({ where: { id: data.jobId } });
  const posting: PostingJob = {
    id: existing.id,
    source: existing.source,
    provider: existing.provider,
    tenant: existing.tenant ?? undefined,
    externalId: existing.externalId,
    title: existing.title,
    company: existing.company,
    location: existing.location,
    url: existing.canonicalUrl,
    applyUrl: existing.applyUrl,
    description: existing.description ?? undefined,
    fetchedAt: existing.fetchedAt.toISOString(),
  };
  await job.updateProgress(40);
  const refreshed = existing.source === "web" ? await importJobFromUrl(existing.canonicalUrl) : await fetchAtsJob(existing.canonicalUrl);
  if (!refreshed) return { refreshed: false };
  await saveJobs([{ ...posting, ...refreshed, id: existing.id }]);
  await job.updateProgress(100);
  return { refreshed: true };
}

export type ResumeParsingPayload = { resumeVersionId: string };
export async function handleResumeParsing(data: ResumeParsingPayload, job: BullJob) {
  await job.updateProgress(10);
  const version = await prisma.resumeVersion.findUniqueOrThrow({ where: { id: data.resumeVersionId } });
  const buffer = await fs.readFile(resumeFilePath(version.fileName));
  await job.updateProgress(40);
  const text = await extractResumeText(buffer, version.fileName);
  const structured = await structureResume(text);
  await job.updateProgress(80);
  const profile = await getProfile();
  if (profile.originalResumeId === version.id) {
    profile.resume = structured;
    profile.resumeText = text;
    await saveProfile(profile);
  }
  await job.updateProgress(100);
  return { parsed: true };
}

export type DocumentPreparationPayload = { jobId: string };
export async function handleDocumentPreparation(data: DocumentPreparationPayload, job: BullJob) {
  await job.updateProgress(10);
  const posting = await getJob(data.jobId);
  if (!posting) throw new Error(`Job ${data.jobId} not found — cannot prepare documents.`);
  await job.updateProgress(40);
  const result = await tailorForJob(posting);
  await job.updateProgress(100);
  return { resumeVersionId: result.version.id };
}

export type AiPipelinePayload = { applicationId: string; ownerId: string };
export async function handleAiPipeline(data: AiPipelinePayload, job: BullJob) {
  await job.updateProgress(10);
  const result = await runAiPipeline({ applicationId: data.applicationId, ownerId: data.ownerId });
  await job.updateProgress(100);
  return result;
}

export type BrowserAutomationPayload = { applicationId: string; ownerId: string };
export async function handleBrowserAutomation(data: BrowserAutomationPayload, job: BullJob) {
  await job.updateProgress(10);
  const result = await runBrowserInspectionPipeline({ applicationId: data.applicationId, ownerId: data.ownerId });
  await job.updateProgress(100);
  return result;
}

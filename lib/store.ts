import { createHash } from "crypto";
import { promises as fs } from "fs";
import type { Prisma } from "@prisma/client";
import { dataPath } from "./config";
import { prisma } from "./db";
import { getCurrentOwnerId } from "./owner";
import type {
  ApplicationRun,
  ImportRow,
  Job,
  Preferences,
  Profile,
  ResumeData,
  ResumeVersion,
  RunEvent,
  SavedAnswer,
} from "./types";

// Phase 3: this module keeps its Phase 1/2 call-site contract (every
// function name, argument and return type below is unchanged) but is now
// backed by PostgreSQL via Prisma instead of JSON files under data/. See
// docs/DATABASE_DESIGN.md and docs/PHASE_3_REPORT.md for the schema this
// replaces lib/store.ts's old file-backed implementation with.

export const emptyPreferences: Preferences = {
  workAuthorization: "",
  requiresSponsorship: "",
  noticePeriod: "",
  currentCompensation: "",
  expectedCompensation: "",
  willingToRelocate: "",
  yearsOfExperience: "",
  pronouns: "",
  demographics: "Decline to self-identify",
  extraNotes: "",
};

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export async function getProfile(): Promise<Profile> {
  const ownerId = await getCurrentOwnerId();
  const row = await prisma.candidateProfile.findUniqueOrThrow({ where: { ownerId } });
  return {
    resume: (row.resume as unknown as ResumeData | null) ?? null,
    resumeText: row.resumeText,
    originalResumeId: row.originalResumeId,
    baseResumeId: row.baseResumeId,
    preferences: { ...emptyPreferences, ...((row.preferences as unknown as Partial<Preferences>) ?? {}) },
    answers: (row.answers as unknown as SavedAnswer[]) ?? [],
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function saveProfile(profile: Profile): Promise<Profile> {
  const ownerId = await getCurrentOwnerId();
  const updated = await prisma.candidateProfile.update({
    where: { ownerId },
    data: {
      resume: (profile.resume ?? undefined) as Prisma.InputJsonValue | undefined,
      resumeText: profile.resumeText,
      originalResumeId: profile.originalResumeId,
      baseResumeId: profile.baseResumeId,
      preferences: profile.preferences as unknown as Prisma.InputJsonValue,
      answers: profile.answers as unknown as Prisma.InputJsonValue,
    },
  });
  return { ...profile, updatedAt: updated.updatedAt.toISOString() };
}

// ---------------------------------------------------------------------------
// Resume versions
// ---------------------------------------------------------------------------

type ResumeVersionRow = Awaited<ReturnType<typeof prisma.resumeVersion.findFirstOrThrow>> & {
  changes?: { section: string; change: string; reason: string }[];
};

function mapResumeVersion(row: ResumeVersionRow): ResumeVersion {
  return {
    id: row.id,
    kind: row.kind,
    jobId: row.jobId ?? undefined,
    label: row.label,
    fileName: row.fileName,
    mimeType: row.mimeType,
    createdAt: row.createdAt.toISOString(),
    changes: row.changes?.map((c) => ({ section: c.section, change: c.change, reason: c.reason })),
    coverLetter: row.coverLetter ?? undefined,
    coverLetterFile: row.coverLetterFile ?? undefined,
  };
}

export async function listResumeVersions(): Promise<ResumeVersion[]> {
  const ownerId = await getCurrentOwnerId();
  const rows = await prisma.resumeVersion.findMany({
    where: { ownerId },
    include: { changes: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(mapResumeVersion);
}

export async function getResumeVersion(id: string): Promise<ResumeVersion | undefined> {
  if (!id) return undefined;
  const ownerId = await getCurrentOwnerId();
  const row = await prisma.resumeVersion.findFirst({ where: { id, ownerId }, include: { changes: true } });
  return row ? mapResumeVersion(row) : undefined;
}

export async function addResumeVersion(version: ResumeVersion): Promise<ResumeVersion> {
  const ownerId = await getCurrentOwnerId();
  const bytes = await fs.readFile(resumeFilePath(version.fileName)).catch(() => Buffer.alloc(0));
  const contentDigest = createHash("sha256").update(bytes).digest("hex");
  const row = await prisma.resumeVersion.upsert({
    where: { id: version.id },
    create: {
      id: version.id,
      ownerId,
      kind: version.kind,
      jobId: version.jobId ?? null,
      label: version.label,
      fileName: version.fileName,
      mimeType: version.mimeType,
      contentDigest,
      coverLetter: version.coverLetter ?? null,
      coverLetterFile: version.coverLetterFile ?? null,
      createdAt: new Date(version.createdAt),
      changes: version.changes?.length
        ? { create: version.changes.map((c) => ({ section: c.section, change: c.change, reason: c.reason })) }
        : undefined,
    },
    update: {
      label: version.label,
      fileName: version.fileName,
      mimeType: version.mimeType,
      contentDigest,
      coverLetter: version.coverLetter ?? null,
      coverLetterFile: version.coverLetterFile ?? null,
    },
    include: { changes: true },
  });
  return mapResumeVersion(row);
}

export const resumeFilePath = (fileName: string) => dataPath("resumes", fileName);

// ---------------------------------------------------------------------------
// Jobs (postings) — every row enters only through lib/jobs/ingest.ts.
// ---------------------------------------------------------------------------

type JobRow = Awaited<ReturnType<typeof prisma.job.findFirstOrThrow>>;

export function mapJob(row: JobRow): Job {
  return {
    id: row.id,
    source: row.source,
    provider: row.provider,
    tenant: row.tenant ?? undefined,
    externalId: row.externalId,
    title: row.title,
    company: row.company,
    location: row.location,
    url: row.canonicalUrl,
    applyUrl: row.applyUrl,
    postedAt: row.postedAt?.toISOString(),
    description: row.description ?? undefined,
    employmentType: row.employmentType ?? undefined,
    seniority: row.seniority ?? undefined,
    applyNote: row.applyNote ?? undefined,
    quickFit: row.quickFit ?? undefined,
    quickFitReason: row.quickFitReason ?? undefined,
    fetchedAt: row.fetchedAt.toISOString(),
  };
}

export function jobCreateData(ownerId: string, job: Job): Prisma.JobUncheckedCreateInput {
  return {
    id: job.id,
    ownerId,
    source: job.source,
    provider: job.provider ?? job.source,
    tenant: job.tenant ?? null,
    externalId: job.externalId ?? job.id,
    canonicalUrl: job.url,
    applyUrl: job.applyUrl,
    title: job.title,
    company: job.company,
    location: job.location,
    postedAt: job.postedAt ? new Date(job.postedAt) : null,
    description: job.description ?? null,
    descriptionDigest: job.description ? createHash("sha256").update(job.description).digest("hex") : null,
    employmentType: job.employmentType ?? null,
    seniority: job.seniority ?? null,
    applyNote: job.applyNote ?? null,
    quickFit: job.quickFit ?? null,
    quickFitReason: job.quickFitReason ?? null,
    fetchedAt: new Date(job.fetchedAt),
  };
}

export async function getJobs(): Promise<Record<string, Job>> {
  const ownerId = await getCurrentOwnerId();
  const rows = await prisma.job.findMany({ where: { ownerId } });
  return Object.fromEntries(rows.map((r) => [r.id, mapJob(r)]));
}

export async function getJob(id: string): Promise<Job | undefined> {
  const ownerId = await getCurrentOwnerId();
  const row = await prisma.job.findFirst({ where: { id, ownerId } });
  return row ? mapJob(row) : undefined;
}

/** General-purpose upsert — used to enrich an already-known job (lib/jobs/details.ts). Never creates a new posting identity; see lib/jobs/ingest.ts's createJob for that. */
export async function saveJobs(jobs: Job[]): Promise<Job[]> {
  const ownerId = await getCurrentOwnerId();
  const saved: Job[] = [];
  for (const job of jobs) {
    const data = jobCreateData(ownerId, job);
    const row = await prisma.job.upsert({ where: { id: job.id }, create: data, update: data });
    saved.push(mapJob(row));
  }
  return saved;
}

// ---------------------------------------------------------------------------
// Import ledger
// ---------------------------------------------------------------------------

type ImportRowRow = Awaited<ReturnType<typeof prisma.importRow.findFirstOrThrow>>;

function mapImportRow(row: ImportRowRow): ImportRow {
  return {
    id: row.id,
    requestId: row.requestId,
    rowNo: row.rowNo,
    source: row.source,
    originalUrl: row.originalUrl,
    decision: row.decision,
    reason: row.reason ?? undefined,
    jobId: row.jobId ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listImportRows(): Promise<ImportRow[]> {
  const ownerId = await getCurrentOwnerId();
  const rows = await prisma.importRow.findMany({ where: { ownerId }, orderBy: { createdAt: "desc" } });
  return rows.map(mapImportRow);
}

/** Append-only — never updates or deletes an existing row. */
export async function appendImportRows(rows: ImportRow[]): Promise<ImportRow[]> {
  const ownerId = await getCurrentOwnerId();
  if (!rows.length) return rows;
  await prisma.importRow.createMany({
    data: rows.map((r) => ({
      id: r.id,
      ownerId,
      requestId: r.requestId,
      rowNo: r.rowNo,
      source: r.source,
      originalUrl: r.originalUrl,
      decision: r.decision,
      reason: r.reason ?? null,
      jobId: r.jobId ?? null,
      createdAt: new Date(r.createdAt),
    })),
  });
  return rows;
}

// ---------------------------------------------------------------------------
// Application runs (the browser-agent session) — now AgentRun+RunEvent rows,
// one AgentRun per Application. The in-memory runner (lib/agent/runner.ts)
// still works with the flat ApplicationRun shape; this layer translates.
// ---------------------------------------------------------------------------

type AgentRunRow = Awaited<ReturnType<typeof prisma.agentRun.findFirstOrThrow>> & {
  application: { jobId: string; job: { title: string; company: string; location: string; canonicalUrl: string; source: string } };
  events: { sequence: number; at: Date; kind: string; label: string; detail: string | null }[];
};

function mapAgentRun(row: AgentRunRow): ApplicationRun {
  return {
    id: row.id,
    jobId: row.application.jobId,
    job: {
      title: row.application.job.title,
      company: row.application.job.company,
      location: row.application.job.location,
      url: row.application.job.canonicalUrl,
      source: row.application.job.source as Job["source"],
    },
    resumeVersionId: row.resumeVersionId ?? "",
    status: row.status,
    pending: row.pending as unknown as ApplicationRun["pending"],
    currentUrl: row.currentUrl,
    steps: row.steps,
    events: row.events
      .sort((a, b) => a.sequence - b.sequence)
      .map((e) => ({ at: e.at.toISOString(), kind: e.kind as RunEvent["kind"], label: e.label, detail: e.detail ?? undefined })),
    outcome: row.outcome ?? undefined,
    usage: { inputTokens: row.usageInputTokens, outputTokens: row.usageOutputTokens, modelCalls: row.usageModelCalls },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const AGENT_RUN_INCLUDE = {
  application: { select: { jobId: true, job: { select: { title: true, company: true, location: true, canonicalUrl: true, source: true } } } },
  events: true,
} satisfies Prisma.AgentRunInclude;

export async function listRuns(): Promise<ApplicationRun[]> {
  const ownerId = await getCurrentOwnerId();
  const rows = await prisma.agentRun.findMany({
    where: { application: { ownerId } },
    include: AGENT_RUN_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
  return rows.map(mapAgentRun);
}

// Serializes writes per run so fire-and-forget persist() calls from the agent
// loop (lib/agent/runner.ts) never interleave — the same idiom the old
// per-file write queue used, just keyed by agentRunId instead of a path.
const runWriteQueues = new Map<string, Promise<unknown>>();

export function saveRun(run: ApplicationRun): Promise<ApplicationRun> {
  const prev = runWriteQueues.get(run.id) ?? Promise.resolve();
  const next = prev.then(() => persistRun(run));
  runWriteQueues.set(
    run.id,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

async function persistRun(run: ApplicationRun): Promise<ApplicationRun> {
  const ownerId = await getCurrentOwnerId();
  const existingCount = await prisma.runEvent.count({ where: { agentRunId: run.id } });
  const newEvents = run.events.slice(existingCount);

  await prisma.agentRun.upsert({
    where: { id: run.id },
    create: {
      id: run.id,
      applicationId: await applicationIdForJob(ownerId, run.jobId),
      resumeVersionId: run.resumeVersionId || null,
      status: run.status,
      pending: (run.pending ?? undefined) as Prisma.InputJsonValue | undefined,
      currentUrl: run.currentUrl,
      steps: run.steps,
      outcome: run.outcome ?? null,
      usageInputTokens: run.usage.inputTokens,
      usageOutputTokens: run.usage.outputTokens,
      usageModelCalls: run.usage.modelCalls,
      createdAt: new Date(run.createdAt),
      events: newEvents.length
        ? {
            create: newEvents.map((e, i) => ({
              sequence: existingCount + i,
              at: new Date(e.at),
              kind: e.kind,
              label: e.label,
              detail: e.detail ?? null,
            })),
          }
        : undefined,
    },
    update: {
      status: run.status,
      pending: (run.pending ?? undefined) as Prisma.InputJsonValue | undefined,
      currentUrl: run.currentUrl,
      steps: run.steps,
      outcome: run.outcome ?? null,
      usageInputTokens: run.usage.inputTokens,
      usageOutputTokens: run.usage.outputTokens,
      usageModelCalls: run.usage.modelCalls,
      events: newEvents.length
        ? {
            create: newEvents.map((e, i) => ({
              sequence: existingCount + i,
              at: new Date(e.at),
              kind: e.kind,
              label: e.label,
              detail: e.detail ?? null,
            })),
          }
        : undefined,
    },
  });
  return run;
}

async function applicationIdForJob(ownerId: string, jobId: string): Promise<string> {
  const application = await prisma.application.findUnique({ where: { ownerId_jobId: { ownerId, jobId } } });
  if (!application) throw new Error(`No application exists for job ${jobId} — a Job must be accepted through the import pipeline before an agent run can start.`);
  return application.id;
}

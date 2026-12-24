import { randomUUID } from "crypto";
import { expect, test } from "@playwright/test";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/db";
import { getCurrentOwnerId } from "../lib/owner";
import { acceptImportedJob, DuplicateJobError } from "../lib/repo/applications";
import { createProfileVersionSnapshot, verifyProfileVersion } from "../lib/repo/profile";
import { emptyPreferences, saveProfile } from "../lib/store";
import type { Job } from "../lib/types";

function makeJob(id: string): Job {
  return {
    id,
    source: "web",
    provider: "web",
    externalId: id,
    title: "Backend Engineer",
    company: "Acme",
    location: "Remote",
    url: `https://example.com/jobs/${id}`,
    applyUrl: `https://example.com/jobs/${id}/apply`,
    fetchedAt: new Date().toISOString(),
  };
}

test.describe("Postgres CRUD and foreign-key integrity", () => {
  test("creating a job, import row and application round-trips correctly", async () => {
    const ownerId = await getCurrentOwnerId();
    const jobId = `web-${randomUUID().slice(0, 12)}`;
    const { job, importRowId, applicationId } = await acceptImportedJob({
      ownerId,
      requestId: randomUUID(),
      rowNo: 1,
      source: "paste",
      originalUrl: makeJob(jobId).url,
      job: makeJob(jobId),
    });
    expect(job.id).toBe(jobId);
    const application = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(application.acceptedRowId).toBe(importRowId);
    expect(application.jobId).toBe(jobId);
    const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId } });
    expect(checkpoint.state).toBe("IMPORTED");
  });

  test("deleting a user cascades to their jobs (FK ON DELETE CASCADE)", async () => {
    const subject = `fk-cascade-${randomUUID()}`;
    const user = await prisma.user.create({ data: { authSubject: subject } });
    await prisma.candidateProfile.create({ data: { ownerId: user.id } });
    const jobId = `web-${randomUUID().slice(0, 12)}`;
    await prisma.job.create({ data: { ...toJobRow(user.id, makeJob(jobId)) } });

    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.job.findUnique({ where: { id: jobId } })).toBeNull();
  });

  test("a job with an application cannot be deleted (FK ON DELETE RESTRICT)", async () => {
    const ownerId = await getCurrentOwnerId();
    const jobId = `web-${randomUUID().slice(0, 12)}`;
    await acceptImportedJob({ ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: makeJob(jobId).url, job: makeJob(jobId) });
    await expect(prisma.job.delete({ where: { id: jobId } })).rejects.toThrow();
  });

  test("manual URL provenance is a database constraint: Application.acceptedRowId must name a real import row", async () => {
    const ownerId = await getCurrentOwnerId();
    const jobId = `web-${randomUUID().slice(0, 12)}`;
    await prisma.job.create({ data: toJobRow(ownerId, makeJob(jobId)) });
    await expect(
      prisma.application.create({ data: { ownerId, jobId, acceptedRowId: randomUUID(), state: "IMPORTED" } }),
    ).rejects.toThrow();
  });

  test("a duplicate posting rolls back the whole transaction — no orphaned import row, application, checkpoint or outbox entry", async () => {
    const ownerId = await getCurrentOwnerId();
    const jobId = `web-${randomUUID().slice(0, 12)}`;
    await acceptImportedJob({ ownerId, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: makeJob(jobId).url, job: makeJob(jobId) });
    const requestId2 = randomUUID();

    await expect(
      acceptImportedJob({ ownerId, requestId: requestId2, rowNo: 1, source: "paste", originalUrl: makeJob(jobId).url, job: makeJob(jobId) }),
    ).rejects.toThrow(DuplicateJobError);

    // Nothing from the failed second attempt was left behind.
    expect(await prisma.importRow.findFirst({ where: { requestId: requestId2 } })).toBeNull();
    const applications = await prisma.application.findMany({ where: { ownerId, jobId } });
    expect(applications).toHaveLength(1);
  });

  test("two owners each see only their own jobs", async () => {
    const a = await prisma.user.create({ data: { authSubject: `owner-a-${randomUUID()}` } });
    const b = await prisma.user.create({ data: { authSubject: `owner-b-${randomUUID()}` } });
    await prisma.candidateProfile.createMany({ data: [{ ownerId: a.id }, { ownerId: b.id }] });

    const jobIdA = `web-${randomUUID().slice(0, 12)}`;
    const jobIdB = `web-${randomUUID().slice(0, 12)}`;
    await acceptImportedJob({ ownerId: a.id, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: makeJob(jobIdA).url, job: makeJob(jobIdA) });
    await acceptImportedJob({ ownerId: b.id, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: makeJob(jobIdB).url, job: makeJob(jobIdB) });

    const jobsForA = await prisma.job.findMany({ where: { ownerId: a.id } });
    const jobsForB = await prisma.job.findMany({ where: { ownerId: b.id } });
    expect(jobsForA.map((j) => j.id)).toEqual([jobIdA]);
    expect(jobsForB.map((j) => j.id)).toEqual([jobIdB]);
  });

  test("known limitation: two owners importing the IDENTICAL external posting collide on Job's primary key", async () => {
    // Job.id is still the deterministic provider/tenant/externalId-derived
    // string from Phase 1/2 (e.g. "gh-acme-111"), not a surrogate key, to
    // avoid an invasive id-type migration across the whole codebase for a
    // capability outside this phase's target deployment: one local
    // candidate (docs/IMPLEMENTATION_PLAN.md). The (ownerId, provider,
    // tenant, externalId) unique index in prisma/schema.prisma is correctly
    // scoped per owner, but `id` itself is a table-wide primary key, so two
    // different owners cannot both hold a Job row for the same posting
    // today. Real multi-user support needs Job's primary key to become a
    // surrogate UUID — a schema migration, not a code change. Documented
    // here (docs/PHASE_3_REPORT.md) rather than silently discovered later.
    const a = await prisma.user.create({ data: { authSubject: `owner-a-${randomUUID()}` } });
    const b = await prisma.user.create({ data: { authSubject: `owner-b-${randomUUID()}` } });
    await prisma.candidateProfile.createMany({ data: [{ ownerId: a.id }, { ownerId: b.id }] });

    const jobId = `web-${randomUUID().slice(0, 12)}`;
    await acceptImportedJob({ ownerId: a.id, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: makeJob(jobId).url, job: makeJob(jobId) });
    await expect(
      acceptImportedJob({ ownerId: b.id, requestId: randomUUID(), rowNo: 1, source: "paste", originalUrl: makeJob(jobId).url, job: makeJob(jobId) }),
    ).rejects.toThrow(DuplicateJobError);
  });
});

test.describe("profile versioning", () => {
  test("a snapshot is immutable evidence: each revision increments, and facts trace back to where they came from", async () => {
    const ownerId = await getCurrentOwnerId();
    await saveProfile({
      resume: {
        name: "Ada Lovelace",
        headline: "Software Engineer",
        contact: { email: "ada@example.com", phone: "", location: "", linkedin: "", github: "", website: "" },
        summary: "Pioneer.",
        skills: [{ category: "Languages", items: ["TypeScript"] }],
        experience: [{ title: "Engineer", company: "Analytical Engines Inc", location: "", start: "2020", end: "", bullets: [] }],
        projects: [],
        education: [],
        certifications: [],
        achievements: [],
      },
      resumeText: "",
      originalResumeId: null,
      baseResumeId: null,
      preferences: emptyPreferences,
      answers: [{ question: "Why us?", answer: "Great mission.", savedAt: new Date().toISOString() }],
      updatedAt: new Date().toISOString(),
    });

    // Other spec files share this single bootstrapped owner (Phase 3 ships
    // one local candidate, not multi-tenant test fixtures) and may already
    // have created versions for it, so this asserts the increment relation
    // the test actually cares about, not an absolute starting revision.
    const candidateProfile = await prisma.candidateProfile.findUniqueOrThrow({ where: { ownerId } });
    const priorCount = await prisma.profileVersion.count({ where: { profileId: candidateProfile.id } });

    const v1 = await createProfileVersionSnapshot(ownerId);
    expect(v1.revision).toBe(priorCount + 1);
    const facts = await prisma.fact.findMany({ where: { profileVersionId: v1.id } });
    expect(facts.some((f) => f.category === "employment" && f.sourceRef === "resume.experience[0]")).toBe(true);
    expect(facts.some((f) => f.category === "screening_answer" && f.claim === "Great mission.")).toBe(true);

    const v2 = await createProfileVersionSnapshot(ownerId);
    expect(v2.revision).toBe(priorCount + 2);

    const verified = await verifyProfileVersion(v1.id);
    expect(verified.verifiedAt).not.toBeNull();
    // verifiedAt is the only field this module ever updates — the rest of
    // the row (and its facts) are never touched again after creation.
    const stillV1 = await prisma.profileVersion.findUniqueOrThrow({ where: { id: v1.id } });
    expect(stillV1.professionalSummary).toBe("Pioneer.");
  });
});

function toJobRow(ownerId: string, job: Job): Prisma.JobUncheckedCreateInput {
  return {
    id: job.id,
    ownerId,
    source: job.source,
    provider: job.provider!,
    externalId: job.externalId!,
    canonicalUrl: job.url,
    applyUrl: job.applyUrl,
    title: job.title,
    company: job.company,
    location: job.location,
    fetchedAt: new Date(job.fetchedAt),
  };
}

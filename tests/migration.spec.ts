import { execFileSync } from "child_process";
import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { expect, test } from "@playwright/test";
import { prisma } from "../lib/db";
import type { ApplicationRun, ImportRow, Job, Profile, ResumeVersion } from "../lib/types";

const REPO_ROOT = path.resolve(__dirname, "..");

function runMigration(dataDir: string, extraArgs: string[] = []) {
  return execFileSync("npx", ["tsx", "scripts/migrate-json-to-postgres.ts", "--data-dir", dataDir, ...extraArgs], {
    cwd: REPO_ROOT,
    env: process.env,
    encoding: "utf8",
  });
}

async function writeFixture(dataDir: string, suffix: string) {
  const jobOk: Job = {
    id: `web-ok-${suffix}`,
    source: "web",
    provider: "web",
    externalId: `ok-${suffix}`,
    title: "Backend Engineer",
    company: "Acme",
    location: "Remote",
    url: `https://example.com/jobs/ok-${suffix}`,
    applyUrl: `https://example.com/jobs/ok-${suffix}/apply`,
    fetchedAt: new Date().toISOString(),
  };
  const jobOrphan: Job = {
    id: `web-orphan-${suffix}`,
    source: "web",
    provider: "web",
    externalId: `orphan-${suffix}`,
    title: "Legacy Discovered Role",
    company: "NeverImported Inc",
    location: "Remote",
    url: `https://example.com/jobs/orphan-${suffix}`,
    applyUrl: `https://example.com/jobs/orphan-${suffix}/apply`,
    fetchedAt: new Date().toISOString(),
  };

  const importRows: ImportRow[] = [
    {
      id: randomUUID(),
      requestId: randomUUID(),
      rowNo: 1,
      source: "paste",
      originalUrl: jobOk.url,
      decision: "accepted",
      jobId: jobOk.id,
      createdAt: new Date().toISOString(),
    },
  ];

  const resumeVersion: ResumeVersion = {
    id: randomUUID(),
    kind: "original",
    label: "Original resume",
    fileName: `${suffix}.pdf`, // deliberately missing on disk — digest falls back to empty buffer
    mimeType: "application/pdf",
    createdAt: new Date().toISOString(),
  };

  // A run left "running" when the JSON snapshot was taken — must migrate to
  // Application state FAILED (interrupted, retryable), never an active state.
  const midFlightRun: ApplicationRun = {
    id: randomUUID(),
    jobId: jobOk.id,
    job: { title: jobOk.title, company: jobOk.company, location: jobOk.location, url: jobOk.url, source: jobOk.source },
    resumeVersionId: resumeVersion.id,
    status: "running",
    pending: null,
    currentUrl: jobOk.applyUrl,
    steps: 3,
    events: [{ at: new Date().toISOString(), kind: "action", label: "Opened application form" }],
    usage: { inputTokens: 100, outputTokens: 50, modelCalls: 2 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const profile: Partial<Profile> = {
    resume: null,
    resumeText: "Synthetic candidate resume text.",
    originalResumeId: resumeVersion.id,
    baseResumeId: null,
    preferences: undefined,
    answers: [{ question: "Why us?", answer: "Synthetic answer.", savedAt: new Date().toISOString() }],
    updatedAt: new Date().toISOString(),
  };

  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(path.join(dataDir, "profile.json"), JSON.stringify(profile));
  await fs.writeFile(path.join(dataDir, "resume-versions.json"), JSON.stringify([resumeVersion]));
  await fs.writeFile(path.join(dataDir, "jobs.json"), JSON.stringify({ [jobOk.id]: jobOk, [jobOrphan.id]: jobOrphan }));
  await fs.writeFile(path.join(dataDir, "import-rows.json"), JSON.stringify(importRows));
  await fs.writeFile(path.join(dataDir, "application-runs.json"), JSON.stringify([midFlightRun]));

  return { jobOk, jobOrphan, importRows, resumeVersion, midFlightRun };
}

test.describe("JSON-to-Postgres migration script", () => {
  test("migrates provenanced jobs, skips orphaned ones, and maps a mid-flight run to FAILED", async () => {
    const suffix = randomUUID().slice(0, 10);
    const dataDir = mkdtempSync(path.join(tmpdir(), "applypilot-migration-fixture-"));
    const { jobOk, jobOrphan, resumeVersion, midFlightRun } = await writeFixture(dataDir, suffix);

    const output = runMigration(dataDir);
    expect(output).toContain("Migrated 1 job(s) with import provenance; skipped 1 without it.");
    expect(output).toContain("Validation passed");

    const migratedJob = await prisma.job.findUnique({ where: { id: jobOk.id } });
    expect(migratedJob).not.toBeNull();
    const skippedJob = await prisma.job.findUnique({ where: { id: jobOrphan.id } });
    expect(skippedJob).toBeNull();

    const application = await prisma.application.findFirstOrThrow({ where: { jobId: jobOk.id } });
    expect(application.state).toBe("FAILED");
    const checkpoint = await prisma.workflowCheckpoint.findUniqueOrThrow({ where: { applicationId: application.id } });
    expect(checkpoint.state).toBe("FAILED");

    const agentRun = await prisma.agentRun.findUniqueOrThrow({ where: { id: midFlightRun.id }, include: { events: true } });
    expect(agentRun.steps).toBe(3);
    expect(agentRun.events).toHaveLength(1);
    expect(agentRun.resumeVersionId).toBe(resumeVersion.id);

    const migratedResume = await prisma.resumeVersion.findUniqueOrThrow({ where: { id: resumeVersion.id } });
    expect(migratedResume.fileName).toBe(resumeVersion.fileName);

    // No Approval row is ever created by the migration for this migrated
    // application — the old JSON model never persisted one (approval lived
    // only in an in-memory flag). Scoped to this test's own application
    // (not a whole-table count) since Phase 6 tests elsewhere in the suite
    // legitimately create Approval rows of their own.
    expect(await prisma.approval.count({ where: { review: { applicationId: application.id } } })).toBe(0);

    // Originals are never touched.
    const rawJobs = JSON.parse(await fs.readFile(path.join(dataDir, "jobs.json"), "utf8"));
    expect(Object.keys(rawJobs)).toHaveLength(2);
    const backups = (await fs.readdir(path.dirname(dataDir))).filter((name) => name.startsWith(path.basename(dataDir) + "-backup-"));
    // mkdtempSync's own parent (os.tmpdir()) holds the sibling backup dir,
    // made by the script's own backupDataDir() — one should exist per run.
    expect(backups.length).toBeGreaterThanOrEqual(1);
  });

  test("is idempotent: re-running the script twice produces no duplicate rows", async () => {
    const suffix = randomUUID().slice(0, 10);
    const dataDir = mkdtempSync(path.join(tmpdir(), "applypilot-migration-idempotent-"));
    const { jobOk } = await writeFixture(dataDir, suffix);

    runMigration(dataDir);
    const countsAfterFirst = {
      jobs: await prisma.job.count({ where: { id: jobOk.id } }),
      applications: await prisma.application.count({ where: { jobId: jobOk.id } }),
      importRows: await prisma.importRow.count({ where: { jobId: jobOk.id } }),
      agentRuns: await prisma.agentRun.count({ where: { application: { jobId: jobOk.id } } }),
    };
    expect(countsAfterFirst).toEqual({ jobs: 1, applications: 1, importRows: 1, agentRuns: 1 });

    // Re-run against the exact same fixture and the same (already-populated)
    // database — nothing here should be inserted a second time.
    const secondOutput = runMigration(dataDir);
    expect(secondOutput).toContain("Validation passed");
    const countsAfterSecond = {
      jobs: await prisma.job.count({ where: { id: jobOk.id } }),
      applications: await prisma.application.count({ where: { jobId: jobOk.id } }),
      importRows: await prisma.importRow.count({ where: { jobId: jobOk.id } }),
      agentRuns: await prisma.agentRun.count({ where: { application: { jobId: jobOk.id } } }),
    };
    expect(countsAfterSecond).toEqual(countsAfterFirst);
  });

  test("dry run writes nothing to Postgres", async () => {
    const suffix = randomUUID().slice(0, 10);
    const dataDir = mkdtempSync(path.join(tmpdir(), "applypilot-migration-dryrun-"));
    const { jobOk } = await writeFixture(dataDir, suffix);

    const output = runMigration(dataDir, ["--dry-run"]);
    expect(output).toContain("DRY RUN");
    expect(await prisma.job.findUnique({ where: { id: jobOk.id } })).toBeNull();
  });
});

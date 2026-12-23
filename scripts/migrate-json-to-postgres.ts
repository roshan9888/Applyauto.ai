// lib/db.ts reads process.env.DATABASE_URL eagerly at import time, so it (and
// anything that imports it, transitively: lib/owner.ts, lib/store.ts) must
// only be imported AFTER loadEnvConfig has populated process.env — a plain
// static `import` would be hoisted ahead of the loadEnvConfig() call below by
// the bundler, so those three are loaded dynamically inside main() instead.
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import type { Prisma } from "@prisma/client";
import type { ApplicationRun, ImportRow, Job, Profile, ResumeVersion } from "../lib/types";

/**
 * One-time migration of the Phase 1/2 JSON file store (data/*.json) into
 * PostgreSQL. Safe to re-run: every write is an upsert keyed by the JSON
 * record's own id, so running it twice (or after a partial failure)
 * produces the same end state, not duplicates (Phase 3 §5, "idempotent
 * migration script").
 *
 * Usage:
 *   npx tsx scripts/migrate-json-to-postgres.ts [--dry-run] [--data-dir <path>]
 *
 * See docs/DATABASE_MIGRATION.md for the full walkthrough.
 */

type Args = { dryRun: boolean; dataDir: string };

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const dataDirFlagIndex = argv.indexOf("--data-dir");
  const dataDir = dataDirFlagIndex >= 0 ? argv[dataDirFlagIndex + 1] : (process.env.ROLEFLOW_DATA_DIR?.trim() || path.join(process.cwd(), "data"));
  return { dryRun, dataDir };
}

async function readJson<T>(dir: string, file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, file), "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function backupDataDir(dataDir: string): Promise<string | null> {
  const exists = await fs
    .stat(dataDir)
    .then(() => true)
    .catch(() => false);
  if (!exists) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = `${dataDir}-backup-${stamp}`;
  await fs.cp(dataDir, backupDir, { recursive: true });
  return backupDir;
}

// A run left active (running/needs_input/blocked/awaiting_approval) when the
// JSON snapshot was taken means the process died mid-flight — migrate it as
// an interrupted, retryable failure, never as still-active work. Nothing
// from the old JSON store ever becomes QUEUED/PROCESSING/APPROVED/etc. here.
function terminalStateFor(run: ApplicationRun): "SUBMITTED" | "FAILED" | "SKIPPED" | "CANCELLED" {
  switch (run.status) {
    case "submitted":
      return "SUBMITTED";
    case "skipped":
      return "SKIPPED";
    case "cancelled":
      return "CANCELLED";
    case "failed":
    case "running":
    case "needs_input":
    case "blocked":
    case "awaiting_approval":
    default:
      return "FAILED";
  }
}

async function main() {
  const { dryRun, dataDir } = parseArgs();
  console.log(`Data directory: ${dataDir}`);
  console.log(dryRun ? "Mode: DRY RUN — nothing will be written to Postgres" : "Mode: LIVE — writing to Postgres");

  const backupDir = dryRun ? null : await backupDataDir(dataDir);
  if (backupDir) console.log(`Backup written to: ${backupDir}`);
  else if (!dryRun) console.log("No existing data directory found — nothing to back up.");

  const profile = await readJson<Partial<Profile>>(dataDir, "profile.json", {});
  const resumeVersions = await readJson<ResumeVersion[]>(dataDir, "resume-versions.json", []);
  const jobs = await readJson<Record<string, Job>>(dataDir, "jobs.json", {});
  const importRows = await readJson<ImportRow[]>(dataDir, "import-rows.json", []);
  const runs = await readJson<ApplicationRun[]>(dataDir, "application-runs.json", []);

  console.log(
    `Found: profile=${profile.resume ? "yes" : "no"}, resumeVersions=${resumeVersions.length}, jobs=${Object.keys(jobs).length}, importRows=${importRows.length}, applicationRuns=${runs.length}`,
  );

  if (dryRun) {
    const acceptedJobIds = new Set(importRows.filter((r) => r.decision === "accepted" && r.jobId).map((r) => r.jobId));
    const migratable = Object.values(jobs).filter((j) => acceptedJobIds.has(j.id));
    const skipped = Object.values(jobs).length - migratable.length;
    console.log(`Would migrate ${migratable.length} job(s) with import provenance; would SKIP ${skipped} job(s) with no accepted import row (legacy/discovery-sourced — never reactivated).`);
    console.log(`Would migrate ${resumeVersions.length} resume version(s), ${importRows.length} import row(s), ${runs.length} application run(s).`);
    console.log("Dry run complete. Re-run without --dry-run to apply.");
    return;
  }

  const { prisma } = await import("../lib/db");
  const { getCurrentOwnerId } = await import("../lib/owner");
  const { jobCreateData } = await import("../lib/store");

  try {
    const ownerId = await getCurrentOwnerId();

    // Profile — a single upsert onto the already-seeded CandidateProfile row.
    if (profile.resume || profile.resumeText || profile.answers?.length) {
      await prisma.candidateProfile.update({
        where: { ownerId },
        data: {
          resume: (profile.resume ?? undefined) as Prisma.InputJsonValue | undefined,
          resumeText: profile.resumeText ?? "",
          originalResumeId: profile.originalResumeId ?? null,
          baseResumeId: profile.baseResumeId ?? null,
          preferences: (profile.preferences ?? {}) as unknown as Prisma.InputJsonValue,
          answers: (profile.answers ?? []) as unknown as Prisma.InputJsonValue,
        },
      });
      console.log("Migrated profile.");
    }

    // Resume versions.
    let resumeCount = 0;
    for (const version of resumeVersions) {
      const bytes = await fs.readFile(path.join(dataDir, "resumes", version.fileName)).catch(() => Buffer.alloc(0));
      const contentDigest = createHash("sha256").update(bytes).digest("hex");
      await prisma.resumeVersion.upsert({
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
          changes: version.changes?.length ? { create: version.changes.map((c) => ({ section: c.section, change: c.change, reason: c.reason })) } : undefined,
        },
        update: {},
      });
      resumeCount++;
    }
    console.log(`Migrated ${resumeCount} resume version(s).`);

    // Jobs — only those with an accepted import row (manual provenance is
    // mandatory; a Job with no accepted row was discovery-sourced and is
    // never migrated, satisfying "never reactivate old discovery... jobs").
    const acceptedRowByJobId = new Map(importRows.filter((r) => r.decision === "accepted" && r.jobId).map((r) => [r.jobId!, r]));
    let jobCount = 0;
    let skippedJobCount = 0;
    for (const job of Object.values(jobs)) {
      if (!acceptedRowByJobId.has(job.id)) {
        skippedJobCount++;
        continue;
      }
      const data = jobCreateData(ownerId, job);
      await prisma.job.upsert({ where: { id: job.id }, create: data, update: {} });
      jobCount++;
    }
    console.log(`Migrated ${jobCount} job(s) with import provenance; skipped ${skippedJobCount} without it.`);

    // Import rows — the audit ledger, migrated verbatim (preserves provenance).
    let importRowCount = 0;
    for (const row of importRows) {
      await prisma.importRow.upsert({
        where: { id: row.id },
        create: {
          id: row.id,
          ownerId,
          requestId: row.requestId,
          rowNo: row.rowNo,
          source: row.source,
          originalUrl: row.originalUrl,
          decision: row.decision,
          reason: row.reason ?? null,
          jobId: row.jobId ?? null,
          createdAt: new Date(row.createdAt),
        },
        update: {},
      });
      importRowCount++;
    }
    console.log(`Migrated ${importRowCount} import row(s).`);

    // Applications + checkpoints — one per migrated job, state derived from
    // its most recent run (if any), never "active" (see terminalStateFor).
    // No Approval row is ever created here: the old JSON model had no
    // persisted approval-grant concept (approval lived only in the runner's
    // in-memory ctl.approved flag), so there is nothing to migrate into an
    // active permission — "never migrate old approvals as active
    // permissions" holds vacuously and by construction.
    let applicationCount = 0;
    const runsByJobId = new Map<string, ApplicationRun[]>();
    for (const run of runs) runsByJobId.set(run.jobId, [...(runsByJobId.get(run.jobId) ?? []), run]);

    for (const job of Object.values(jobs)) {
      const acceptedRow = acceptedRowByJobId.get(job.id);
      if (!acceptedRow) continue;
      const importRowRecord = await prisma.importRow.findUniqueOrThrow({ where: { id: acceptedRow.id } });
      const existingApplication = await prisma.application.findUnique({ where: { ownerId_jobId: { ownerId, jobId: job.id } } });
      if (existingApplication) continue; // already migrated in a previous run

      const jobRuns = (runsByJobId.get(job.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const latestRun = jobRuns.at(-1);
      const state = latestRun ? terminalStateFor(latestRun) : "IMPORTED";

      await prisma.$transaction(async (tx) => {
        const application = await tx.application.create({
          data: { ownerId, jobId: job.id, acceptedRowId: importRowRecord.id, state },
        });
        await tx.workflowCheckpoint.create({ data: { applicationId: application.id, state, version: 0, context: {} } });
        await tx.auditEvent.create({
          data: { applicationId: application.id, ownerId, sequence: 1, actorType: "system", event: "migrated_from_json", reason: `Migrated at ${state}`, payload: { previousStatus: latestRun?.status ?? null } },
        });

        for (const run of jobRuns) {
          const agentRun = await tx.agentRun.create({
            data: {
              id: run.id,
              applicationId: application.id,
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
            },
          });
          if (run.events.length) {
            await tx.runEvent.createMany({
              data: run.events.map((e, i) => ({ agentRunId: agentRun.id, sequence: i, at: new Date(e.at), kind: e.kind, label: e.label, detail: e.detail ?? null })),
            });
          }
        }
      });
      applicationCount++;
    }
    console.log(`Migrated ${applicationCount} application(s) (and their agent-run history).`);

    // Validation: compare migrated counts against what was actually written.
    const dbCounts = {
      resumeVersions: await prisma.resumeVersion.count({ where: { ownerId } }),
      jobs: await prisma.job.count({ where: { ownerId } }),
      importRows: await prisma.importRow.count({ where: { ownerId } }),
      applications: await prisma.application.count({ where: { ownerId } }),
    };
    console.log("Post-migration counts in Postgres:", dbCounts);
    const problems: string[] = [];
    if (dbCounts.resumeVersions < resumeCount) problems.push("resume version count is lower than migrated");
    if (dbCounts.jobs < jobCount) problems.push("job count is lower than migrated");
    if (dbCounts.importRows < importRowCount) problems.push("import row count is lower than migrated");
    if (dbCounts.applications < applicationCount) problems.push("application count is lower than migrated");
    if (problems.length) {
      console.error("VALIDATION FAILED:", problems.join("; "));
      process.exitCode = 1;
      return;
    }
    console.log("Validation passed. Original JSON files were not modified or deleted.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

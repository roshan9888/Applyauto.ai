-- CreateEnum
CREATE TYPE "AtsPlatform" AS ENUM ('greenhouse', 'lever', 'ashby', 'workday', 'smartrecruiters', 'generic', 'unsupported');

-- CreateEnum
CREATE TYPE "BrowserEventKind" AS ENUM ('session_opened', 'session_closed', 'session_crashed', 'session_recovered', 'ats_detected', 'form_snapshot', 'field_classification', 'answer_mapping', 'plan_created', 'plan_invalidated', 'validation_failed', 'fixture_check');

-- AlterEnum
ALTER TYPE "QueueName" ADD VALUE 'browser_automation';

-- CreateTable
CREATE TABLE "application_plans" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "profileVersionId" TEXT NOT NULL,
    "draftId" TEXT,
    "platform" "AtsPlatform" NOT NULL,
    "originalUrl" TEXT NOT NULL,
    "verifiedDestination" TEXT NOT NULL,
    "formSnapshotDigest" TEXT NOT NULL,
    "fieldCount" INTEGER NOT NULL,
    "classifiedCount" INTEGER NOT NULL,
    "proposedAnswers" JSONB NOT NULL,
    "missingInformation" JSONB NOT NULL,
    "validationErrors" JSONB NOT NULL,
    "requiredHumanDecisions" JSONB NOT NULL,
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "browser_telemetry_events" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "applicationId" TEXT,
    "kind" "BrowserEventKind" NOT NULL,
    "platform" "AtsPlatform",
    "durationMs" INTEGER,
    "metrics" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "browser_telemetry_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "application_plans_applicationId_supersededAt_idx" ON "application_plans"("applicationId", "supersededAt");

-- CreateIndex
CREATE UNIQUE INDEX "application_plans_applicationId_version_key" ON "application_plans"("applicationId", "version");

-- CreateIndex
CREATE INDEX "browser_telemetry_events_ownerId_createdAt_idx" ON "browser_telemetry_events"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "browser_telemetry_events_applicationId_idx" ON "browser_telemetry_events"("applicationId");

-- AddForeignKey
ALTER TABLE "application_plans" ADD CONSTRAINT "application_plans_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_plans" ADD CONSTRAINT "application_plans_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "browser_telemetry_events" ADD CONSTRAINT "browser_telemetry_events_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

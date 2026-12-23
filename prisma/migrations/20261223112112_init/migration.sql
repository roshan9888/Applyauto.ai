-- CreateEnum
CREATE TYPE "FactCategory" AS ENUM ('personal', 'skill', 'employment', 'education', 'project', 'certification', 'achievement', 'preference', 'screening_answer', 'other');

-- CreateEnum
CREATE TYPE "ResumeKind" AS ENUM ('original', 'base', 'tailored');

-- CreateEnum
CREATE TYPE "JobSource" AS ENUM ('greenhouse', 'lever', 'ashby', 'web');

-- CreateEnum
CREATE TYPE "ImportSource" AS ENUM ('paste', 'csv');

-- CreateEnum
CREATE TYPE "ImportDecision" AS ENUM ('accepted', 'duplicate', 'rejected');

-- CreateEnum
CREATE TYPE "WorkflowState" AS ENUM ('IMPORTED', 'QUEUED', 'PROCESSING', 'ANALYZED', 'NEEDS_INPUT', 'DOCUMENTS_READY', 'READY_FOR_REVIEW', 'APPROVED', 'SUBMITTING', 'SUBMITTED', 'UNKNOWN', 'FAILED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DocumentKind" AS ENUM ('resume', 'cover_letter', 'other');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('dispatching', 'unknown', 'confirmed', 'rejected', 'failed');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('running', 'needs_input', 'blocked', 'awaiting_approval', 'submitted', 'skipped', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "RunEventKind" AS ENUM ('info', 'action', 'thought', 'warning', 'error', 'user', 'success');

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('candidate', 'system', 'worker');

-- CreateEnum
CREATE TYPE "QueueName" AS ENUM ('job_ingestion', 'job_extraction', 'resume_parsing', 'document_preparation');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('pending', 'active', 'completed', 'failed', 'dead_letter', 'cancelled');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "authSubject" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_profiles" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "currentVersionId" TEXT,

    CONSTRAINT "candidate_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_versions" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "personalInfo" JSONB NOT NULL,
    "professionalSummary" TEXT NOT NULL DEFAULT '',
    "skills" JSONB NOT NULL DEFAULT '[]',
    "employmentHistory" JSONB NOT NULL DEFAULT '[]',
    "education" JSONB NOT NULL DEFAULT '[]',
    "projects" JSONB NOT NULL DEFAULT '[]',
    "certifications" JSONB NOT NULL DEFAULT '[]',
    "achievements" JSONB NOT NULL DEFAULT '[]',
    "workPreferences" JSONB NOT NULL DEFAULT '{}',
    "noticePeriod" TEXT NOT NULL DEFAULT '',
    "expectedSalary" TEXT NOT NULL DEFAULT '',
    "workAuthorization" TEXT NOT NULL DEFAULT '',
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facts" (
    "id" TEXT NOT NULL,
    "profileVersionId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "category" "FactCategory" NOT NULL,
    "claim" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "valueRef" JSONB NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "facts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resume_versions" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" "ResumeKind" NOT NULL,
    "jobId" TEXT,
    "label" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "contentDigest" TEXT NOT NULL,
    "coverLetter" TEXT,
    "coverLetterFile" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resume_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resume_changes" (
    "id" TEXT NOT NULL,
    "resumeVersionId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "change" TEXT NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "resume_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "source" "JobSource" NOT NULL,
    "provider" TEXT NOT NULL,
    "tenant" TEXT,
    "externalId" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "applyUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3),
    "description" TEXT,
    "descriptionDigest" TEXT,
    "employmentType" TEXT,
    "seniority" TEXT,
    "applyNote" TEXT,
    "quickFit" INTEGER,
    "quickFitReason" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_rows" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "rowNo" INTEGER NOT NULL,
    "source" "ImportSource" NOT NULL,
    "originalUrl" TEXT NOT NULL,
    "decision" "ImportDecision" NOT NULL,
    "reason" TEXT,
    "jobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "acceptedRowId" TEXT NOT NULL,
    "state" "WorkflowState" NOT NULL DEFAULT 'IMPORTED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "currentReviewId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drafts" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "profileVersionId" TEXT NOT NULL,
    "resumeVersionId" TEXT,
    "matchRef" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_answers" (
    "id" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "fieldKey" TEXT,
    "factId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draft_facts" (
    "draftId" TEXT NOT NULL,
    "factId" TEXT NOT NULL,

    CONSTRAINT "draft_facts_pkey" PRIMARY KEY ("draftId","factId")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "kind" "DocumentKind" NOT NULL,
    "objectRef" TEXT NOT NULL,
    "contentDigest" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "formDigest" TEXT NOT NULL,
    "payloadDigest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "sessionRef" TEXT,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attempts" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "status" "AttemptStatus" NOT NULL DEFAULT 'dispatching',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receiptRef" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_runs" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "attemptId" TEXT,
    "status" "RunStatus" NOT NULL DEFAULT 'running',
    "pending" JSONB,
    "currentUrl" TEXT NOT NULL DEFAULT '',
    "steps" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT,
    "usageInputTokens" INTEGER NOT NULL DEFAULT 0,
    "usageOutputTokens" INTEGER NOT NULL DEFAULT 0,
    "usageModelCalls" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "run_events" (
    "id" TEXT NOT NULL,
    "agentRunId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" "RunEventKind" NOT NULL,
    "label" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "run_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_checkpoints" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "state" "WorkflowState" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "context" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_checkpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT,
    "ownerId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "actorType" "AuditActorType" NOT NULL,
    "event" TEXT NOT NULL,
    "reason" TEXT,
    "payload" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "background_tasks" (
    "id" TEXT NOT NULL,
    "queue" "QueueName" NOT NULL,
    "bullJobId" TEXT,
    "ownerId" TEXT,
    "refId" TEXT NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "progress" INTEGER,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "background_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "queue" "QueueName" NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_authSubject_key" ON "users"("authSubject");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_profiles_ownerId_key" ON "candidate_profiles"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "profile_versions_profileId_revision_key" ON "profile_versions"("profileId", "revision");

-- CreateIndex
CREATE INDEX "facts_profileVersionId_idx" ON "facts"("profileVersionId");

-- CreateIndex
CREATE INDEX "resume_versions_ownerId_idx" ON "resume_versions"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_ownerId_provider_tenant_externalId_key" ON "jobs"("ownerId", "provider", "tenant", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "import_rows_ownerId_requestId_rowNo_key" ON "import_rows"("ownerId", "requestId", "rowNo");

-- CreateIndex
CREATE UNIQUE INDEX "applications_currentReviewId_key" ON "applications"("currentReviewId");

-- CreateIndex
CREATE UNIQUE INDEX "applications_ownerId_jobId_key" ON "applications"("ownerId", "jobId");

-- CreateIndex
CREATE UNIQUE INDEX "drafts_applicationId_revision_key" ON "drafts"("applicationId", "revision");

-- CreateIndex
CREATE INDEX "application_answers_draftId_idx" ON "application_answers"("draftId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_draftId_kind_key" ON "documents"("draftId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "approvals_reviewId_key" ON "approvals"("reviewId");

-- CreateIndex
CREATE UNIQUE INDEX "attempts_approvalId_key" ON "attempts"("approvalId");

-- CreateIndex
CREATE INDEX "attempts_applicationId_idx" ON "attempts"("applicationId");

-- CreateIndex
CREATE INDEX "agent_runs_applicationId_idx" ON "agent_runs"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "run_events_agentRunId_sequence_key" ON "run_events"("agentRunId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_checkpoints_applicationId_key" ON "workflow_checkpoints"("applicationId");

-- CreateIndex
CREATE INDEX "audit_events_ownerId_occurredAt_idx" ON "audit_events"("ownerId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "audit_events_applicationId_sequence_key" ON "audit_events"("applicationId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "background_tasks_idempotencyKey_key" ON "background_tasks"("idempotencyKey");

-- CreateIndex
CREATE INDEX "background_tasks_queue_status_idx" ON "background_tasks"("queue", "status");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_taskId_key" ON "outbox"("taskId");

-- CreateIndex
CREATE INDEX "outbox_publishedAt_idx" ON "outbox"("publishedAt");

-- AddForeignKey
ALTER TABLE "candidate_profiles" ADD CONSTRAINT "candidate_profiles_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profile_versions" ADD CONSTRAINT "profile_versions_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "candidate_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_profileVersionId_fkey" FOREIGN KEY ("profileVersionId") REFERENCES "profile_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume_changes" ADD CONSTRAINT "resume_changes_resumeVersionId_fkey" FOREIGN KEY ("resumeVersionId") REFERENCES "resume_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_acceptedRowId_fkey" FOREIGN KEY ("acceptedRowId") REFERENCES "import_rows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_currentReviewId_fkey" FOREIGN KEY ("currentReviewId") REFERENCES "reviews"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_profileVersionId_fkey" FOREIGN KEY ("profileVersionId") REFERENCES "profile_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_resumeVersionId_fkey" FOREIGN KEY ("resumeVersionId") REFERENCES "resume_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_answers" ADD CONSTRAINT "application_answers_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_answers" ADD CONSTRAINT "application_answers_factId_fkey" FOREIGN KEY ("factId") REFERENCES "facts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draft_facts" ADD CONSTRAINT "draft_facts_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draft_facts" ADD CONSTRAINT "draft_facts_factId_fkey" FOREIGN KEY ("factId") REFERENCES "facts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "drafts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "attempts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "run_events" ADD CONSTRAINT "run_events_agentRunId_fkey" FOREIGN KEY ("agentRunId") REFERENCES "agent_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_checkpoints" ADD CONSTRAINT "workflow_checkpoints_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "background_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

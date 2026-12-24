-- CreateEnum
CREATE TYPE "AiProviderName" AS ENUM ('openai', 'anthropic', 'ollama', 'mock');

-- CreateEnum
CREATE TYPE "AiTaskType" AS ENUM ('job_analysis', 'matching', 'evidence_retrieval', 'resume_tailoring', 'cover_letter', 'screening_answer', 'validation');

-- CreateEnum
CREATE TYPE "AiUsageStatus" AS ENUM ('success', 'error', 'cancelled', 'budget_blocked');

-- AlterEnum
ALTER TYPE "QueueName" ADD VALUE 'ai_pipeline';

-- AlterTable
ALTER TABLE "drafts" ADD COLUMN     "validationReport" JSONB,
ADD COLUMN     "validationStatus" TEXT;

-- CreateTable
CREATE TABLE "job_analyses" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "descriptionDigest" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_results" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "profileVersionId" TEXT NOT NULL,
    "jobAnalysisId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "confidence" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage_events" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "applicationId" TEXT,
    "provider" "AiProviderName" NOT NULL,
    "model" TEXT NOT NULL,
    "taskType" "AiTaskType" NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "estimatedCostUsd" DOUBLE PRECISION NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "status" "AiUsageStatus" NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approved_answers" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "normalizedQuestion" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "companySpecific" BOOLEAN NOT NULL DEFAULT false,
    "companyName" TEXT,
    "profileVersionId" TEXT,
    "context" JSONB,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approved_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_analyses_jobId_key" ON "job_analyses"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "match_results_applicationId_key" ON "match_results"("applicationId");

-- CreateIndex
CREATE INDEX "ai_usage_events_ownerId_createdAt_idx" ON "ai_usage_events"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_events_ownerId_taskType_createdAt_idx" ON "ai_usage_events"("ownerId", "taskType", "createdAt");

-- CreateIndex
CREATE INDEX "approved_answers_ownerId_normalizedQuestion_idx" ON "approved_answers"("ownerId", "normalizedQuestion");

-- CreateIndex
CREATE INDEX "approved_answers_ownerId_category_idx" ON "approved_answers"("ownerId", "category");

-- AddForeignKey
ALTER TABLE "job_analyses" ADD CONSTRAINT "job_analyses_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_results" ADD CONSTRAINT "match_results_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_answers" ADD CONSTRAINT "approved_answers_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

/*
  Warnings:

  - Added the required column `executionMode` to the `attempts` table without a default value. This is not possible if the table is not empty.
  - Added the required column `consentSelections` to the `reviews` table without a default value. This is not possible if the table is not empty.
  - Added the required column `documentRefs` to the `reviews` table without a default value. This is not possible if the table is not empty.
  - Added the required column `finalAnswers` to the `reviews` table without a default value. This is not possible if the table is not empty.
  - Added the required column `ownerId` to the `reviews` table without a default value. This is not possible if the table is not empty.
  - Added the required column `planId` to the `reviews` table without a default value. This is not possible if the table is not empty.
  - Added the required column `planVersion` to the `reviews` table without a default value. This is not possible if the table is not empty.
  - Added the required column `profileVersionId` to the `reviews` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "ExecutionMode" AS ENUM ('simulated', 'synthetic_employer', 'live');

-- AlterTable
ALTER TABLE "approvals" ADD COLUMN     "mode" "ExecutionMode" NOT NULL DEFAULT 'simulated';

-- AlterTable
ALTER TABLE "attempts" ADD COLUMN     "evidence" JSONB,
ADD COLUMN     "executionMode" "ExecutionMode" NOT NULL,
ADD COLUMN     "reconciledAt" TIMESTAMP(3),
ADD COLUMN     "reconciledByActorType" "AuditActorType",
ADD COLUMN     "reconciliationNotes" TEXT;

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "consentSelections" JSONB NOT NULL,
ADD COLUMN     "documentRefs" JSONB NOT NULL,
ADD COLUMN     "finalAnswers" JSONB NOT NULL,
ADD COLUMN     "ownerId" TEXT NOT NULL,
ADD COLUMN     "planId" TEXT NOT NULL,
ADD COLUMN     "planVersion" INTEGER NOT NULL,
ADD COLUMN     "profileVersionId" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "attempts_status_reconciledAt_idx" ON "attempts"("status", "reconciledAt");

-- CreateIndex
CREATE INDEX "reviews_applicationId_createdAt_idx" ON "reviews"("applicationId", "createdAt");

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_planId_fkey" FOREIGN KEY ("planId") REFERENCES "application_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "candidate_profiles" ADD COLUMN     "answers" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "baseResumeId" TEXT,
ADD COLUMN     "originalResumeId" TEXT,
ADD COLUMN     "preferences" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "resume" JSONB,
ADD COLUMN     "resumeText" TEXT NOT NULL DEFAULT '';

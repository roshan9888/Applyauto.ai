import { prisma } from "../db";
import type { Prisma } from "@prisma/client";
import { getProfile } from "../store";

/**
 * Takes an immutable, evidenced snapshot of the live CandidateProfile
 * (docs/DATABASE_DESIGN.md's "profile_versions" + "facts" — "Stable
 * evidence for generated statements"). One Fact per skill, employment
 * entry and saved screening answer, each pointing back at where it came
 * from in the live profile — never inferred, never fabricated. Nothing in
 * this module ever updates a ProfileVersion or Fact row after creation;
 * an edit to the live profile only ever produces a new, higher-revision
 * snapshot.
 */
export async function createProfileVersionSnapshot(ownerId: string) {
  const profile = await getProfile();
  if (!profile.resume) throw new Error("Cannot snapshot a profile with no resume uploaded yet.");
  const resume = profile.resume;

  return prisma.$transaction(async (tx) => {
    const candidateProfile = await tx.candidateProfile.findUniqueOrThrow({ where: { ownerId } });
    const lastRevision = await tx.profileVersion.findFirst({
      where: { profileId: candidateProfile.id },
      orderBy: { revision: "desc" },
      select: { revision: true },
    });
    const revision = (lastRevision?.revision ?? 0) + 1;

    const version = await tx.profileVersion.create({
      data: {
        profileId: candidateProfile.id,
        ownerId,
        revision,
        personalInfo: { name: resume.name, headline: resume.headline, contact: resume.contact } as Prisma.InputJsonValue,
        professionalSummary: resume.summary,
        skills: resume.skills as unknown as Prisma.InputJsonValue,
        employmentHistory: resume.experience as unknown as Prisma.InputJsonValue,
        education: resume.education as unknown as Prisma.InputJsonValue,
        projects: resume.projects as unknown as Prisma.InputJsonValue,
        certifications: resume.certifications as unknown as Prisma.InputJsonValue,
        achievements: resume.achievements as unknown as Prisma.InputJsonValue,
        workPreferences: {
          requiresSponsorship: profile.preferences.requiresSponsorship,
          willingToRelocate: profile.preferences.willingToRelocate,
          yearsOfExperience: profile.preferences.yearsOfExperience,
          pronouns: profile.preferences.pronouns,
          demographics: profile.preferences.demographics,
          extraNotes: profile.preferences.extraNotes,
        } as Prisma.InputJsonValue,
        noticePeriod: profile.preferences.noticePeriod,
        expectedSalary: profile.preferences.expectedCompensation,
        workAuthorization: profile.preferences.workAuthorization,
      },
    });

    const facts: Prisma.FactCreateManyInput[] = [];
    resume.skills.forEach((group, i) =>
      facts.push({ profileVersionId: version.id, ownerId, category: "skill", claim: `${group.category}: ${group.items.join(", ")}`, sourceRef: `resume.skills[${i}]`, valueRef: group as unknown as Prisma.InputJsonValue }),
    );
    resume.experience.forEach((job, i) =>
      facts.push({
        profileVersionId: version.id,
        ownerId,
        category: "employment",
        claim: `${job.title} at ${job.company} (${job.start}–${job.end || "present"})`,
        sourceRef: `resume.experience[${i}]`,
        valueRef: job as unknown as Prisma.InputJsonValue,
      }),
    );
    profile.answers.forEach((a, i) =>
      facts.push({
        profileVersionId: version.id,
        ownerId,
        category: "screening_answer",
        claim: a.answer,
        sourceRef: `profile.answers[${i}]`,
        valueRef: a as unknown as Prisma.InputJsonValue,
        verified: true,
      }),
    );
    if (facts.length) await tx.fact.createMany({ data: facts });

    await tx.candidateProfile.update({ where: { ownerId }, data: { currentVersionId: version.id } });
    return version;
  });
}

/** Marks a snapshot verified — immutable from this point on (see module doc comment: nothing here ever updates it again after this). */
export async function verifyProfileVersion(versionId: string) {
  return prisma.profileVersion.update({ where: { id: versionId }, data: { verifiedAt: new Date() } });
}

/**
 * Returns the current ProfileVersion for evidence retrieval and matching
 * (Phase 4), creating a fresh snapshot only if none exists yet or the live
 * CandidateProfile has changed since the last one — so calling this on
 * every match/tailor request doesn't churn a new version (and new Facts)
 * each time nothing changed.
 */
export async function ensureCurrentProfileVersion(ownerId: string) {
  const candidateProfile = await prisma.candidateProfile.findUniqueOrThrow({ where: { ownerId } });
  const latest = candidateProfile.currentVersionId
    ? await prisma.profileVersion.findUnique({ where: { id: candidateProfile.currentVersionId } })
    : null;
  if (latest && latest.createdAt >= candidateProfile.updatedAt) return latest;
  return createProfileVersionSnapshot(ownerId);
}

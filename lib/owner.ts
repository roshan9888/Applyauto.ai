import { prisma } from "./db";

/**
 * Phase 3 ships one bootstrapped local user (see prisma/seed.ts), not a
 * login flow — the architecture targets a single local candidate
 * (docs/IMPLEMENTATION_PLAN.md). Every candidate-scoped table still carries
 * ownerId and every query here filters by it, so the schema and the
 * ownership checks are ready for real multi-user auth later without a
 * migration.
 */
let cachedOwnerId: string | null = null;

export async function getCurrentOwnerId(): Promise<string> {
  if (cachedOwnerId) return cachedOwnerId;
  const authSubject = process.env.APP_OWNER_SUBJECT?.trim() || "local-candidate";
  const user = await prisma.user.upsert({
    where: { authSubject },
    update: {},
    create: { authSubject },
  });
  await prisma.candidateProfile.upsert({
    where: { ownerId: user.id },
    update: {},
    create: { ownerId: user.id },
  });
  cachedOwnerId = user.id;
  return user.id;
}

/** Thrown when a record exists but does not belong to the current owner. */
export class OwnershipError extends Error {
  constructor(message = "Not found.") {
    super(message);
    this.name = "OwnershipError";
  }
}

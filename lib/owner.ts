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
// Caches the in-flight bootstrap promise itself, not just its resolved
// value — found necessary under Phase 6's concurrent-load testing
// (tests/phase6-performance.spec.ts): N calls racing in before
// `cachedOwnerId` is set each independently upserted the same `authSubject`,
// and lost the race on the unique constraint. Memoizing the promise means
// every concurrent first caller in this process awaits the same single
// upsert instead of starting their own.
let inFlight: Promise<string> | null = null;

export async function getCurrentOwnerId(): Promise<string> {
  if (cachedOwnerId) return cachedOwnerId;
  inFlight ??= bootstrapOwner().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function bootstrapOwner(): Promise<string> {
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

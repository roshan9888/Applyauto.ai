-- At most one "live" (dispatching/unknown/confirmed) attempt per application.
-- Expressed as a partial unique index since Prisma's schema DSL cannot
-- declare a conditional unique constraint (see docs/DATABASE_DESIGN.md's
-- "attempts" row and prisma/schema.prisma's Attempt model comment).
CREATE UNIQUE INDEX "attempts_application_live_unique"
  ON "attempts" ("applicationId")
  WHERE "status" IN ('dispatching', 'unknown', 'confirmed');

// lib/db.ts reads process.env.DATABASE_URL eagerly at import time, so it must
// only be imported AFTER loadEnvConfig populates process.env — a static
// `import` here would be hoisted ahead of the loadEnvConfig() call below, so
// it is loaded dynamically inside main() instead.
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

// Phase 3 ships one bootstrapped local user, not a login flow — see
// docs/DATABASE_MIGRATION.md and CLAUDE.md's Phase 3 notes.
async function main() {
  const { prisma } = await import("../lib/db");
  try {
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

    console.log(`Seeded local user "${authSubject}" (${user.id}).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

import { loadEnvConfig } from "@next/env";
import { defineConfig, env } from "prisma/config";

// Load .env.local the same way Next.js does, so Migrate/Studio see the same
// DATABASE_URL the app uses — no separate .env file to keep in sync.
loadEnvConfig(process.cwd());

// Used by `prisma migrate`/`prisma db`/`prisma studio` only. Runtime queries
// go through lib/db.ts's @prisma/adapter-pg client instead.
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
  migrations: {
    seed: "tsx prisma/seed.ts",
  },
});

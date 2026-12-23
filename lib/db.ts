import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

function databaseUrl() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is not set — see .env.example.");
  return url;
}

// Cached unconditionally on globalThis: a fresh PrismaClient per hot-reload
// would exhaust Postgres connections in dev, and — since the client is now
// built lazily (see the Proxy below) — the cache must also survive between
// one property access and the next within a single production process,
// where there is no module re-evaluation to otherwise keep it alive.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function getClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    const adapter = new PrismaPg({ connectionString: databaseUrl() });
    globalForPrisma.prisma = new PrismaClient({ adapter });
  }
  return globalForPrisma.prisma;
}

// A Proxy defers reading DATABASE_URL (and constructing the client) until a
// request actually touches the database, instead of at module-import time.
// Next.js's production build imports every route module to collect its
// route-segment config, even though these routes are all dynamic — an eager
// client here would fail that build step whenever DATABASE_URL isn't set in
// the build environment.
export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getClient();
    const value = Reflect.get(client as object, prop);
    // Methods declared directly on PrismaClient ($transaction, $queryRaw,
    // $disconnect, ...) need `this` to be the real client, not this Proxy —
    // bind instead of passing `receiver` through Reflect.get. Namespaced
    // model delegates (prisma.job, prisma.user, ...) are plain objects
    // returned as-is; their own methods are called with the correct `this`
    // once the caller accesses them directly off that real object.
    return typeof value === "function" ? value.bind(client) : value;
  },
});

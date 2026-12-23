import IORedis from "ioredis";

function redisUrl() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) throw new Error("REDIS_URL is not set — see .env.example.");
  return url;
}

// Cached unconditionally on globalThis — see lib/db.ts's identical pattern
// and comment: the cache must survive between one property access and the
// next within a single process, not just across dev hot-reloads. BullMQ also
// relies on the exact same underlying ioredis instance being reused on every
// access (it attaches custom Lua commands to it once); a fresh connection per
// access would silently lose those.
const globalForRedis = globalThis as unknown as { redis?: IORedis };

function getConnection(): IORedis {
  if (!globalForRedis.redis) {
    // Required by BullMQ: it issues its own blocking commands and manages
    // retries itself.
    globalForRedis.redis = new IORedis(redisUrl(), { maxRetriesPerRequest: null });
  }
  return globalForRedis.redis;
}

// Lazy for the same reason lib/db.ts's prisma export is: Next.js's production
// build imports every route module to collect its route-segment config, and
// an eager connection here would fail that step whenever REDIS_URL isn't set
// in the build environment.
export const redisConnection = new Proxy({} as IORedis, {
  get(_target, prop) {
    const connection = getConnection();
    const value = Reflect.get(connection as object, prop);
    // Bind methods to the real connection, not this Proxy — see lib/db.ts's
    // identical pattern and comment for why.
    return typeof value === "function" ? value.bind(connection) : value;
  },
});

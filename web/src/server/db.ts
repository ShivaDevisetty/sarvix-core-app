import "server-only";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Vercel pauses the app between visits, which breaks any connection left open:
 * the next query on it fails. `attachDatabasePool` keeps the app awake until the
 * idle connections have closed, so the idle time is short.
 */
function createVercelPool(connectionString: string): Pool {
  const pool = new Pool({ connectionString, idleTimeoutMillis: 5_000 });
  attachDatabasePool(pool);
  return pool;
}

/**
 * - Vercel (the test site): the plain `pg` driver with a managed pool.
 * - Other Neon hosts (production on Workers): Neon's serverless driver.
 * - Local Docker and CI Postgres: the plain `pg` driver.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  if (process.env.VERCEL) {
    const pool = createVercelPool(connectionString);
    return new PrismaClient({ adapter: new PrismaPg(pool, { disposeExternalPool: true }) });
  }
  const isNeon = new URL(connectionString).hostname.endsWith(".neon.tech");
  const adapter = isNeon
    ? new PrismaNeon({ connectionString })
    : new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

let cached: PrismaClient | undefined;

/** Returns a shared client, or undefined when DATABASE_URL is not set. */
export function getDb(): PrismaClient | undefined {
  const url = process.env.DATABASE_URL;
  if (!url) return undefined;
  cached ??= createPrismaClient(url);
  return cached;
}

/** Like getDb, but throws when DATABASE_URL is missing (routes that need it). */
export function requireDb(): PrismaClient {
  const db = getDb();
  if (!db) throw new Error("DATABASE_URL is not set");
  return db;
}

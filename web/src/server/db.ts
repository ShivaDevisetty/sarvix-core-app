import "server-only";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Neon's serverless driver is used for Neon hosts (production on Workers);
 * the plain `pg` driver is used for local Docker and CI Postgres.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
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

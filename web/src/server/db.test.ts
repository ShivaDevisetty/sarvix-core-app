import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "./db";

const DATABASE_URL = process.env.DATABASE_URL;
const contextKey = Symbol.for("@vercel/request-context");
const globals = globalThis as unknown as Record<symbol, unknown>;

afterEach(() => {
  vi.unstubAllEnvs();
  delete globals[contextKey];
});

describe.skipIf(!DATABASE_URL)("database connections on Vercel", () => {
  it("stays awake until idle connections have closed, then reconnects", { timeout: 20_000 }, async () => {
    const waiting: Promise<unknown>[] = [];
    globals[contextKey] = { get: () => ({ waitUntil: (promise: Promise<unknown>) => waiting.push(promise) }) };
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_URL", "example.test");
    vi.stubEnv("VERCEL_REGION", "iad1");

    const name = `vercel-pool-${crypto.randomUUID()}`;
    const url = new URL(DATABASE_URL!);
    url.searchParams.set("application_name", name);
    const app = createPrismaClient(url.href);
    vi.unstubAllEnvs();
    const observer = createPrismaClient(DATABASE_URL!);
    vi.stubEnv("VERCEL_URL", "example.test");
    vi.stubEnv("VERCEL_REGION", "iad1");
    const open = async () => {
      const [row] = await observer.$queryRaw<{ n: number }[]>`select count(*)::int as n from pg_stat_activity where application_name = ${name}`;
      return row!.n;
    };

    try {
      await Promise.all([app.user.count(), app.user.count()]);
      expect(await open()).toBeGreaterThan(0);
      expect(waiting.length).toBeGreaterThan(0);

      await Promise.all(waiting);
      await vi.waitFor(async () => expect(await open()).toBe(0), { timeout: 2_000 });

      await expect(app.user.count()).resolves.toBeTypeOf("number");
    } finally {
      await Promise.all([app.$disconnect(), observer.$disconnect()]);
    }
  });
});

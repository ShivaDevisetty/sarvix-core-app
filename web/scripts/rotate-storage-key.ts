// Re-seals every stored provider token with the current STORAGE_TOKEN_KEY
// (docs/adr/0019). Run with STORAGE_TOKEN_KEY = new key and
// STORAGE_TOKEN_KEY_OLD = previous key. Prints counts only, never tokens.
//
//   pnpm storage:rotate            re-seal
//   pnpm storage:rotate --check    fail if any token can't be opened
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { open, seal } from "../src/modules/storage/server/crypto";

const check = process.argv.includes("--check");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
if (!process.env.STORAGE_TOKEN_KEY) throw new Error("STORAGE_TOKEN_KEY is not set");
async function main() {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

  const reseal = async (value: string | null) => (value ? seal(await open(value)) : value);

  let storage = 0;
  let calendar = 0;
  let failed = 0;
  for (const row of await db.storageConnection.findMany({ select: { userId: true, refreshToken: true, accessToken: true } })) {
    try {
      const [refreshToken, accessToken] = [await reseal(row.refreshToken), await reseal(row.accessToken)];
      if (!check) await db.storageConnection.update({ where: { userId: row.userId }, data: { refreshToken: refreshToken!, accessToken } });
      storage++;
    } catch {
      failed++;
    }
  }
  for (const row of await db.calendarConnection.findMany({ select: { userId: true, refreshToken: true, accessToken: true } })) {
    try {
      const [refreshToken, accessToken] = [await reseal(row.refreshToken), await reseal(row.accessToken)];
      if (!check) await db.calendarConnection.update({ where: { userId: row.userId }, data: { refreshToken: refreshToken!, accessToken } });
      calendar++;
    } catch {
      failed++;
    }
  }
  // Unfinished sign-ins hold sealed results for a few minutes only: drop them.
  if (!check) await db.storageOAuthState.deleteMany({});
  console.log(`${check ? "Checked" : "Re-sealed"}: ${storage} storage connections, ${calendar} calendar connections. Failed: ${failed}.`);
  await db.$disconnect();
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

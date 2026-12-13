// Fictional sample data for the TEST workflow and Playwright (docs/adr/0019).
// Creates several accounts so account isolation can be checked. Refuses to
// run against production. The password comes from SEED_PASSWORD and is never
// printed.
//
//   SEED_PASSWORD=... pnpm seed:test
import { createAuth } from "../src/modules/auth/server/auth";
import { ensureDefaultPlans } from "../src/modules/membership/server/membership";
import { requireDb } from "../src/server/db";

export const SEED_ACCOUNTS = [
  { email: "alex@example.test", name: "Alex Sample" },
  { email: "sam@example.test", name: "Sam Sample" },
  { email: "admin@example.test", name: "Admin Sample", admin: true },
] as const;

if (process.env.APP_ENV === "production") throw new Error("Refusing to seed: APP_ENV is production");
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1|postgres)(:\d+)?\//.test(url) && process.env.SEED_ALLOW_REMOTE !== "1") {
  throw new Error("Refusing to seed: DATABASE_URL is not a local or CI database (set SEED_ALLOW_REMOTE=1 for a TEST database)");
}
const password = process.env.SEED_PASSWORD;
if (!password || password.length < 12) throw new Error("Set SEED_PASSWORD (12+ characters)");
process.env.BETTER_AUTH_SECRET ??= "seed-only-secret-not-used-anywhere-else-01";
process.env.HIBP = "off";
process.env.RATE_LIMIT = "off"; // seeding signs up several accounts at once
process.env.REGISTRATION_MODE = "open";

async function main() {
  const db = requireDb();
  const auth = createAuth(db);
  await ensureDefaultPlans(db);

  const day = (offset: number) => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offset);
    return d;
  };

  for (const account of SEED_ACCOUNTS) {
    const existing = await db.user.findUnique({ where: { email: account.email } });
    if (existing) await db.user.delete({ where: { id: existing.id } });
    const res = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ name: account.name, email: account.email, password }),
      }),
    );
    if (res.status !== 200) throw new Error(`Sign-up failed for ${account.email}: ${res.status}`);
    const user = await db.user.update({
      where: { email: account.email },
      data: { emailVerified: true, ...("admin" in account && account.admin ? { role: "admin" } : {}) },
    });
    await db.userSettings.update({ where: { userId: user.id }, data: { onboardingCompletedAt: new Date(), country: "GB", timeZone: "Europe/London", currency: "GBP" } });

    const first = account.name.split(" ")[0];
    await db.note.createMany({
      data: [
        { userId: user.id, title: `${first}'s shopping list`, body: "- Bread\n- Tea\n- Stamps", pinned: true },
        { userId: user.id, title: "Book ideas", body: "Something about lighthouses." },
      ],
    });
    await db.task.createMany({
      data: [
        { userId: user.id, title: "Renew library card", dueDate: day(2), priority: "medium" },
        { userId: user.id, title: "Water the plants", myDayDate: day(0) },
        { userId: user.id, title: "Sort old photos", completedAt: new Date() },
      ],
    });
    const calendar = await db.calendar.create({ data: { userId: user.id, name: "Personal", isDefault: true } });
    const start = day(1);
    start.setUTCHours(10);
    await db.event.create({
      data: {
        userId: user.id,
        calendarId: calendar.id,
        title: "Dentist (sample)",
        timeZone: "Europe/London",
        startDate: day(1),
        startTime: "10:00",
        endDate: day(1),
        endTime: "10:30",
        startsAt: start,
        endsAt: new Date(start.getTime() + 30 * 60_000),
      },
    });
  }

  console.log(`Seeded ${SEED_ACCOUNTS.length} fictional accounts: ${SEED_ACCOUNTS.map((a) => a.email).join(", ")}`);
  await db.$disconnect();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

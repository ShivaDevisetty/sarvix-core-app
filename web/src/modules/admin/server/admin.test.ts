import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";
import { requireDb } from "@/server/db";
import * as Config from "@/app/api/v1/admin/config/route";
import * as Dashboard from "@/app/api/v1/admin/dashboard/route";
import * as Plan from "@/app/api/v1/admin/plans/[key]/route";
import * as Status from "@/app/api/v1/admin/users/[id]/status/route";
import * as Grant from "@/app/api/v1/admin/users/[id]/membership/route";
import * as Users from "@/app/api/v1/admin/users/route";
import * as Notes from "@/app/api/v1/notes/route";

let admin: TestAccount;
let person: TestAccount;

beforeAll(async () => {
  admin = await createTestAccount("admin");
  person = await createTestAccount("person");
});
afterAll(async () => {
  await requireDb().adminAuditLog.deleteMany({ where: { adminId: admin.userId } });
  await requireDb().appConfig.deleteMany({ where: { key: "main" } });
  await deleteTestAccounts(admin, person);
});

const makeAdmin = (twoFactor: boolean) =>
  requireDb().user.update({ where: { id: admin.userId }, data: { role: "admin", twoFactorEnabled: twoFactor } });

describe("admin console", () => {
  it("is hidden (404) from people who aren't admins", async () => {
    const res = await Dashboard.GET(person.req("/api/v1/admin/dashboard"), ctx());
    expect(res.status).toBe(404);
  });

  it("needs two-step verification", async () => {
    await makeAdmin(false);
    const res = await Dashboard.GET(admin.req("/api/v1/admin/dashboard"), ctx());
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("admin_2fa_required");
  });

  it("ADMIN_EMAILS makes an account admin and the bootstrap is audited", async () => {
    await requireDb().user.update({ where: { id: admin.userId }, data: { role: "user", twoFactorEnabled: true } });
    process.env.ADMIN_EMAILS = `someone@example.test, ${admin.email.toUpperCase()}`;
    try {
      const res = await Dashboard.GET(admin.req("/api/v1/admin/dashboard"), ctx());
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.accounts).toBeGreaterThanOrEqual(2);
      expect(Object.keys(body).sort()).toEqual(["accounts", "admins", "byPlan", "disabled", "newLast30Days"]);
    } finally {
      delete process.env.ADMIN_EMAILS;
    }
    expect(await requireDb().adminAuditLog.count({ where: { adminId: admin.userId, action: "admin.bootstrap" } })).toBe(1);
  });

  it("lists accounts without any content, and every action is audited", async () => {
    await makeAdmin(true);
    const list = await Users.GET(admin.req(`/api/v1/admin/users?q=${encodeURIComponent(person.email)}`), ctx());
    const { users } = await list.json();
    expect(users).toHaveLength(1);
    expect(Object.keys(users[0]).sort()).toEqual(["createdAt", "email", "endsAt", "id", "plan", "role", "source", "status", "twoFactor"]);

    const grant = await Grant.PUT(
      admin.req(`/api/v1/admin/users/${person.userId}/membership`, { method: "PUT", body: { plan: "premium", source: "complimentary" } }),
      ctx({ id: person.userId }),
    );
    expect(grant.status).toBe(200);
    expect((await requireDb().userMembership.findUnique({ where: { userId: person.userId } }))?.planKey).toBe("premium");
    const actions = (await requireDb().adminAuditLog.findMany({ where: { adminId: admin.userId } })).map((r) => r.action);
    expect(actions).toContain("membership.grant");
  });

  it("turning an account off signs it out and refuses its requests", async () => {
    await makeAdmin(true);
    const off = await Status.PUT(admin.req(`/api/v1/admin/users/${person.userId}/status`, { method: "PUT", body: { disabled: true } }), ctx({ id: person.userId }));
    expect(off.status).toBe(200);
    expect(await requireDb().session.count({ where: { userId: person.userId } })).toBe(0);
    const res = await Notes.GET(person.req("/api/v1/notes"), ctx());
    expect([401, 403]).toContain(res.status);
    await Status.PUT(admin.req(`/api/v1/admin/users/${person.userId}/status`, { method: "PUT", body: { disabled: false } }), ctx({ id: person.userId }));
    const self = await Status.PUT(admin.req(`/api/v1/admin/users/${admin.userId}/status`, { method: "PUT", body: { disabled: true } }), ctx({ id: admin.userId }));
    expect(self.status).toBe(409);
  });

  it("checkout can't be turned on unless billing is enabled on the server", async () => {
    await makeAdmin(true);
    const res = await Config.PATCH(admin.req("/api/v1/admin/config", { method: "PATCH", body: { checkoutEnabled: true } }), ctx());
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("billing_disabled");
    const ok = await Config.PATCH(admin.req("/api/v1/admin/config", { method: "PATCH", body: { registration: "invite" } }), ctx());
    expect((await ok.json()).effectiveRegistration).toBe("invite");
  });

  it("plan edits refuse unknown feature keys", async () => {
    await makeAdmin(true);
    const res = await Plan.PATCH(
      admin.req("/api/v1/admin/plans/premium", { method: "PATCH", body: { entitlements: { features: { "made.up": true }, limits: {} } } }),
      ctx({ key: "premium" }),
    );
    expect(res.status).toBe(400);
  });
});

describe("no admin route can read module data", () => {
  const MODULE_MODELS = [
    "note", "task", "calendar", "event", "reminder", "storedFile", "folder", "fileLink", "storageConnection",
    "vault", "vaultItem", "vaultCollection", "vaultEvent", "vaultDevice", "idDocument",
    "fitnessExercise", "workoutRoutine", "workoutSession", "food", "foodEntry", "savedMeal", "waterEntry", "dietPeriod",
    "activityDay", "bodyEntry", "healthReport", "healthConnection", "place", "trip", "tripExpense",
    "milestone", "goal", "lifeChapter", "skill", "annualReview", "calendarConnection", "externalEventLink",
  ];
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
  const sources = [
    ...files(join(process.cwd(), "src/app/api/v1/admin")),
    join(process.cwd(), "src/modules/admin/server/admin.ts"),
  ];

  it.each(sources.map((s) => [s.replace(process.cwd(), "")]))("%s", (rel) => {
    const text = readFileSync(join(process.cwd(), rel), "utf8");
    for (const m of MODULE_MODELS) expect(text, `${rel} uses db.${m}`).not.toMatch(new RegExp(`\\.${m}\\.`));
    expect(text).not.toMatch(/@\/modules\/(notes|todo|calendar|storage|files|vault|ids|fitness|travel|journey)\//);
  });
});

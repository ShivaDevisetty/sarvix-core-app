import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";
import { requireDb } from "@/server/db";
import * as MembershipRoute from "@/app/api/v1/me/membership/route";
import * as NotesRoute from "@/app/api/v1/notes/route";
import { entitlementsOf, publicPlans, grantMembership, hasFeature, invalidatePlans, membershipOf, revokeMembership } from "./membership";

let a: TestAccount;

beforeAll(async () => {
  a = await createTestAccount("membership");
});
afterAll(() => deleteTestAccounts(a));
afterEach(async () => {
  // Put Free back the way the defaults have it.
  const db = requireDb();
  const free = await db.plan.findUnique({ where: { key: "free" } });
  if (free) {
    const e = entitlementsOf(free);
    await db.plan.update({ where: { key: "free" }, data: { entitlements: { features: { ...e.features, notes: true }, limits: e.limits } } });
  }
  invalidatePlans();
});

describe("entitlements", () => {
  it("fail closed: unknown, missing and unreadable keys include nothing", () => {
    const e = { features: { notes: true }, limits: {} };
    expect(hasFeature(e, "notes")).toBe(true);
    expect(hasFeature(e, "vault")).toBe(false);
    expect(hasFeature({ features: { notes: true, "made.up": true } as Record<string, boolean>, limits: {} }, "made.up")).toBe(false);
    expect(entitlementsOf({ entitlements: { features: { notes: "yes" } } })).toEqual({ features: {}, limits: {} });
    expect(entitlementsOf({ entitlements: { features: { "made.up": true }, limits: {} } })).toEqual({ features: {}, limits: {} });
  });

  it("new accounts are on Free, which includes every module built so far", async () => {
    const res = await MembershipRoute.GET(a.req("/api/v1/me/membership"), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.plan.key).toBe("free");
    expect(body.source).toBe("free");
    expect(body.plan.features.every((f: { included: boolean }) => f.included)).toBe(true);
    expect(body.checkoutEnabled).toBe(false);
    expect(body.billingHistory).toEqual([]);
  });

  it("the public plan list needs no sign-in and checkout stays off", async () => {
    const body = await publicPlans(requireDb());
    expect(body.plans.map((p: { key: string }) => p.key)).toEqual(expect.arrayContaining(["free", "premium"]));
    expect(body.checkoutEnabled).toBe(false);
  });

  it("choosing a paid plan is refused until checkout exists; Free is recorded", async () => {
    const paid = await MembershipRoute.POST(a.req("/api/v1/me/membership", { method: "POST", body: { plan: "premium" } }), ctx());
    expect(paid.status).toBe(409);
    const free = await MembershipRoute.POST(a.req("/api/v1/me/membership", { method: "POST", body: { plan: "free" } }), ctx());
    expect(free.status).toBe(200);
    expect(await requireDb().membershipEvent.count({ where: { userId: a.userId, kind: "chosen" } })).toBe(1);
  });

  it("a plan without a feature refuses adding but keeps reading", async () => {
    const db = requireDb();
    const note = await NotesRoute.POST(a.req("/api/v1/notes", { method: "POST", body: { title: "Before", body: "" } }), ctx());
    expect(note.status).toBe(201);
    const free = await db.plan.findUniqueOrThrow({ where: { key: "free" } });
    const e = entitlementsOf(free);
    await db.plan.update({ where: { key: "free" }, data: { entitlements: { features: { ...e.features, notes: false }, limits: e.limits } } });
    invalidatePlans();

    const blocked = await NotesRoute.POST(a.req("/api/v1/notes", { method: "POST", body: { title: "After", body: "" } }), ctx());
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("feature_unavailable");
    const list = await NotesRoute.GET(a.req("/api/v1/notes"), ctx());
    expect(list.status).toBe(200);
  });

  it("a granted trial ends by itself and the person is told", async () => {
    const db = requireDb();
    await grantMembership(db, a.userId, { plan: "premium", source: "trial", endsAt: new Date(Date.now() + 60_000).toISOString() }, a.userId);
    expect((await membershipOf(db, a.userId)).planKey).toBe("premium");
    const later = new Date(Date.now() + 120_000);
    expect((await membershipOf(db, a.userId, later)).planKey).toBe("free");
    const kinds = (await db.membershipEvent.findMany({ where: { userId: a.userId }, orderBy: { createdAt: "asc" } })).map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(["granted", "expired"]));
    expect(await db.notification.count({ where: { userId: a.userId, title: "Your membership has ended" } })).toBe(1);
  });

  it("a trial needs an end date in the future; revoking returns to Free", async () => {
    const db = requireDb();
    await expect(grantMembership(db, a.userId, { plan: "premium", source: "trial" }, a.userId)).rejects.toThrow(/end date/);
    await grantMembership(db, a.userId, { plan: "premium", source: "complimentary" }, a.userId);
    await revokeMembership(db, a.userId, a.userId);
    expect((await membershipOf(db, a.userId)).planKey).toBe("free");
  });
});

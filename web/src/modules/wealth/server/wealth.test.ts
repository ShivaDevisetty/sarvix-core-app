import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";

type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>;
const call = async (h: Handler, req: Request, params: Record<string, string> = {}) => {
  const res = await h(req, ctx(params) as never);
  return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
};

describe.skipIf(!process.env.DATABASE_URL)("Wealth API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let db: import("@/generated/prisma/client").PrismaClient;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: Record<string, any> = {};
  let bank: string;
  let today: string;
  const go = (route: string, method: string, acc: TestAccount, path: string, body?: unknown, params: Record<string, string> = {}) =>
    call(r[route][method] as Handler, acc.req(`/api/v1/${path}`, { method, body }), params);

  beforeAll(async () => {
    [a, b] = await Promise.all([createTestAccount("wealth-a"), createTestAccount("wealth-b")]);
    db = (await import("@/server/db")).requireDb();
    await db.userSettings.updateMany({ where: { userId: { in: [a.userId, b.userId] } }, data: { timeZone: "UTC", currency: "INR", country: "IN" } });
    const routes: Record<string, string> = {
      accounts: "cashflow/accounts",
      transactions: "cashflow/transactions",
      manual: "cashflow/rates/manual",
      overview: "wealth/overview",
      assets: "wealth/assets",
      asset: "wealth/assets/[id]",
      valuations: "wealth/assets/[id]/valuations",
      liabilities: "wealth/liabilities",
      goals: "wealth/goals",
      milestone: "wealth/goals/[id]/milestone",
      snapshots: "wealth/snapshots",
      export: "wealth/export",
    };
    for (const [k, p] of Object.entries(routes)) r[k] = await import(/* @vite-ignore */ `@/app/api/v1/${p}/route`);
    today = new Date().toISOString().slice(0, 10);
    bank = (await go("accounts", "POST", a, "cashflow/accounts", { name: "Bank", type: "bank", currency: "INR", openingMinor: "10000000" })).body.id;
    await go("accounts", "POST", a, "cashflow/accounts", { name: "Card", type: "credit_card", currency: "INR", openingMinor: "-500000" });
  });
  afterAll(() => deleteTestAccounts(a, b));

  it("adds up net worth without counting anything twice", async () => {
    await go("transactions", "POST", a, "cashflow/transactions", { type: "lent", date: today, accountId: bank, amountMinor: "100000", counterparty: "Sam" });
    await go("transactions", "POST", a, "cashflow/transactions", { type: "borrowed", date: today, accountId: bank, amountMinor: "5000000", counterparty: "Uncle" });
    const gold = await go("assets", "POST", a, "wealth/assets", { name: "Gold coins", type: "gold", currency: "INR", valueMinor: "20000000" });
    expect(gold.status).toBe(201);
    expect(gold.body).toMatchObject({ valueMinor: "20000000", valueDate: today });
    // The bank account is also listed as an asset: it must not count again.
    const linked = await go("assets", "POST", a, "wealth/assets", { name: "Salary account", type: "cash", currency: "INR", liquid: true, accountId: bank });
    expect(linked.body.valueMinor).toBe("14900000");
    await go("liabilities", "POST", a, "wealth/liabilities", { name: "Advance tax", type: "tax", currency: "INR", balanceMinor: "1000000", asOf: today });

    const o = await go("overview", "GET", a, "wealth/overview");
    expect(o.status).toBe(200);
    expect(o.body).toMatchObject({
      currency: "INR",
      assetsMinor: "35000000", // bank 149,000 + gold 200,000 + owed to you 1,000
      liabilitiesMinor: "6500000", // card 5,000 + loan 50,000 + tax 10,000
      totalMinor: "28500000",
      liquidMinor: "8400000",
      missingRates: [],
    });
    expect(o.body.byType.map((x: { key: string }) => x.key)).toEqual(["gold", "bank", "receivable"]);
    expect(o.body.owed).toEqual(
      expect.arrayContaining([
        { key: "cards", label: "Cards and overdrafts", amountMinor: "500000" },
        { key: "debt", label: "Loans and debts", amountMinor: "5000000" },
        { key: "tax", label: "Tax due", amountMinor: "1000000" },
      ]),
    );
    expect(o.body.history.at(-1)).toMatchObject({ totalMinor: "28500000" });
  });

  it("asks for a rate for an asset in another currency", async () => {
    await go("assets", "POST", a, "wealth/assets", { name: "US shares", type: "investment", currency: "USD", valueMinor: "100000" });
    let o = await go("overview", "GET", a, "wealth/overview");
    expect(o.body.missingRates).toEqual(["USD"]);
    expect(o.body.totalMinor).toBe("28500000");
    await go("manual", "POST", a, "cashflow/rates/manual", { from: "USD", to: "INR", rate: "80", validFrom: "2020-01-01" });
    o = await go("overview", "GET", a, "wealth/overview");
    expect(o.body.missingRates).toEqual([]);
    expect(o.body.totalMinor).toBe("36500000");
    expect(o.body.byCurrency.map((x: { key: string }) => x.key)).toEqual(["INR", "USD"]);
  });

  it("keeps valuation history and refuses one on a linked asset", async () => {
    const asset = (await go("assets", "GET", a, "wealth/assets")).body.items;
    const gold = asset.find((x: { name: string }) => x.name === "Gold coins");
    const linked = asset.find((x: { accountId: string | null }) => x.accountId);
    const v = await go("valuations", "POST", a, `wealth/assets/${gold.id}/valuations`, { date: "2020-01-01", valueMinor: "10000000" }, { id: gold.id });
    expect(v.status).toBe(201);
    expect(v.body.valuations.map((x: { date: string }) => x.date)).toEqual(["2020-01-01", today]);
    expect(v.body.valueMinor).toBe("20000000");
    const no = await go("valuations", "POST", a, `wealth/assets/${linked.id}/valuations`, { date: today, valueMinor: "1" }, { id: linked.id });
    expect(no.status).toBe(409);
  });

  it("marks a goal reached and adds it to My Journey once", async () => {
    const g = await go("goals", "POST", a, "wealth/goals", { name: "First 2.5 lakh", kind: "net_worth", currency: "INR", targetMinor: "25000000" });
    expect(g.body).toMatchObject({ pct: 100 });
    expect(g.body.achievedAt).not.toBeNull();
    const far = await go("goals", "POST", a, "wealth/goals", { name: "One crore", kind: "liquid", currency: "INR", targetMinor: "1000000000", targetDate: "2035-01-01" });
    expect(far.body).toMatchObject({ achievedAt: null, currentMinor: "8400000", pct: 0 });
    const m1 = await go("milestone", "POST", a, `wealth/goals/${g.body.id}/milestone`, {}, { id: g.body.id });
    const m2 = await go("milestone", "POST", a, `wealth/goals/${g.body.id}/milestone`, {}, { id: g.body.id });
    expect(m1.body.milestoneId).toBeTruthy();
    expect(m2.body.milestoneId).toBe(m1.body.milestoneId);
    const row = await db.milestone.findFirst({ where: { id: m1.body.milestoneId } });
    expect(row?.data).toMatchObject({ kind: "financial", status: "past", source: { type: "cashflow", id: g.body.id } });
  });

  it("takes one snapshot a month", async () => {
    const { runSnapshots } = await import("./wealth");
    const s = await go("snapshots", "POST", a, "wealth/snapshots", {});
    expect(s.status).toBe(201);
    expect(s.body.month).toBe(`${today.slice(0, 8)}01`);
    await runSnapshots(db);
    await runSnapshots(db);
    expect(await db.netWorthSnapshot.count({ where: { userId: a.userId } })).toBe(1);
    const x = await go("export", "GET", a, "wealth/export");
    expect(x.body.snapshots).toHaveLength(1);
    expect(x.body.assets.length).toBe(3);
  });

  it("keeps wealth to its owner", async () => {
    const theirs = await go("overview", "GET", b, "wealth/overview");
    expect(theirs.body).toMatchObject({ totalMinor: "0", byType: [] });
    const gold = (await go("assets", "GET", a, "wealth/assets")).body.items[0];
    expect((await go("asset", "GET", b, `wealth/assets/${gold.id}`, undefined, { id: gold.id })).status).toBe(404);
    expect((await go("assets", "POST", b, "wealth/assets", { name: "x", type: "cash", currency: "INR", accountId: bank })).status).toBe(404);
  });
});

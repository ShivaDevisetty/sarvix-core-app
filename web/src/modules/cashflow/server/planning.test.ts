import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestAccount,
  ctx,
  deleteTestAccounts,
  type TestAccount,
} from "@/test/accounts";

type Handler = (
  req: Request,
  c: { params: Promise<never> },
) => Promise<Response>;
const call = async (
  h: Handler,
  req: Request,
  params: Record<string, string> = {},
) => {
  const res = await h(req, ctx(params) as never);
  return {
    status: res.status,
    body: res.status === 204 ? null : await res.json().catch(() => null),
  };
};
const R = "@/app/api/v1/cashflow";

describe.skipIf(!process.env.DATABASE_URL)("Cashflow planning API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let db: import("@/generated/prisma/client").PrismaClient;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: Record<string, any> = {};
  let bank: string;
  let food: string;
  let fun: string;
  let today: string;

  const req = (
    acc: TestAccount,
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ) => acc.req(`/api/v1/cashflow/${path}`, { method, body, headers });
  const go = (
    route: string,
    method: string,
    acc: TestAccount,
    path: string,
    body?: unknown,
    params: Record<string, string> = {},
    headers?: Record<string, string>,
  ) =>
    call(
      r[route][method] as Handler,
      req(acc, method, path, body, headers),
      params,
    );
  const addDays = (d: string, n: number) =>
    new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000)
      .toISOString()
      .slice(0, 10);

  beforeAll(async () => {
    [a, b] = await Promise.all([
      createTestAccount("plan-a"),
      createTestAccount("plan-b"),
    ]);
    db = (await import("@/server/db")).requireDb();
    await db.userSettings.updateMany({
      where: { userId: { in: [a.userId, b.userId] } },
      data: { timeZone: "UTC", currency: "INR", country: "IN" },
    });
    for (const p of [
      "accounts",
      "categories",
      "transactions",
      "budgets",
      "budgets/[id]",
      "budgets/[id]/move",
      "bills",
      "bills/[id]",
      "occurrences/[id]/pay",
      "occurrences/[id]/skip",
      "debts",
      "debts/[id]",
      "debts/[id]/schedule",
      "debts/[id]/reminder",
      "debts/payoff",
      "safe-to-spend",
      "afford",
      "funds",
      "pay-schedules",
      "forecast",
    ]) {
      r[p] = await import(/* @vite-ignore */ `${R}/${p}/route`);
    }
    today = new Date().toISOString().slice(0, 10);
    const acc = await go("accounts", "POST", a, "accounts", {
      name: "Bank",
      type: "bank",
      currency: "INR",
      openingMinor: "10000000",
    });
    bank = acc.body.id;
    const cats = (
      await go("categories", "GET", a, "categories")
    ).body.items.filter(
      (c: { kind: string; parentId: string | null }) =>
        c.kind === "expense" && !c.parentId,
    );
    [food, fun] = [cats[0].id, cats[1].id];
  });
  afterAll(() => deleteTestAccounts(a, b));

  it("tracks a monthly budget, moves money between lines, and alerts once at 80%", async () => {
    const created = await go("budgets", "POST", a, "budgets", {
      name: "Home",
      cycle: "monthly",
      startDay: 1,
      currency: "INR",
      lines: [
        { categoryId: food, amountMinor: "100000" },
        { categoryId: fun, amountMinor: "50000" },
      ],
    });
    expect(created.status).toBe(201);
    const id = created.body.id;
    await go("transactions", "POST", a, "transactions", {
      type: "expense",
      date: today,
      accountId: bank,
      amountMinor: "90000",
      categoryId: food,
    });
    await go("transactions", "POST", a, "transactions", {
      type: "expense",
      date: today,
      accountId: bank,
      amountMinor: "35000",
      categoryId: fun,
    });
    const st = await go("budgets/[id]", "GET", a, `budgets/${id}`, undefined, {
      id,
    });
    expect(st.body.total).toMatchObject({
      planned: "150000",
      spent: "125000",
      remaining: "25000",
    });
    const foodLine = st.body.lines.find(
      (l: { categoryId: string }) => l.categoryId === food,
    );
    const funLine = st.body.lines.find(
      (l: { categoryId: string }) => l.categoryId === fun,
    );
    expect(foodLine.pct).toBe(90);
    const moved = await go(
      "budgets/[id]/move",
      "POST",
      a,
      `budgets/${id}/move`,
      {
        fromLineId: funLine.lineId,
        toLineId: foodLine.lineId,
        amountMinor: "10000",
      },
      { id },
    );
    const after = moved.body.lines.find(
      (l: { categoryId: string }) => l.categoryId === food,
    );
    expect(after).toMatchObject({ planned: "110000", movedIn: "10000" });
    const alerts = await db.notification.findMany({
      where: { userId: a.userId, sourceType: "cash_budget" },
    });
    expect(alerts).toHaveLength(1);
    await go("transactions", "POST", a, "transactions", {
      type: "expense",
      date: today,
      accountId: bank,
      amountMinor: "100",
      categoryId: food,
    });
    expect(
      await db.notification.count({
        where: { userId: a.userId, sourceType: "cash_budget" },
      }),
    ).toBe(1);
  });

  it("carries unspent money into the next cycle", async () => {
    const { periodOf } = await import("./planning");
    const created = await go("budgets", "POST", a, "budgets", {
      name: "Rollover",
      cycle: "monthly",
      startDay: 1,
      currency: "INR",
      carryForward: true,
      lines: [{ categoryId: fun, amountMinor: "40000", rollover: true }],
    });
    // Pretend the budget began last cycle.
    const prev = periodOf(
      { cycle: "monthly", startDay: 1, startDate: null, endDate: null },
      addDays(`${today.slice(0, 8)}01`, -1),
    );
    await db.budget.update({
      where: { id: created.body.id },
      data: { createdAt: new Date(`${prev.start}T12:00:00Z`) },
    });
    await go("transactions", "POST", a, "transactions", {
      type: "expense",
      date: prev.start,
      accountId: bank,
      amountMinor: "15000",
      categoryId: fun,
    });
    const st = await go(
      "budgets/[id]",
      "GET",
      a,
      `budgets/${created.body.id}`,
      undefined,
      { id: created.body.id },
    );
    expect(st.body.lines[0].carriedIn).toBe("25000");
    expect(st.body.lines[0].planned).toBe("65000");
  });

  it("records a bill payment once, even when the request is replayed", async () => {
    const bill = await go("bills", "POST", a, "bills", {
      name: "Internet",
      kind: "bill",
      currency: "INR",
      amountMinor: "99900",
      frequency: "monthly",
      nextDue: today,
      accountId: bank,
      reminderDays: 2,
    });
    expect(bill.status).toBe(201);
    const occ = bill.body.occurrences.find(
      (o: { dueDate: string }) => o.dueDate === today,
    );
    expect(occ).toMatchObject({ status: "unpaid", expectedMinor: "99900" });
    const key = { "idempotency-key": "op-bill-pay-replay-01" };
    const p1 = await go(
      "occurrences/[id]/pay",
      "POST",
      a,
      `occurrences/${occ.id}/pay`,
      { date: today },
      { id: occ.id },
      key,
    );
    const p2 = await go(
      "occurrences/[id]/pay",
      "POST",
      a,
      `occurrences/${occ.id}/pay`,
      { date: today },
      { id: occ.id },
      key,
    );
    expect(p1.status).toBe(201);
    expect(p2.body.id).toBe(p1.body.id);
    expect(
      await db.txn.count({
        where: { userId: a.userId, billOccurrenceId: occ.id },
      }),
    ).toBe(1);
    const fresh = await go(
      "bills/[id]",
      "GET",
      a,
      `bills/${bill.body.id}`,
      undefined,
      { id: bill.body.id },
    );
    expect(
      fresh.body.occurrences.find((o: { id: string }) => o.id === occ.id),
    ).toMatchObject({ status: "paid", paidMinor: "99900" });
    // Upcoming occurrences are on the calendar with generic export titles.
    const events = await db.event.findMany({
      where: { userId: a.userId, sourceType: "bill_due" },
    });
    expect(events.length).toBeGreaterThan(0);
    expect(events.some((e) => e.sourceId === `${bill.body.id}:${occ.id}`)).toBe(
      false,
    ); // paid, so no reminder
  });

  it("deleting the payment makes the bill unpaid again", async () => {
    const bill = await go("bills", "POST", a, "bills", {
      name: "Gym",
      kind: "subscription",
      currency: "INR",
      amountMinor: "150000",
      frequency: "monthly",
      nextDue: today,
      accountId: bank,
    });
    const occ = bill.body.occurrences[0];
    const paid = await go(
      "occurrences/[id]/pay",
      "POST",
      a,
      `occurrences/${occ.id}/pay`,
      { date: today, amountMinor: "50000" },
      { id: occ.id },
    );
    expect(paid.body.type).toBe("subscription");
    let st = (
      await go("bills/[id]", "GET", a, `bills/${bill.body.id}`, undefined, {
        id: bill.body.id,
      })
    ).body.occurrences[0];
    expect(st.status).toBe("partial");
    const { deleteTxn } = await import("./ledger");
    await deleteTxn(db, a.userId, paid.body.id);
    st = (
      await go("bills/[id]", "GET", a, `bills/${bill.body.id}`, undefined, {
        id: bill.body.id,
      })
    ).body.occurrences[0];
    expect(st).toMatchObject({ status: "unpaid", paidMinor: "0" });
  });

  it("works out a debt's schedule, a payoff plan and a reminder", async () => {
    const debt = await go("debts", "POST", a, "debts", {
      direction: "borrowed",
      counterparty: "Car loan",
      currency: "INR",
      principalMinor: "50000000",
      startDate: today,
      method: "reducing",
      ratePct: "9",
      termMonths: 60,
    });
    expect(debt.status).toBe(201);
    expect(debt.body.emiMinor).toBe("1037918");
    const sch = await go(
      "debts/[id]/schedule",
      "GET",
      a,
      `debts/${debt.body.id}/schedule`,
      undefined,
      { id: debt.body.id },
    );
    expect(sch.body.rows).toHaveLength(60);
    expect(sch.body.rows.at(-1).balanceMinor).toBe("0");
    const card = await go("debts", "POST", a, "debts", {
      direction: "borrowed",
      counterparty: "Card",
      currency: "INR",
      principalMinor: "2000000",
      startDate: today,
      method: "reducing",
      ratePct: "36",
      termMonths: 12,
    });
    const plan = await go("debts/payoff", "POST", a, "debts/payoff", {
      strategy: "avalanche",
      budgetMinor: "2000000",
    });
    expect(plan.body.order[0].id).toBe(card.body.id);
    expect(plan.body.months).toBeGreaterThan(0);
    const low = await go("debts/payoff", "POST", a, "debts/payoff", {
      strategy: "snowball",
      budgetMinor: "100",
    });
    expect(low.body.months).toBeNull();
    const lent = await go("debts", "POST", a, "debts", {
      direction: "lent",
      counterparty: "Ravi",
      currency: "INR",
      principalMinor: "200000",
      startDate: today,
      method: "none",
    });
    const msg = await go(
      "debts/[id]/reminder",
      "POST",
      a,
      `debts/${lent.body.id}/reminder`,
      {},
      { id: lent.body.id },
    );
    expect(msg.body.text).toContain("Ravi");
    expect(msg.body.text).toContain("2,000.00");
  });

  it("refuses to delete a debt that has entries", async () => {
    const loan = await go("transactions", "POST", a, "transactions", {
      type: "lent",
      date: today,
      accountId: bank,
      amountMinor: "1000",
      counterparty: "Mia",
    });
    const del = await go(
      "debts/[id]",
      "DELETE",
      a,
      `debts/${loan.body.debtId}`,
      undefined,
      { id: loan.body.debtId },
    );
    expect(del.status).toBe(409);
  });

  it("answers safe to spend and affordability after bills and savings", async () => {
    await go("funds", "POST", a, "funds", {
      name: "Emergency",
      kind: "emergency",
      currency: "INR",
      targetMinor: "50000000",
      monthlyMinor: "500000",
    });
    await go("pay-schedules", "POST", a, "pay-schedules", {
      name: "Salary",
      currency: "INR",
      amountMinor: "8000000",
      frequency: "monthly",
      nextDate: addDays(today, 10),
    });
    const s = await go("safe-to-spend", "GET", a, "safe-to-spend");
    expect(s.body.until).toBe(addDays(today, 10));
    expect(BigInt(s.body.safeMinor)).toBe(
      BigInt(s.body.availableMinor) -
        BigInt(s.body.billsDueMinor) -
        BigInt(s.body.fundsDueMinor),
    );
    const yes = await go("afford", "POST", a, "afford", { amountMinor: "100" });
    expect(yes.body.affordable).toBe(true);
    const no = await go("afford", "POST", a, "afford", {
      amountMinor: "999999999999",
    });
    expect(no.body.affordable).toBe(false);
    const f = await go("forecast", "GET", a, "forecast");
    expect(f.body.months).toHaveLength(3);
  });

  it("keeps budgets, bills and debts to their owner", async () => {
    const mine = await go("budgets", "GET", a, "budgets");
    const id = mine.body.items[0].budget.id;
    expect(
      (await go("budgets/[id]", "GET", b, `budgets/${id}`, undefined, { id }))
        .status,
    ).toBe(404);
    expect((await go("bills", "GET", b, "bills")).body.items).toHaveLength(0);
    expect((await go("debts", "GET", b, "debts")).body.items).toHaveLength(0);
  });

  it("records automatic bills from the hourly job and flags overdue ones once", async () => {
    const { runBills } = await import("./planning");
    const auto = await go("bills", "POST", a, "bills", {
      name: "Rent",
      kind: "bill",
      currency: "INR",
      amountMinor: "2500000",
      frequency: "monthly",
      nextDue: addDays(today, -1),
      accountId: bank,
      autoRecord: true,
    });
    const manual = await go("bills", "POST", a, "bills", {
      name: "Water",
      kind: "bill",
      currency: "INR",
      amountMinor: "50000",
      frequency: "monthly",
      nextDue: addDays(today, -2),
    });
    await runBills(db);
    await runBills(db);
    const autoOcc = await db.billOccurrence.findFirst({
      where: {
        billId: auto.body.id,
        dueDate: new Date(`${addDays(today, -1)}T00:00:00Z`),
      },
    });
    expect(autoOcc?.status).toBe("paid");
    expect(
      await db.txn.count({ where: { billOccurrenceId: autoOcc!.id } }),
    ).toBe(1);
    const late = await db.notification.findMany({
      where: { userId: a.userId, sourceType: "bill_overdue" },
    });
    expect(late.filter((n) => n.link?.includes(manual.body.id))).toHaveLength(
      1,
    );
  });
});

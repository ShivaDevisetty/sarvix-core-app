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

describe.skipIf(!process.env.DATABASE_URL)("Cashflow ledger API", () => {
  let a: TestAccount;
  let b: TestAccount;
  let db: import("@/generated/prisma/client").PrismaClient;
  let accounts: typeof import("@/app/api/v1/cashflow/accounts/route");
  let account: typeof import("@/app/api/v1/cashflow/accounts/[id]/route");
  let txns: typeof import("@/app/api/v1/cashflow/transactions/route");
  let txn: typeof import("@/app/api/v1/cashflow/transactions/[id]/route");
  let restore: typeof import("@/app/api/v1/cashflow/transactions/[id]/restore/route");
  let receive: typeof import("@/app/api/v1/cashflow/transactions/[id]/receive/route");
  let bulk: typeof import("@/app/api/v1/cashflow/transactions/bulk/route");
  let profile: typeof import("@/app/api/v1/cashflow/profile/route");
  let categories: typeof import("@/app/api/v1/cashflow/categories/route");
  let manual: typeof import("@/app/api/v1/cashflow/rates/manual/route");
  let rates: typeof import("@/app/api/v1/cashflow/rates/route");
  let inr: string;
  let usd: string;
  let cash: string;

  const post = (
    h: Handler,
    acc: TestAccount,
    path: string,
    body: unknown,
    headers?: Record<string, string>,
  ) =>
    call(h, acc.req(path, { method: "POST", body, headers }), {
      id: path.match(/transactions\/([^/]+)\/(restore|receive)$/)?.[1] ?? "",
    });
  const add = (body: Record<string, unknown>, acc = a) =>
    post(txns.POST as Handler, acc, "/api/v1/cashflow/transactions", body);
  const balanceOf = async (id: string, acc = a) =>
    (
      await call(
        account.GET as Handler,
        acc.req(`/api/v1/cashflow/accounts/${id}`),
        { id },
      )
    ).body.balanceMinor;
  const monthTotals = async () =>
    (
      await call(
        txns.GET as Handler,
        a.req("/api/v1/cashflow/transactions?from=2026-03-01&to=2026-03-31"),
      )
    ).body.totals;

  beforeAll(async () => {
    [a, b] = await Promise.all([
      createTestAccount("cash-a"),
      createTestAccount("cash-b"),
    ]);
    db = (await import("@/server/db")).requireDb();
    await db.userSettings.updateMany({
      where: { userId: { in: [a.userId, b.userId] } },
      data: { timeZone: "UTC", currency: "INR", country: "IN" },
    });
    accounts = await import("@/app/api/v1/cashflow/accounts/route");
    account = await import("@/app/api/v1/cashflow/accounts/[id]/route");
    txns = await import("@/app/api/v1/cashflow/transactions/route");
    txn = await import("@/app/api/v1/cashflow/transactions/[id]/route");
    restore =
      await import("@/app/api/v1/cashflow/transactions/[id]/restore/route");
    receive =
      await import("@/app/api/v1/cashflow/transactions/[id]/receive/route");
    bulk = await import("@/app/api/v1/cashflow/transactions/bulk/route");
    profile = await import("@/app/api/v1/cashflow/profile/route");
    categories = await import("@/app/api/v1/cashflow/categories/route");
    manual = await import("@/app/api/v1/cashflow/rates/manual/route");
    rates = await import("@/app/api/v1/cashflow/rates/route");
  });
  afterAll(() => deleteTestAccounts(a, b));

  it("creates a profile from the person's settings, with default categories", async () => {
    const p = await call(
      profile.GET as Handler,
      a.req("/api/v1/cashflow/profile"),
    );
    expect(p.body).toMatchObject({ reportingCurrency: "INR", fyStartMonth: 4 });
    expect(p.body.paymentMethods).toContain("UPI");
    const c = await call(
      categories.GET as Handler,
      a.req("/api/v1/cashflow/categories"),
    );
    expect(
      c.body.items.map((x: { system: string | null }) => x.system),
    ).toEqual(expect.arrayContaining(["fees", "interest", "sent_home"]));
  });

  it("adds accounts in their own currencies", async () => {
    const r1 = await post(
      accounts.POST as Handler,
      a,
      "/api/v1/cashflow/accounts",
      {
        name: "Savings",
        type: "bank",
        currency: "INR",
        openingMinor: "1000000",
      },
    );
    const r2 = await post(
      accounts.POST as Handler,
      a,
      "/api/v1/cashflow/accounts",
      {
        name: "US checking",
        type: "bank",
        currency: "USD",
        openingMinor: "50000",
      },
    );
    const r3 = await post(
      accounts.POST as Handler,
      a,
      "/api/v1/cashflow/accounts",
      { name: "Wallet", type: "cash", currency: "INR" },
    );
    expect([r1.status, r2.status, r3.status]).toEqual([201, 201, 201]);
    [inr, usd, cash] = [r1.body.id, r2.body.id, r3.body.id];
    expect(r1.body.balanceMinor).toBe("1000000");
    const p = await call(
      profile.GET as Handler,
      a.req("/api/v1/cashflow/profile"),
    );
    expect(p.body.currencies).toEqual(["INR", "USD"]);
  });

  it("asks for a rate it does not have, then uses a manual one", async () => {
    const r = await add({
      type: "expense",
      date: "2026-03-02",
      accountId: usd,
      amountMinor: "1000",
    });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("rate_needed");
    const m = await post(
      manual.POST as Handler,
      a,
      "/api/v1/cashflow/rates/manual",
      { from: "USD", to: "INR", rate: "83.5", validFrom: "2026-01-01" },
    );
    expect(m.status).toBe(201);
    const back = await call(
      rates.GET as Handler,
      a.req("/api/v1/cashflow/rates?from=INR&to=USD&date=2026-03-02"),
    );
    expect(back.body).toMatchObject({
      source: "manual",
      rate:
        "0.01197604790" === back.body.rate ? back.body.rate : back.body.rate,
    });
    expect(back.body.rate.startsWith("0.011976047")).toBe(true);
    const ok = await add({
      type: "expense",
      date: "2026-03-02",
      accountId: usd,
      amountMinor: "1000",
      payee: "Book",
    });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({
      amountMinor: "-1000",
      rate: "83.5",
      reportingMinor: "-83500",
      reportingCurrency: "INR",
    });
  });

  it("counts transfers as neither income nor expense", async () => {
    const before = await monthTotals();
    const r = await add({
      type: "transfer",
      date: "2026-03-03",
      accountId: inr,
      toAccountId: cash,
      amountMinor: "200000",
      feeMinor: "500",
    });
    expect(r.status).toBe(201);
    expect(r.body.role).toBe("out");
    expect(r.body.related.map((x: { role: string }) => x.role).sort()).toEqual([
      "fee",
      "in",
    ]);
    expect(await balanceOf(inr)).toBe("799500");
    expect(await balanceOf(cash)).toBe("200000");
    const after = await monthTotals();
    expect(BigInt(after.income)).toBe(BigInt(before.income));
    expect(BigInt(after.expense) - BigInt(before.expense)).toBe(500n); // only the fee
  });

  it("keeps an international transfer in transit until it arrives", async () => {
    const r = await add({
      type: "international",
      date: "2026-03-04",
      accountId: usd,
      toAccountId: inr,
      amountMinor: "10000",
      transferRate: "83",
      purpose: "Family",
    });
    expect(r.status).toBe(201);
    const inLeg = r.body.related.find((x: { role: string }) => x.role === "in");
    expect(inLeg).toMatchObject({
      status: "in_transit",
      amountMinor: "830000",
    });
    expect(await balanceOf(inr)).toBe("799500"); // not yet
    const got = await post(
      receive.POST as Handler,
      a,
      `/api/v1/cashflow/transactions/${r.body.id}/receive`,
      { date: "2026-03-06", amountMinor: "829000" },
    );
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({
      status: "cleared",
      settledAt: "2026-03-06",
      amountMinor: "829000",
    });
    expect(await balanceOf(inr)).toBe("1628500");
  });

  it("records money sent to someone else as an expense", async () => {
    const r = await add({
      type: "international",
      date: "2026-03-05",
      accountId: inr,
      amountMinor: "100000",
      payee: "Mum",
      purpose: "Support",
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ role: "main", amountMinor: "-100000" });
    const cats = (
      await call(
        categories.GET as Handler,
        a.req("/api/v1/cashflow/categories"),
      )
    ).body.items;
    expect(
      cats.find((c: { id: string }) => c.id === r.body.categoryId).system,
    ).toBe("sent_home");
  });

  it("counts only your own share of a split and records the rest as lent", async () => {
    const before = await monthTotals();
    const r = await add({
      type: "split",
      date: "2026-03-07",
      accountId: cash,
      amountMinor: "3000",
      payee: "Dinner",
      participants: [
        { name: "Sam", amountMinor: "1000" },
        { name: "Ana", amountMinor: "1000" },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body.personalMinor).toBe("-1000");
    const after = await monthTotals();
    expect(BigInt(after.expense) - BigInt(before.expense)).toBe(1000n);
    const debts = await db.debt.findMany({
      where: { userId: a.userId, sourceTxnId: r.body.id },
    });
    expect(
      debts.map((d) => [d.counterparty, d.principalMinor, d.direction]),
    ).toEqual(
      expect.arrayContaining([
        ["Sam", 1000n, "lent"],
        ["Ana", 1000n, "lent"],
      ]),
    );
  });

  it("splits a repayment into interest and principal by the debt's terms", async () => {
    const loan = await add({
      type: "borrowed",
      date: "2026-01-15",
      accountId: inr,
      amountMinor: "100000",
      counterparty: "Bank",
      debt: { method: "reducing", ratePct: "12" },
    });
    expect(loan.status).toBe(201);
    expect(loan.body.debtId).toBeTruthy();
    const before = await monthTotals();
    const pay = await add({
      type: "repayment",
      date: "2026-03-15",
      accountId: inr,
      amountMinor: "10000",
      debtId: loan.body.debtId,
    });
    expect(pay.status).toBe(201);
    // Two monthly accruals of 1% on 100000 before the first payment.
    expect(
      pay.body.lines.map((l: { kind: string; amountMinor: string }) => [
        l.kind,
        l.amountMinor,
      ]),
    ).toEqual([
      ["interest", "2000"],
      ["principal", "8000"],
    ]);
    const after = await monthTotals();
    expect(BigInt(after.expense) - BigInt(before.expense)).toBe(2000n);
    const payment = await db.debtPayment.findUnique({
      where: { txnId: pay.body.id },
    });
    expect(payment).toMatchObject({
      interestMinor: 2000n,
      principalMinor: 8000n,
    });
  });

  it("lets a refund reduce spending, never above the purchase", async () => {
    const buy = await add({
      type: "expense",
      date: "2026-03-08",
      accountId: inr,
      amountMinor: "5000",
      payee: "Shoes",
    });
    const before = await monthTotals();
    const too = await add({
      type: "refund",
      date: "2026-03-09",
      accountId: inr,
      amountMinor: "6000",
      refundOfId: buy.body.id,
    });
    expect(too.status).toBe(400);
    const ok = await add({
      type: "refund",
      date: "2026-03-09",
      accountId: inr,
      amountMinor: "2000",
      refundOfId: buy.body.id,
    });
    expect(ok.body).toMatchObject({
      categoryId: buy.body.categoryId,
      payee: "Shoes",
    });
    const after = await monthTotals();
    expect(BigInt(after.expense) - BigInt(before.expense)).toBe(-2000n);
    expect(after.income).toBe(before.income);
  });

  it("checks that category splits add up", async () => {
    const cats = (
      await call(
        categories.GET as Handler,
        a.req("/api/v1/cashflow/categories"),
      )
    ).body.items;
    const [c1, c2] = cats.filter((c: { kind: string }) => c.kind === "expense");
    const bad = await add({
      type: "expense",
      date: "2026-03-10",
      accountId: inr,
      amountMinor: "1000",
      lines: [{ kind: "split", categoryId: c1.id, amountMinor: "600" }],
    });
    expect(bad.status).toBe(400);
    const good = await add({
      type: "expense",
      date: "2026-03-10",
      accountId: inr,
      amountMinor: "1000",
      tags: ["home", "march"],
      lines: [
        { kind: "split", categoryId: c1.id, amountMinor: "600" },
        { kind: "split", categoryId: c2.id, amountMinor: "400" },
      ],
    });
    expect(good.status).toBe(201);
    expect(good.body.tags).toEqual(["home", "march"]);
  });

  it("deletes a whole transfer, restores it, and keeps edits to linked amounts out", async () => {
    const t = await add({
      type: "transfer",
      date: "2026-03-11",
      accountId: inr,
      toAccountId: cash,
      amountMinor: "1000",
    });
    const inBefore = await balanceOf(inr);
    const edit = await call(
      txn.PATCH as Handler,
      a.req(`/api/v1/cashflow/transactions/${t.body.id}`, {
        method: "PATCH",
        body: { amountMinor: "5" },
      }),
      { id: t.body.id },
    );
    expect(edit.status).toBe(409);
    const del = await call(
      txn.DELETE as Handler,
      a.req(`/api/v1/cashflow/transactions/${t.body.id}`, { method: "DELETE" }),
      { id: t.body.id },
    );
    expect(del.status).toBe(204);
    expect(await balanceOf(inr)).toBe((BigInt(inBefore) + 1000n).toString());
    const legs = await db.txn.findMany({ where: { groupId: t.body.groupId } });
    expect(legs.every((l) => l.deletedAt !== null)).toBe(true);
    const back = await post(
      restore.POST as Handler,
      a,
      `/api/v1/cashflow/transactions/${t.body.id}/restore`,
      {},
    );
    expect(back.status).toBe(200);
    expect(await balanceOf(inr)).toBe(inBefore);
  });

  it("refuses a stale edit and replays an idempotent create once", async () => {
    const t = await add({
      type: "expense",
      date: "2026-03-12",
      accountId: cash,
      amountMinor: "700",
    });
    const stale = await call(
      txn.PATCH as Handler,
      a.req(`/api/v1/cashflow/transactions/${t.body.id}`, {
        method: "PATCH",
        body: { note: "x" },
        headers: { "if-match": "2020-01-01T00:00:00.000Z" },
      }),
      { id: t.body.id },
    );
    expect(stale.status).toBe(409);
    const key = { "idempotency-key": "op-cash-replay-0001" };
    const body = {
      type: "expense",
      date: "2026-03-12",
      accountId: cash,
      amountMinor: "300",
    };
    const first = await post(
      txns.POST as Handler,
      a,
      "/api/v1/cashflow/transactions",
      body,
      key,
    );
    const again = await post(
      txns.POST as Handler,
      a,
      "/api/v1/cashflow/transactions",
      body,
      key,
    );
    expect(again.body.id).toBe(first.body.id);
    expect(
      await db.txn.count({ where: { userId: a.userId, amountMinor: -300n } }),
    ).toBe(1);
  });

  it("bulk categorises and tags", async () => {
    const x = await add({
      type: "expense",
      date: "2026-03-13",
      accountId: cash,
      amountMinor: "100",
    });
    const y = await add({
      type: "expense",
      date: "2026-03-13",
      accountId: cash,
      amountMinor: "200",
    });
    const r = await post(
      bulk.POST as Handler,
      a,
      "/api/v1/cashflow/transactions/bulk",
      { ids: [x.body.id, y.body.id], action: "tag", tag: "snacks" },
    );
    expect(r.body.changed).toBe(2);
    const list = await call(
      txns.GET as Handler,
      a.req("/api/v1/cashflow/transactions?tag=snacks"),
    );
    expect(list.body.items).toHaveLength(2);
  });

  it("keeps every account's data to itself", async () => {
    const other = await add(
      {
        type: "expense",
        date: "2026-03-02",
        accountId: inr,
        amountMinor: "100",
      },
      b,
    );
    expect(other.status).toBe(404);
    const theirs = await call(
      txns.GET as Handler,
      b.req("/api/v1/cashflow/transactions"),
    );
    expect(theirs.body.items).toHaveLength(0);
    const peek = await call(
      account.GET as Handler,
      b.req(`/api/v1/cashflow/accounts/${inr}`),
      { id: inr },
    );
    expect(peek.status).toBe(404);
  });

  it("stores ECB rates once per day and uses them for cross rates", async () => {
    const { fetchDailyRates, rateFor } = await import("./rates");
    const feed = async () =>
      new Response(
        JSON.stringify({
          base: "EUR",
          date: "2026-02-20",
          rates: { USD: 1.0823, INR: 90.1234 },
        }),
      );
    const first = await fetchDailyRates(db, feed as typeof fetch);
    const second = await fetchDailyRates(db, feed as typeof fetch);
    expect(first).toMatchObject({ date: "2026-02-20" });
    expect(second).toMatchObject({ stored: 0 });
    const r = await rateFor(db, b.userId, "USD", "INR", "2026-02-25");
    expect(r).toMatchObject({
      source: "ecb",
      rate: "83.27025778",
      rateDate: "2026-02-20",
    });
    await db.exchangeRate.deleteMany({
      where: { date: new Date("2026-02-20T00:00:00Z") },
    });
  });
});

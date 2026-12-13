import { describe, expect, it } from "vitest";
import v from "../../../../contract/test-vectors/cashflow.json";
import * as L from "./logic";

// The Flutter suite runs the same file (mobile/test/modules/cashflow/logic_test.dart).
const S = (x: unknown) =>
  JSON.parse(
    JSON.stringify(x, (_, y) => (typeof y === "bigint" ? y.toString() : y)),
  );
type Raw = (typeof v.entries)[number] & {
  personal?: string;
  lines?: { kind: string; amount: string; categoryId?: string }[];
};
const entry = (e: Raw): L.Entry => ({
  ...(e as unknown as L.Entry),
  amount: BigInt(e.amount),
  reporting: BigInt(e.reporting),
  personal: e.personal != null ? BigInt(e.personal) : null,
  lines: (e.lines ?? []).map((l) => ({ ...l, amount: BigInt(l.amount) })),
});
const entries = (v.entries as Raw[]).map(entry);
const terms = (t: Record<string, string>): L.DebtTerms => ({
  ...(t as unknown as L.DebtTerms),
  principal: BigInt(t.principal),
  fixedInterest: t.fixedInterest ? BigInt(t.fixedInterest) : null,
});

describe("shared cashflow vectors", () => {
  it("counts each entry once, in the right place", () => {
    expect(S(entries.map(L.counts))).toEqual(v.counts);
    expect(S(L.totals(entries))).toEqual(v.totals);
    expect(S(Object.fromEntries(L.byCategory(entries)))).toEqual(v.byCategory);
  });

  it("computes balances without money in transit", () => {
    expect(S(L.balance(BigInt(v.balance.opening), entries))).toBe(
      v.balance.result,
    );
    expect(S(L.inTransit(entries))).toBe(v.balance.inTransit);
  });

  it.each(v.debts)("replays a $terms.method debt", (d) => {
    const payments = d.payments.map((p) => ({
      ...p,
      amount: BigInt(p.amount),
    }));
    expect(
      S(
        L.debtState(
          terms(d.terms as unknown as Record<string, string>),
          payments,
          d.asOf,
        ),
      ),
    ).toEqual(d.result);
  });

  it.each(v.emi)("EMI of $principal at $ratePct% for $months months", (c) => {
    expect(S(L.emi(BigInt(c.principal), c.ratePct, c.months))).toBe(c.result);
  });

  it("builds an amortization table that clears the balance", () => {
    const rows = L.schedule(terms(v.schedule.terms), {
      months: v.schedule.months,
    });
    expect(S(rows)).toEqual(v.schedule.rows);
    expect(rows.at(-1)!.balance).toBe(0n);
  });

  it.each(v.payoff.cases)("plans $strategy payoff with $budget", (c) => {
    const debts = v.payoff.debts.map((d) => ({
      ...d,
      balance: BigInt(d.balance),
      minimum: BigInt(d.minimum),
    }));
    expect(
      S(L.payoffPlan(debts, BigInt(c.budget), c.strategy as "snowball")),
    ).toEqual(c.result);
  });

  it("never counts a linked asset twice in net worth", () => {
    const items = v.netWorth.items.map((i) => ({
      ...i,
      value: BigInt(i.value),
    })) as L.WorthItem[];
    expect(S(L.netWorth(items))).toEqual(v.netWorth.result);
  });

  it.each(v.safeToSpend)("safe to spend from $available", (c) => {
    const r = L.safeToSpend({
      available: BigInt(c.available),
      billsDue: BigInt(c.billsDue),
      fundsDue: BigInt(c.fundsDue),
      days: c.days,
    });
    expect(S(r)).toEqual(c.result);
  });

  it.each(v.lineStatus)("budget line $args", (c) => {
    const [a, b, d, e, f] = c.args.map(BigInt);
    expect(S(L.lineStatus(a, b, d, e, f))).toEqual(c.result);
  });

  it.each(v.addMonths)("adds $months months to $date", (c) => {
    expect(L.addMonths(c.date, c.months)).toBe(c.result);
  });

  it.each(v.importKey)("import key for $description", (c) => {
    expect(
      L.importKey(c.accountId, c.date, BigInt(c.amount), c.description),
    ).toBe(c.result);
  });
});

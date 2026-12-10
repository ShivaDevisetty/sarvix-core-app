/**
 * Cashflow rules shared by the server, the web app and (as a Dart port) the
 * phone. Everything is integer minor units in bigint; there are no floats.
 * Both ports run contract/test-vectors/cashflow.json (docs/adr/0020).
 */
import { parseRate } from "@/lib/money";

export { TXN_TYPES, type TxnType } from "@/contract/cashflow";
import type { TxnType } from "@/contract/cashflow";

/** The fields of an entry the counting rules need. */
export type Entry = {
  type: TxnType;
  role: "main" | "out" | "in" | "fee";
  amount: bigint; // signed, account currency
  reporting: bigint; // signed, reporting currency
  personal?: bigint | null; // own share of a split, account currency, same sign
  status: "cleared" | "pending" | "in_transit";
  categoryId?: string | null;
  lines?: { kind: string; amount: bigint; categoryId?: string | null }[];
};

/** Divides with round-half-to-even; den must be positive. */
export function divHalfEven(num: bigint, den: bigint): bigint {
  const negative = num < 0n;
  const abs = negative ? -num : num;
  let q = abs / den;
  const r2 = (abs % den) * 2n;
  if (r2 > den || (r2 === den && q % 2n === 1n)) q += 1n;
  return negative ? -q : q;
}

/** Scales a reporting amount by part/whole of the account amount (half-even). */
export function share(reporting: bigint, part: bigint, whole: bigint): bigint {
  if (whole === 0n) return 0n;
  const sign = whole < 0n ? -1n : 1n;
  return divHalfEven(reporting * part * sign, whole * sign);
}

/**
 * How one entry counts in income and expense, in reporting currency.
 * Returns positive numbers; `expense` may be negative for a refund.
 *
 * - Own-account transfer legs and lent/borrowed movements never count.
 * - A split counts only the person's own share.
 * - A refund reduces expense instead of adding income.
 * - A repayment counts only its interest and fee lines.
 * - A transfer fee counts as an expense.
 */
export function counts(e: Entry): { income: bigint; expense: bigint } {
  const zero = { income: 0n, expense: 0n };
  if (e.role === "out" || e.role === "in") return zero;
  if (e.type === "lent" || e.type === "borrowed") return zero;
  if (e.role === "fee") return { income: 0n, expense: -e.reporting };
  if (e.type === "refund") return { income: 0n, expense: -e.reporting };
  if (e.type === "repayment") {
    let interest = 0n;
    let fee = 0n;
    for (const l of e.lines ?? []) {
      if (l.kind === "interest") interest += l.amount;
      if (l.kind === "fee") fee += l.amount;
    }
    const i = share(
      e.reporting,
      interest,
      e.amount < 0n ? -e.amount : e.amount,
    );
    const f = share(e.reporting, fee, e.amount < 0n ? -e.amount : e.amount);
    // Paying a debt: interest and fees are expenses. Being repaid: interest is income.
    return e.amount < 0n
      ? { income: 0n, expense: -(i + f) }
      : { income: i, expense: 0n };
  }
  if (e.type === "split") {
    const own = e.personal ?? e.amount;
    const r = share(e.reporting, own, e.amount);
    return { income: 0n, expense: -r };
  }
  if (e.reporting >= 0n) return { income: e.reporting, expense: 0n };
  return { income: 0n, expense: -e.reporting };
}

/** Spending per category in reporting currency, using lines when present. */
export function byCategory(entries: Entry[]): Map<string, bigint> {
  const out = new Map<string, bigint>();
  const add = (key: string | null | undefined, v: bigint) => {
    if (v === 0n) return;
    const k = key ?? "uncategorised";
    out.set(k, (out.get(k) ?? 0n) + v);
  };
  for (const e of entries) {
    const { expense } = counts(e);
    if (expense === 0n) continue;
    const splits = (e.lines ?? []).filter((l) => l.kind === "split");
    if (splits.length > 0 && e.type !== "repayment") {
      const whole = splits.reduce((a, l) => a + l.amount, 0n);
      let left = expense;
      splits.forEach((l, i) => {
        const v =
          i === splits.length - 1 ? left : share(expense, l.amount, whole);
        left -= v;
        add(l.categoryId ?? e.categoryId, v);
      });
    } else {
      add(e.categoryId, expense);
    }
  }
  return out;
}

export function totals(entries: Entry[]) {
  let income = 0n;
  let expense = 0n;
  for (const e of entries) {
    const c = counts(e);
    income += c.income;
    expense += c.expense;
  }
  return { income, expense, net: income - expense };
}

/** Account balance: opening plus every entry that has reached the account. */
export function balance(
  opening: bigint,
  entries: Pick<Entry, "amount" | "status">[],
): bigint {
  return entries.reduce(
    (sum, e) => (e.status === "in_transit" ? sum : sum + e.amount),
    opening,
  );
}

/** Money sent but not yet received (the receiving legs still in transit). */
export function inTransit(
  entries: Pick<Entry, "amount" | "status" | "role">[],
): bigint {
  return entries.reduce(
    (sum, e) =>
      e.status === "in_transit" && e.role === "in" ? sum + e.amount : sum,
    0n,
  );
}

// ---------------------------------------------------------------------------
// Dates (ISO yyyy-mm-dd, calendar arithmetic only)
// ---------------------------------------------------------------------------

const DAY = 86_400_000;
const toDay = (iso: string) =>
  Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const daysBetween = (a: string, b: string) =>
  Math.round((toDay(b) - toDay(a)) / DAY);
export const addDays = (iso: string, n: number) =>
  fromDay(toDay(iso) + n * DAY);

/** Adds months, clamping to the last day of a shorter month. */
export function addMonths(iso: string, n: number): string {
  const y = +iso.slice(0, 4);
  const m = +iso.slice(5, 7) - 1 + n;
  const d = +iso.slice(8, 10);
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return fromDay(Date.UTC(year, month, Math.min(d, last)));
}

// ---------------------------------------------------------------------------
// Debts: interest, payment split and schedules
// ---------------------------------------------------------------------------

export type InterestMethod =
  "none" | "simple" | "compound" | "reducing" | "fixed";

export type DebtTerms = {
  principal: bigint;
  startDate: string;
  method: InterestMethod;
  ratePct?: string | null; // yearly percentage, e.g. "12" or "10.5"
  compounding?: "monthly" | "yearly" | null;
  fixedInterest?: bigint | null;
};

export type DebtState = {
  principal: bigint; // principal still owed
  interestDue: bigint; // interest accrued and unpaid
  interestPaid: bigint;
  principalPaid: bigint;
};

function rateFraction(ratePct: string | null | undefined) {
  if (!ratePct || ratePct === "0") return null;
  const { num, den } = parseRate(ratePct);
  return { num, den: den * 100n }; // percent -> fraction
}

/** Interest for `months` whole months on `base` at a yearly rate (half-even). */
const monthly = (base: bigint, r: { num: bigint; den: bigint }) =>
  divHalfEven(base * r.num, r.den * 12n);

/**
 * Replays a debt from its start to `asOf`, applying payments in date order.
 * Payments go to unpaid interest first, then principal. Unpaid interest does
 * not earn interest unless the method is compound.
 */
export function debtState(
  terms: DebtTerms,
  payments: { date: string; amount: bigint }[],
  asOf: string,
): DebtState & { splits: { interest: bigint; principal: bigint }[] } {
  const r = rateFraction(terms.ratePct);
  const state: DebtState = {
    principal: terms.principal,
    interestDue: 0n,
    interestPaid: 0n,
    principalPaid: 0n,
  };
  if (terms.method === "fixed") state.interestDue = terms.fixedInterest ?? 0n;

  let accruedTo = terms.startDate;
  let step = 1; // next month or year boundary to accrue at
  const accrue = (to: string) => {
    if (!r || terms.method === "none" || terms.method === "fixed") {
      accruedTo = to;
      return;
    }
    if (terms.method === "simple") {
      const days = BigInt(Math.max(0, daysBetween(accruedTo, to)));
      state.interestDue += divHalfEven(
        state.principal * r.num * days,
        r.den * 365n,
      );
      accruedTo = to;
      return;
    }
    const yearly =
      terms.method === "compound" && terms.compounding === "yearly";
    for (;;) {
      const boundary = addMonths(terms.startDate, yearly ? step * 12 : step);
      if (boundary > to) break;
      if (terms.method === "reducing")
        state.interestDue += monthly(state.principal, r);
      else if (yearly)
        state.interestDue += divHalfEven(
          (state.principal + state.interestDue) * r.num,
          r.den,
        );
      else state.interestDue += monthly(state.principal + state.interestDue, r);
      step += 1;
    }
    accruedTo = to;
  };

  const splits: { interest: bigint; principal: bigint }[] = [];
  const ordered = payments
    .map((p, i) => ({ ...p, i }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
  const bySource: { interest: bigint; principal: bigint }[] = new Array(
    payments.length,
  );
  for (const p of ordered) {
    accrue(p.date);
    const interest =
      p.amount < state.interestDue ? p.amount : state.interestDue;
    let principal = p.amount - interest;
    if (principal > state.principal) principal = state.principal;
    state.interestDue -= interest;
    state.interestPaid += interest;
    state.principal -= principal;
    state.principalPaid += principal;
    bySource[p.i] = { interest, principal };
  }
  splits.push(...bySource);
  if (asOf > accruedTo) accrue(asOf);
  return { ...state, splits };
}

/** Equal monthly instalment for a reducing-balance loan (half-even). */
export function emi(
  principal: bigint,
  ratePct: string,
  months: number,
): bigint {
  if (months <= 0) throw new RangeError("Term must be at least one month");
  const r = rateFraction(ratePct);
  if (!r) return divHalfEven(principal, BigInt(months));
  // EMI = P * n/d * (1 + n/d)^m / ((1 + n/d)^m - 1), with d = den * 12
  const n = r.num;
  const d = r.den * 12n;
  const grow = (d + n) ** BigInt(months);
  const base = d ** BigInt(months);
  return divHalfEven(principal * n * grow, d * (grow - base));
}

export type ScheduleRow = {
  n: number;
  date: string;
  payment: bigint;
  interest: bigint;
  principal: bigint;
  balance: bigint;
};

/**
 * Month-by-month plan: a reducing-balance amortization table when there is a
 * term, otherwise a projection with the given monthly payment. Stops at 600
 * months.
 */
export function schedule(
  terms: DebtTerms,
  opts: {
    months?: number | null;
    payment?: bigint | null;
    from?: string;
    balance?: bigint;
  },
): ScheduleRow[] {
  const r = rateFraction(terms.ratePct);
  let balance = opts.balance ?? terms.principal;
  const start = opts.from ?? terms.startDate;
  const pay =
    opts.payment ??
    (opts.months ? emi(balance, terms.ratePct ?? "0", opts.months) : null);
  if (!pay || pay <= 0n) return [];
  const rows: ScheduleRow[] = [];
  let unpaidFixed = terms.method === "fixed" ? (terms.fixedInterest ?? 0n) : 0n;
  for (let n = 1; balance > 0n && n <= 600; n++) {
    let interest = 0n;
    if (
      r &&
      (terms.method === "reducing" ||
        terms.method === "compound" ||
        terms.method === "simple")
    ) {
      interest = monthly(balance, r);
    }
    if (unpaidFixed > 0n) {
      interest = unpaidFixed < pay ? unpaidFixed : pay;
      unpaidFixed -= interest;
    }
    let principal = pay - interest;
    if (principal <= 0n && interest > 0n && unpaidFixed === 0n) return rows; // never pays off
    // The last instalment of a fixed term clears any rounding left over.
    if (principal > balance || (opts.months && n === opts.months))
      principal = balance;
    balance -= principal;
    rows.push({
      n,
      date: addMonths(start, n),
      payment: interest + principal,
      interest,
      principal,
      balance,
    });
  }
  return rows;
}

export type PlanDebt = {
  id: string;
  balance: bigint;
  ratePct: string;
  minimum: bigint;
};

/**
 * Snowball (smallest balance first) or avalanche (highest rate first). Each
 * month every debt gets its minimum and the rest of the budget goes to the
 * first debt in order. Interest is monthly on the balance.
 */
export function payoffPlan(
  debts: PlanDebt[],
  budget: bigint,
  strategy: "snowball" | "avalanche",
) {
  const order = [...debts].sort((a, b) => {
    if (strategy === "snowball")
      return a.balance === b.balance
        ? a.id.localeCompare(b.id)
        : a.balance < b.balance
          ? -1
          : 1;
    const ra = rateFraction(a.ratePct) ?? { num: 0n, den: 1n };
    const rb = rateFraction(b.ratePct) ?? { num: 0n, den: 1n };
    const cmp = ra.num * rb.den - rb.num * ra.den;
    return cmp === 0n ? a.id.localeCompare(b.id) : cmp > 0n ? -1 : 1;
  });
  const left = new Map(order.map((d) => [d.id, d.balance]));
  const paidOff: { id: string; month: number }[] = [];
  let totalInterest = 0n;
  let month = 0;
  const minimums = order.reduce((a, d) => a + d.minimum, 0n);
  if (budget < minimums)
    return {
      order: order.map((d) => d.id),
      months: null,
      totalInterest: null,
      paidOff,
    };
  while ([...left.values()].some((v) => v > 0n) && month < 600) {
    month += 1;
    for (const d of order) {
      const b = left.get(d.id)!;
      if (b <= 0n) continue;
      const r = rateFraction(d.ratePct);
      const i = r ? monthly(b, r) : 0n;
      totalInterest += i;
      left.set(d.id, b + i);
    }
    let spare = budget;
    for (const d of order) {
      const b = left.get(d.id)!;
      if (b <= 0n) continue;
      const p = d.minimum < b ? d.minimum : b;
      left.set(d.id, b - p);
      spare -= p;
    }
    for (const d of order) {
      if (spare <= 0n) break;
      const b = left.get(d.id)!;
      if (b <= 0n) continue;
      const p = spare < b ? spare : b;
      left.set(d.id, b - p);
      spare -= p;
    }
    for (const d of order) {
      if (left.get(d.id)! <= 0n && !paidOff.some((x) => x.id === d.id))
        paidOff.push({ id: d.id, month });
    }
  }
  const done = [...left.values()].every((v) => v <= 0n);
  return {
    order: order.map((d) => d.id),
    months: done ? month : null,
    totalInterest: done ? totalInterest : null,
    paidOff,
  };
}

// ---------------------------------------------------------------------------
// Budgets, safe to spend, net worth
// ---------------------------------------------------------------------------

export type BudgetLineStatus = {
  planned: bigint;
  spent: bigint;
  remaining: bigint;
  pct: number;
};

/** planned = amount + carried in + moved in - moved out. pct is whole percent, floor. */
export function lineStatus(
  amount: bigint,
  carriedIn: bigint,
  movedIn: bigint,
  movedOut: bigint,
  spent: bigint,
): BudgetLineStatus {
  const planned = amount + carriedIn + movedIn - movedOut;
  const remaining = planned - spent;
  const pct =
    planned > 0n ? Number((spent * 100n) / planned) : spent > 0n ? 100 : 0;
  return { planned, spent, remaining, pct };
}

/**
 * What can be spent until the next pay day without touching money already
 * promised: available cash minus bills due and fund contributions before
 * then. The daily figure rounds down, so it never overstates.
 */
export function safeToSpend(input: {
  available: bigint;
  billsDue: bigint;
  fundsDue: bigint;
  days: number;
}) {
  const safe = input.available - input.billsDue - input.fundsDue;
  const days = BigInt(Math.max(1, input.days));
  const daily = safe > 0n ? safe / days : 0n;
  return { safe, daily };
}

export type WorthItem =
  | { kind: "account"; id: string; accountType: string; value: bigint }
  | {
      kind: "asset";
      id: string;
      value: bigint;
      liquid: boolean;
      accountId?: string | null;
    }
  | { kind: "receivable"; id: string; value: bigint }
  | { kind: "in_transit"; id: string; value: bigint }
  | { kind: "debt"; id: string; value: bigint }
  | { kind: "liability"; id: string; value: bigint };

const LIQUID_ACCOUNTS = new Set(["bank", "cash", "savings", "wallet"]);

/**
 * Net worth in one currency. An asset linked to a Cashflow account is not
 * counted again (the account already is). A credit card or any account below
 * zero is a liability.
 */
export function netWorth(items: WorthItem[]) {
  const linked = new Set(
    items.filter((i) => i.kind === "account").map((i) => i.id),
  );
  let assets = 0n;
  let liabilities = 0n;
  let liquid = 0n;
  for (const i of items) {
    switch (i.kind) {
      case "account":
        if (i.value >= 0n) {
          assets += i.value;
          if (LIQUID_ACCOUNTS.has(i.accountType)) liquid += i.value;
        } else {
          liabilities += -i.value;
          liquid += i.value;
        }
        break;
      case "asset":
        if (i.accountId && linked.has(i.accountId)) break;
        assets += i.value;
        if (i.liquid) liquid += i.value;
        break;
      case "receivable":
      case "in_transit":
        assets += i.value;
        break;
      case "debt":
      case "liability":
        liabilities += i.value;
        liquid -= i.value;
        break;
    }
  }
  return { assets, liabilities, total: assets - liabilities, liquid };
}

/** Dedupe key for imported statement lines. */
export function importKey(
  accountId: string,
  date: string,
  amount: bigint,
  description: string,
): string {
  const text = description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${accountId}|${date}|${amount}|${text}`;
}

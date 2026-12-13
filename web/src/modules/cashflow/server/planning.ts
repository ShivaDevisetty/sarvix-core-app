import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  AffordRequest,
  BillInput,
  BudgetInput,
  BudgetMoveInput,
  DebtInput,
  FundInput,
  PayOccurrence,
  PayoffRequest,
  PayScheduleInput,
  RescheduleOccurrence,
} from "@/contract/cashflow";
import { formatMoney } from "@/lib/money";
import {
  syncManagedEvent,
  syncManagedEventSet,
} from "@/modules/calendar/server/events";
import { HttpError, notFound, parseWith } from "@/server/api";
import { checkVersion, clientId } from "@/server/sync";
import {
  addDays,
  addMonths,
  byCategory,
  daysBetween,
  emi,
  lineStatus,
  payoffPlan,
  safeToSpend as safeCalc,
  schedule,
} from "../logic";
import {
  abs,
  big,
  day,
  dbDate,
  type Db,
  entryOf,
  getProfile,
  inReporting,
  ownAccount,
  ownCategory,
  s,
  today,
  toReporting,
} from "./common";
import {
  accountBalances,
  createTxn,
  createAccount,
  debtNow,
  deleteAccount,
  updateAccount,
} from "./ledger";

const bad = (message: string) =>
  new HttpError(400, "validation_failed", message);
const meta = (r: { id: string; createdAt: Date; updatedAt: Date }) => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

type BudgetRow = Prisma.BudgetGetPayload<{ include: { lines: true } }>;

/** The budget cycle containing `date`. */
export function periodOf(
  b: Pick<BudgetRow, "cycle" | "startDay" | "startDate" | "endDate">,
  date: string,
) {
  if (b.cycle === "event") {
    return { start: day(b.startDate) ?? date, end: day(b.endDate) ?? date };
  }
  if (b.cycle === "weekly") {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const back = (dow - (b.startDay % 7) + 7) % 7;
    const start = addDays(date, -back);
    return { start, end: addDays(start, 6) };
  }
  const startDay = Math.min(Math.max(b.startDay, 1), 28);
  const thisMonth = `${date.slice(0, 8)}${String(startDay).padStart(2, "0")}`;
  const start = date >= thisMonth ? thisMonth : addMonths(thisMonth, -1);
  return { start, end: addDays(addMonths(start, 1), -1) };
}

const previousPeriod = (b: BudgetRow, start: string) =>
  periodOf(b, addDays(start, -1));

function budgetOut(b: BudgetRow) {
  return {
    ...meta(b),
    name: b.name,
    kind: b.kind as "standard",
    cycle: b.cycle as "monthly",
    startDay: b.startDay,
    currency: b.currency,
    carryForward: b.carryForward,
    startDate: day(b.startDate),
    endDate: day(b.endDate),
    tripId: b.tripId,
    archived: b.archivedAt !== null,
    lines: [...b.lines]
      .sort((x, y) => x.sortOrder - y.sortOrder)
      .map((l) => ({
        id: l.id,
        categoryId: l.categoryId,
        amountMinor: l.amountMinor.toString(),
        rollover: l.rollover,
        optional: l.optional,
      })),
  };
}

/** Spending per category (children rolled into parents) in the budget's currency. */
async function spendIn(
  db: Db,
  userId: string,
  b: BudgetRow,
  start: string,
  end: string,
) {
  const rows = await db.txn.findMany({
    where: {
      userId,
      deletedAt: null,
      date: { gte: dbDate(start), lte: dbDate(end) },
      ...(b.tripId ? { tripId: b.tripId } : {}),
    },
    include: { lines: true },
  });
  const { values } = await inReporting(db, userId, b.currency, rows);
  const spent = byCategory(rows.map((r, i) => entryOf(r, values[i])));
  const cats = await db.finCategory.findMany({
    where: { userId },
    select: { id: true, parentId: true },
  });
  const parent = new Map(cats.map((c) => [c.id, c.parentId]));
  const rolled = new Map<string, bigint>();
  let total = 0n;
  for (const [cat, v] of spent) {
    total += v;
    rolled.set(cat, (rolled.get(cat) ?? 0n) + v);
    const p = parent.get(cat);
    if (p) rolled.set(p, (rolled.get(p) ?? 0n) + v);
  }
  return { byCat: rolled, total, direct: spent };
}

async function statusFor(
  db: Db,
  userId: string,
  b: BudgetRow,
  date: string,
  depth = 0,
): Promise<ReturnType<typeof shape>> {
  const period = periodOf(b, date);
  const { byCat, total, direct } = await spendIn(
    db,
    userId,
    b,
    period.start,
    period.end,
  );
  const moves = await db.budgetMove.findMany({
    where: { budgetId: b.id, period: dbDate(period.start) },
  });
  let carried = new Map<string, bigint>();
  const created = day(b.createdAt)!;
  if (
    b.carryForward &&
    b.cycle !== "event" &&
    depth < 12 &&
    period.start > periodOf(b, created).start
  ) {
    const prev = await statusFor(
      db,
      userId,
      b,
      previousPeriod(b, period.start).start,
      depth + 1,
    );
    carried = new Map(
      prev.lines
        .filter((l) => l.rollover)
        .map((l) => [l.lineId, l.remaining > 0n ? l.remaining : 0n]),
    );
  }
  const lines = b.lines.map((l) => {
    const movedIn = moves
      .filter((m) => m.toLineId === l.id)
      .reduce((a, m) => a + m.amountMinor, 0n);
    const movedOut = moves
      .filter((m) => m.fromLineId === l.id)
      .reduce((a, m) => a + m.amountMinor, 0n);
    const spent = l.categoryId ? (byCat.get(l.categoryId) ?? 0n) : 0n;
    const carriedIn = carried.get(l.id) ?? 0n;
    return {
      lineId: l.id,
      categoryId: l.categoryId,
      optional: l.optional,
      rollover: l.rollover,
      carriedIn,
      movedIn,
      movedOut,
      ...lineStatus(l.amountMinor, carriedIn, movedIn, movedOut, spent),
    };
  });
  const budgeted = new Set(b.lines.map((l) => l.categoryId).filter(Boolean));
  const unbudgeted = [...direct.entries()]
    .filter(([c]) => !budgeted.has(c))
    .reduce((a, [, v]) => a + v, 0n);
  return shape(b, period, lines, b.lines.length === 0 ? total : unbudgeted);
}

function shape(
  b: BudgetRow,
  period: { start: string; end: string },
  lines: Array<{
    lineId: string;
    categoryId: string | null;
    optional: boolean;
    rollover: boolean;
    carriedIn: bigint;
    movedIn: bigint;
    movedOut: bigint;
    planned: bigint;
    spent: bigint;
    remaining: bigint;
    pct: number;
  }>,
  unbudgeted: bigint,
) {
  const planned = lines.reduce((a, l) => a + l.planned, 0n);
  const spent = lines.reduce((a, l) => a + l.spent, 0n);
  return { b, period, lines, planned, spent, unbudgeted };
}

function statusOut(st: Awaited<ReturnType<typeof statusFor>>) {
  const remaining = st.planned - st.spent;
  return {
    budget: budgetOut(st.b),
    period: st.period,
    lines: st.lines.map((l) => ({
      lineId: l.lineId,
      categoryId: l.categoryId,
      optional: l.optional,
      planned: l.planned.toString(),
      spent: l.spent.toString(),
      remaining: l.remaining.toString(),
      pct: l.pct,
      carriedIn: l.carriedIn.toString(),
      movedIn: l.movedIn.toString(),
      movedOut: l.movedOut.toString(),
    })),
    total: {
      planned: st.planned.toString(),
      spent: st.spent.toString(),
      remaining: remaining.toString(),
      pct: st.planned > 0n ? Number((st.spent * 100n) / st.planned) : 0,
    },
    unbudgeted: st.unbudgeted.toString(),
  };
}

async function ownBudget(db: Db, userId: string, id: string) {
  if (!id) throw notFound("Budget");
  const b = await db.budget.findFirst({
    where: { id, userId },
    include: { lines: true },
  });
  if (!b) throw notFound("Budget");
  return b;
}

export async function listBudgets(
  db: PrismaClient,
  userId: string,
  date?: string,
) {
  const on = date ?? (await today(db, userId));
  const rows = await db.budget.findMany({
    where: { userId, archivedAt: null },
    include: { lines: true },
    orderBy: { createdAt: "asc" },
  });
  const items = [];
  for (const b of rows)
    items.push(
      statusOut(
        await statusFor(
          db,
          userId,
          b,
          b.cycle === "event" ? (day(b.startDate) ?? on) : on,
        ),
      ),
    );
  return { items };
}

export async function budgetStatus(
  db: PrismaClient,
  userId: string,
  id: string,
  date?: string,
) {
  const b = await ownBudget(db, userId, id);
  return statusOut(
    await statusFor(db, userId, b, date ?? (await today(db, userId))),
  );
}

async function writeBudget(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id ? await ownBudget(db, userId, id) : null;
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const base = current
    ? {
        ...budgetOut(current),
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
      }
    : {};
  const input = parseWith(BudgetInput, { ...base, ...(body as object) });
  if (input.cycle === "event" && (!input.startDate || !input.endDate))
    throw bad("startDate: An event budget needs start and end dates");
  if (
    input.tripId &&
    !(await db.trip.findFirst({ where: { id: input.tripId, userId } }))
  )
    throw bad("tripId: Trip not found");
  for (const l of input.lines) await ownCategory(db, userId, l.categoryId);
  const data = {
    name: input.name,
    kind: input.kind,
    cycle: input.cycle,
    startDay: input.startDay,
    currency: input.currency,
    carryForward: input.carryForward,
    startDate: input.startDate ? dbDate(input.startDate) : null,
    endDate: input.endDate ? dbDate(input.endDate) : null,
    tripId: input.tripId ?? null,
    archivedAt: input.archived ? (current?.archivedAt ?? new Date()) : null,
  };
  return db.$transaction(async (t) => {
    const b = current
      ? await t.budget.update({ where: { id: current.id }, data })
      : await t.budget.create({
          data: { ...(newId ? { id: newId } : {}), userId, ...data },
        });
    const keep = input.lines
      .map((l) => l.id)
      .filter(
        (x): x is string =>
          !!x && (current?.lines.some((c) => c.id === x) ?? false),
      );
    await t.budgetLine.deleteMany({
      where: { budgetId: b.id, id: { notIn: keep } },
    });
    for (const [i, l] of input.lines.entries()) {
      const fields = {
        categoryId: l.categoryId ?? null,
        amountMinor: BigInt(l.amountMinor),
        rollover: l.rollover,
        optional: l.optional,
        sortOrder: i,
      };
      if (l.id && keep.includes(l.id))
        await t.budgetLine.update({ where: { id: l.id }, data: fields });
      else await t.budgetLine.create({ data: { budgetId: b.id, ...fields } });
    }
    const fresh = await t.budget.findUniqueOrThrow({
      where: { id: b.id },
      include: { lines: true },
    });
    return budgetOut(fresh);
  });
}

export const createBudget = (db: PrismaClient, userId: string, body: unknown) =>
  writeBudget(db, userId, null, body);
export const updateBudget = (
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) => writeBudget(db, userId, id, body);

export async function deleteBudget(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const b = await ownBudget(db, userId, id);
  checkVersion(b);
  await db.budget.delete({ where: { id } });
}

/** Moves planned money between lines for one cycle (reallocation). */
export async function moveBudget(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const input = parseWith(BudgetMoveInput, body);
  const b = await ownBudget(db, userId, id);
  for (const lineId of [input.fromLineId, input.toLineId]) {
    if (lineId && !b.lines.some((l) => l.id === lineId))
      throw bad("lineId: Line not found in this budget");
  }
  const period = periodOf(b, input.period ?? (await today(db, userId)));
  await db.budgetMove.create({
    data: {
      userId,
      budgetId: b.id,
      period: dbDate(period.start),
      fromLineId: input.fromLineId ?? null,
      toLineId: input.toLineId ?? null,
      amountMinor: BigInt(input.amountMinor),
      kind: "reallocate",
    },
  });
  return budgetStatus(db, userId, id, period.start);
}

/** Notifies once per budget, cycle and level when spending reaches 80% and 100%. */
export async function budgetAlerts(db: PrismaClient, userId: string) {
  const { items } = await listBudgets(db, userId);
  for (const st of items) {
    const level =
      st.total.pct >= 100 ? "over" : st.total.pct >= 80 ? "near" : null;
    if (!level || BigInt(st.total.planned) === 0n) continue;
    const sourceId = `${st.budget.id}:${st.period.start}:${level}`;
    if (
      await db.notification.findFirst({
        where: { userId, sourceType: "cash_budget", sourceId },
      })
    )
      continue;
    await db.notification.create({
      data: {
        userId,
        kind: "system",
        title:
          level === "over"
            ? `Over budget: ${st.budget.name}`
            : `${st.total.pct}% of ${st.budget.name} spent`,
        body: "Open Budgets to see spending by category.",
        link: `/cashflow/budgets?budget=${st.budget.id}`,
        sourceType: "cash_budget",
        sourceId,
      },
    });
  }
}

/** Adds a transaction, then checks budgets (the route for POST /transactions). */
export async function addTransaction(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const created = await createTxn(db, userId, body);
  await budgetAlerts(db, userId);
  return created;
}

// ---------------------------------------------------------------------------
// Funds and pay schedules
// ---------------------------------------------------------------------------

type FundRow = Awaited<ReturnType<PrismaClient["fund"]["findFirstOrThrow"]>>;

async function fundsOut(db: Db, userId: string, rows: FundRow[]) {
  const linked = await db.finAccount.findMany({
    where: {
      userId,
      id: { in: rows.map((r) => r.accountId).filter((x): x is string => !!x) },
    },
  });
  const balances = await accountBalances(db, userId, linked);
  return rows.map((f) => {
    const balance = f.accountId
      ? (balances.get(f.accountId) ?? 0n)
      : f.savedMinor;
    return {
      ...meta(f),
      name: f.name,
      kind: f.kind as "savings",
      currency: f.currency,
      targetMinor: f.targetMinor.toString(),
      savedMinor: f.savedMinor.toString(),
      targetDate: day(f.targetDate),
      monthlyMinor: s(f.monthlyMinor),
      accountId: f.accountId,
      archived: f.archivedAt !== null,
      balanceMinor: balance.toString(),
      pct:
        f.targetMinor > 0n
          ? Math.min(100, Number((balance * 100n) / f.targetMinor))
          : 0,
    };
  });
}

export async function listFunds(db: PrismaClient, userId: string) {
  const rows = await db.fund.findMany({
    where: { userId },
    orderBy: [
      { archivedAt: { sort: "asc", nulls: "first" } },
      { createdAt: "asc" },
    ],
  });
  return { items: await fundsOut(db, userId, rows) };
}

export async function saveFund(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.fund.findFirst({ where: { id, userId } })
    : null;
  if (id && !current) throw notFound("Fund");
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const base = current ? (await fundsOut(db, userId, [current]))[0] : null;
  const input = parseWith(
    FundInput,
    base
      ? {
          ...base,
          id: undefined,
          createdAt: undefined,
          updatedAt: undefined,
          balanceMinor: undefined,
          pct: undefined,
          ...(body as object),
        }
      : body,
  );
  if (input.accountId) await ownAccount(db, userId, input.accountId);
  const data = {
    name: input.name,
    kind: input.kind,
    currency: input.currency,
    targetMinor: BigInt(input.targetMinor),
    savedMinor: BigInt(input.savedMinor),
    targetDate: input.targetDate ? dbDate(input.targetDate) : null,
    monthlyMinor: big(input.monthlyMinor),
    accountId: input.accountId ?? null,
    archivedAt: input.archived ? (current?.archivedAt ?? new Date()) : null,
  };
  const row = current
    ? await db.fund.update({ where: { id: current.id }, data })
    : await db.fund.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  return (await fundsOut(db, userId, [row]))[0];
}

export async function deleteFund(db: PrismaClient, userId: string, id: string) {
  const current = await db.fund.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Fund");
  checkVersion(current);
  await db.fund.delete({ where: { id } });
}

type PayRow = Awaited<
  ReturnType<PrismaClient["paySchedule"]["findFirstOrThrow"]>
>;
const payOut = (p: PayRow) => ({
  ...meta(p),
  name: p.name,
  currency: p.currency,
  amountMinor: p.amountMinor.toString(),
  frequency: p.frequency as "monthly",
  nextDate: day(p.nextDate)!,
  accountId: p.accountId,
  active: p.active,
});

export async function listPaySchedules(db: PrismaClient, userId: string) {
  const rows = await db.paySchedule.findMany({
    where: { userId },
    orderBy: { nextDate: "asc" },
  });
  return { items: rows.map(payOut) };
}

export async function savePaySchedule(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.paySchedule.findFirst({ where: { id, userId } })
    : null;
  if (id && !current) throw notFound("Pay schedule");
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const input = parseWith(
    PayScheduleInput,
    current
      ? {
          ...payOut(current),
          id: undefined,
          createdAt: undefined,
          updatedAt: undefined,
          ...(body as object),
        }
      : body,
  );
  if (input.accountId) await ownAccount(db, userId, input.accountId);
  const data = {
    name: input.name,
    currency: input.currency,
    amountMinor: BigInt(input.amountMinor),
    frequency: input.frequency,
    nextDate: dbDate(input.nextDate),
    accountId: input.accountId ?? null,
    active: input.active,
  };
  const row = current
    ? await db.paySchedule.update({ where: { id: current.id }, data })
    : await db.paySchedule.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  return payOut(row);
}

export async function deletePaySchedule(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const current = await db.paySchedule.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Pay schedule");
  checkVersion(current);
  await db.paySchedule.delete({ where: { id } });
}

const stepPay = (date: string, frequency: string) =>
  frequency === "weekly"
    ? addDays(date, 7)
    : frequency === "biweekly"
      ? addDays(date, 14)
      : addMonths(date, 1);

/** The next pay date on or after `from` across active schedules. */
async function nextPayDate(db: Db, userId: string, from: string) {
  const rows = await db.paySchedule.findMany({
    where: { userId, active: true },
  });
  let best: string | null = null;
  for (const p of rows) {
    let d = day(p.nextDate)!;
    for (let i = 0; d <= from && i < 400; i++) d = stepPay(d, p.frequency);
    if (!best || d < best) best = d;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Safe to spend, forecast, affordability
// ---------------------------------------------------------------------------

const LIQUID = ["bank", "cash", "wallet"];

export async function safeToSpend(db: Db, userId: string, on?: string) {
  const profile = await getProfile(db, userId);
  const date = on ?? (await today(db, userId));
  const until =
    (await nextPayDate(db, userId, date)) ??
    addDays(addMonths(`${date.slice(0, 8)}01`, 1), -1);
  const accounts = await db.finAccount.findMany({
    where: { userId, archivedAt: null, type: { in: LIQUID } },
  });
  const balances = await accountBalances(db, userId, accounts);
  let available = 0n;
  for (const a of accounts)
    available +=
      (await toReporting(
        db,
        userId,
        balances.get(a.id) ?? 0n,
        a.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;
  const occ = await db.billOccurrence.findMany({
    where: {
      userId,
      status: { in: ["unpaid", "partial"] },
      dueDate: { lte: dbDate(until) },
      bill: { status: "active" },
    },
    include: { bill: true },
  });
  let billsDue = 0n;
  for (const o of occ) {
    const left = (o.expectedMinor ?? o.bill.amountMinor ?? 0n) - o.paidMinor;
    if (left > 0n)
      billsDue +=
        (await toReporting(
          db,
          userId,
          left,
          o.bill.currency,
          profile.reportingCurrency,
          date,
        )) ?? 0n;
  }
  const funds = await db.fund.findMany({
    where: { userId, archivedAt: null, monthlyMinor: { not: null } },
  });
  let fundsDue = 0n;
  for (const f of funds)
    fundsDue +=
      (await toReporting(
        db,
        userId,
        f.monthlyMinor!,
        f.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;
  const r = safeCalc({
    available,
    billsDue,
    fundsDue,
    days: daysBetween(date, until) + 1,
  });
  return {
    currency: profile.reportingCurrency,
    available,
    billsDue,
    fundsDue,
    until,
    safe: r.safe,
    daily: r.daily,
  };
}

export async function afford(db: PrismaClient, userId: string, body: unknown) {
  const input = parseWith(AffordRequest, body);
  const now = await safeToSpend(db, userId);
  const amount = BigInt(input.amountMinor);
  const after = now.safe - amount;
  const fmt = (v: bigint) => formatMoney(v, now.currency);
  return {
    affordable: after >= 0n,
    safeMinor: now.safe.toString(),
    afterMinor: after.toString(),
    reason:
      after >= 0n
        ? `Yes. ${fmt(after)} would still be free until ${now.until}, after bills and savings.`
        : `Not without dipping into money set aside: you would be ${fmt(-after)} short before ${now.until}.`,
  };
}

const PER_YEAR: Record<string, number> = {
  weekly: 52,
  monthly: 12,
  quarterly: 4,
  yearly: 1,
  once: 0,
};

/** Three months ahead: pay schedules, bills, and average day-to-day spending. */
export async function forecast(db: PrismaClient, userId: string) {
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const first = `${date.slice(0, 8)}01`;
  const past = await db.txn.findMany({
    where: {
      userId,
      deletedAt: null,
      date: { gte: dbDate(addMonths(first, -3)), lt: dbDate(first) },
      type: { notIn: ["bill", "subscription"] },
    },
    include: { lines: true },
  });
  const { values } = await inReporting(
    db,
    userId,
    profile.reportingCurrency,
    past,
  );
  let spent = 0n;
  past.forEach((r, i) => {
    spent += byCategory([entryOf(r, values[i])])
      .values()
      .reduce((a, v) => a + v, 0n);
  });
  const avgSpend = spent / 3n;
  const pays = await db.paySchedule.findMany({
    where: { userId, active: true },
  });
  const bills = await db.bill.findMany({
    where: { userId, status: "active", archivedAt: null },
  });
  const months = [];
  for (let m = 0; m < 3; m++) {
    const start = addMonths(first, m);
    const end = addDays(addMonths(start, 1), -1);
    let income = 0n;
    for (const p of pays) {
      let d = day(p.nextDate)!;
      for (let i = 0; d < start && i < 400; i++) d = stepPay(d, p.frequency);
      for (let i = 0; d <= end && i < 40; i++, d = stepPay(d, p.frequency)) {
        income +=
          (await toReporting(
            db,
            userId,
            p.amountMinor,
            p.currency,
            profile.reportingCurrency,
            date,
          )) ?? 0n;
      }
    }
    let billTotal = 0n;
    for (const b of bills) {
      let d = day(b.nextDue)!;
      const amount = b.amountMinor ?? 0n;
      for (let i = 0; d < start && i < 400 && b.frequency !== "once"; i++)
        d = stepBill(d, b.frequency, b.interval);
      for (let i = 0; d >= start && d <= end && i < 40; i++) {
        billTotal +=
          (await toReporting(
            db,
            userId,
            amount,
            b.currency,
            profile.reportingCurrency,
            date,
          )) ?? 0n;
        if (b.frequency === "once") break;
        d = stepBill(d, b.frequency, b.interval);
      }
    }
    months.push({
      month: start.slice(0, 7),
      income,
      bills: billTotal,
      spending: avgSpend,
    });
  }
  return {
    currency: profile.reportingCurrency,
    months: months.map((m) => ({
      month: m.month,
      income: m.income.toString(),
      bills: m.bills.toString(),
      spending: m.spending.toString(),
      net: (m.income - m.bills - m.spending).toString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Bills and subscriptions
// ---------------------------------------------------------------------------

export function stepBill(date: string, frequency: string, interval: number) {
  switch (frequency) {
    case "weekly":
      return addDays(date, 7 * interval);
    case "quarterly":
      return addMonths(date, 3 * interval);
    case "yearly":
      return addMonths(date, 12 * interval);
    default:
      return addMonths(date, interval);
  }
}

type BillRow = Prisma.BillGetPayload<{
  include: { occurrences: true; prices: true };
}>;

/** Creates occurrences up to 90 days ahead and moves the bill's next due date on. */
async function ensureOccurrences(
  db: Db,
  bill: {
    id: string;
    userId: string;
    frequency: string;
    interval: number;
    nextDue: Date;
    amountMinor: bigint | null;
    status: string;
  },
  until: string,
) {
  if (bill.status !== "active") return;
  let next = day(bill.nextDue)!;
  let guard = 0;
  while (next <= until && guard++ < 200) {
    await db.billOccurrence.upsert({
      where: { billId_dueDate: { billId: bill.id, dueDate: dbDate(next) } },
      update: {},
      create: {
        userId: bill.userId,
        billId: bill.id,
        dueDate: dbDate(next),
        expectedMinor: bill.amountMinor,
      },
    });
    if (bill.frequency === "once") {
      next = "9999-12-31";
      break;
    }
    next = stepBill(next, bill.frequency, bill.interval);
  }
  if (next !== day(bill.nextDue))
    await db.bill.update({
      where: { id: bill.id },
      data: { nextDue: dbDate(next) },
    });
}

function occurrenceOut(
  o: {
    id: string;
    billId: string;
    dueDate: Date;
    originalDue: Date | null;
    expectedMinor: bigint | null;
    paidMinor: bigint;
    status: string;
  },
  bill: { name: string; kind: string; currency: string },
  todayIso: string,
) {
  return {
    id: o.id,
    billId: o.billId,
    dueDate: day(o.dueDate)!,
    originalDue: day(o.originalDue),
    expectedMinor: s(o.expectedMinor),
    paidMinor: o.paidMinor.toString(),
    status: o.status as "unpaid",
    overdue:
      (o.status === "unpaid" || o.status === "partial") &&
      day(o.dueDate)! < todayIso,
    name: bill.name,
    kind: bill.kind as "bill",
    currency: bill.currency,
  };
}

function billOut(b: BillRow, todayIso: string) {
  const paid = b.occurrences.filter((o) => o.status === "paid");
  const avg = paid.length
    ? paid.reduce((a, o) => a + o.paidMinor, 0n) / BigInt(paid.length)
    : null;
  return {
    ...meta(b),
    name: b.name,
    kind: b.kind as "bill",
    currency: b.currency,
    amountMinor: s(b.amountMinor),
    variable: b.variable,
    frequency: b.frequency as "monthly",
    interval: b.interval,
    nextDue: day(b.nextDue)!,
    accountId: b.accountId,
    categoryId: b.categoryId,
    payee: b.payee,
    status: b.status as "active",
    trialEnds: day(b.trialEnds),
    reminderDays: b.reminderDays,
    autoRecord: b.autoRecord,
    lastUsedAt: day(b.lastUsedAt),
    note: b.note,
    archived: b.archivedAt !== null,
    prices: [...b.prices]
      .sort((x, y) => (x.from < y.from ? -1 : 1))
      .map((p) => ({
        amountMinor: p.amountMinor.toString(),
        from: day(p.from)!,
      })),
    occurrences: [...b.occurrences]
      .sort((x, y) => (x.dueDate < y.dueDate ? -1 : 1))
      .slice(-24)
      .map((o) => occurrenceOut(o, b, todayIso)),
    averagePaidMinor: s(avg),
  };
}

async function ownBill(db: Db, userId: string, id: string) {
  if (!id) throw notFound("Bill");
  const b = await db.bill.findFirst({
    where: { id, userId },
    include: { occurrences: true, prices: true },
  });
  if (!b) throw notFound("Bill");
  return b;
}

export async function listBills(db: PrismaClient, userId: string) {
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const until = addDays(date, 90);
  for (const b of await db.bill.findMany({
    where: { userId, status: "active", archivedAt: null },
  }))
    await ensureOccurrences(db, b, until);
  const bills = await db.bill.findMany({
    where: { userId },
    include: { occurrences: true, prices: true },
    orderBy: [
      { archivedAt: { sort: "asc", nulls: "first" } },
      { nextDue: "asc" },
    ],
  });
  const timeline = bills
    .filter((b) => b.archivedAt === null)
    .flatMap((b) =>
      b.occurrences
        .filter(
          (o) =>
            (o.status === "unpaid" || o.status === "partial") &&
            day(o.dueDate)! <= until,
        )
        .map((o) => occurrenceOut(o, b, date)),
    )
    .sort((x, y) => (x.dueDate < y.dueDate ? -1 : 1));
  let monthly = 0n;
  for (const b of bills) {
    if (
      b.status !== "active" ||
      b.archivedAt ||
      !b.amountMinor ||
      b.frequency === "once"
    )
      continue;
    const yearly =
      (b.amountMinor * BigInt(PER_YEAR[b.frequency] ?? 12)) /
      BigInt(b.interval);
    monthly +=
      (await toReporting(
        db,
        userId,
        yearly / 12n,
        b.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;
  }
  return {
    items: bills.map((b) => billOut(b, date)),
    timeline,
    monthlyTotalMinor: monthly.toString(),
    currency: profile.reportingCurrency,
  };
}

export async function getBill(db: PrismaClient, userId: string, id: string) {
  return billOut(await ownBill(db, userId, id), await today(db, userId));
}

async function writeBill(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id ? await ownBill(db, userId, id) : null;
  if (current) checkVersion(current);
  const date = await today(db, userId);
  const newId = current ? undefined : clientId(body);
  const base = current
    ? {
        ...billOut(current, date),
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        prices: undefined,
        occurrences: undefined,
        averagePaidMinor: undefined,
      }
    : {};
  const input = parseWith(BillInput, { ...base, ...(body as object) });
  if (!input.variable && !input.amountMinor)
    throw bad("amountMinor: Enter the amount, or mark the bill as variable");
  if (input.accountId) await ownAccount(db, userId, input.accountId);
  await ownCategory(db, userId, input.categoryId);
  const data = {
    name: input.name,
    kind: input.kind,
    currency: input.currency,
    amountMinor: big(input.amountMinor),
    variable: input.variable,
    frequency: input.frequency,
    interval: input.interval,
    nextDue: dbDate(input.nextDue),
    accountId: input.accountId ?? null,
    categoryId: input.categoryId ?? null,
    payee: input.payee ?? null,
    status: input.status,
    trialEnds: input.trialEnds ? dbDate(input.trialEnds) : null,
    reminderDays: input.reminderDays,
    autoRecord: input.autoRecord,
    lastUsedAt: input.lastUsedAt ? dbDate(input.lastUsedAt) : null,
    note: input.note ?? null,
    archivedAt: input.archived ? (current?.archivedAt ?? new Date()) : null,
  };
  const bill = await db.$transaction(async (t) => {
    const b = current
      ? await t.bill.update({ where: { id: current.id }, data })
      : await t.bill.create({
          data: { ...(newId ? { id: newId } : {}), userId, ...data },
        });
    if (
      !current ||
      (current.amountMinor ?? -1n) !== (data.amountMinor ?? -1n)
    ) {
      if (data.amountMinor !== null)
        await t.billPrice.create({
          data: {
            billId: b.id,
            amountMinor: data.amountMinor,
            from: dbDate(date),
          },
        });
      // Upcoming unpaid occurrences take the new amount.
      await t.billOccurrence.updateMany({
        where: {
          billId: b.id,
          status: "unpaid",
          paidMinor: 0n,
          dueDate: { gte: dbDate(date) },
        },
        data: { expectedMinor: data.amountMinor },
      });
    }
    if (
      current &&
      (day(current.nextDue) !== input.nextDue ||
        current.frequency !== input.frequency ||
        current.interval !== input.interval)
    ) {
      await t.billOccurrence.deleteMany({
        where: {
          billId: b.id,
          status: "unpaid",
          paidMinor: 0n,
          dueDate: { gte: dbDate(date) },
        },
      });
      await t.bill.update({
        where: { id: b.id },
        data: { nextDue: dbDate(input.nextDue) },
      });
    }
    await ensureOccurrences(
      t,
      {
        ...b,
        nextDue: dbDate(
          current && day(current.nextDue) !== input.nextDue
            ? input.nextDue
            : day(b.nextDue)!,
        ),
      },
      addDays(date, 90),
    );
    return b;
  });
  await syncCashflowEvents(db, userId);
  return getBill(db, userId, bill.id);
}

export const createBill = (db: PrismaClient, userId: string, body: unknown) =>
  writeBill(db, userId, null, body);
export const updateBill = (
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) => writeBill(db, userId, id, body);

export async function deleteBill(db: PrismaClient, userId: string, id: string) {
  const b = await ownBill(db, userId, id);
  checkVersion(b);
  const paid = await db.txn.count({
    where: { userId, billOccurrenceId: { in: b.occurrences.map((o) => o.id) } },
  });
  if (paid > 0) {
    // Keep the payment history: archive instead.
    await db.bill.update({
      where: { id },
      data: { archivedAt: new Date(), status: "cancelled" },
    });
  } else {
    await db.bill.delete({ where: { id } });
  }
  await syncCashflowEvents(db, userId);
}

async function ownOccurrence(db: Db, userId: string, id: string) {
  if (!id) throw notFound("Bill");
  const o = await db.billOccurrence.findFirst({
    where: { id, userId },
    include: { bill: true },
  });
  if (!o) throw notFound("Bill");
  return o;
}

/** Records a payment for a bill occurrence as an expense. Nothing is actually paid. */
export async function payOccurrence(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const input = parseWith(PayOccurrence, body);
  const o = await ownOccurrence(db, userId, id);
  const accountId = input.accountId ?? o.bill.accountId;
  if (!accountId) throw bad("accountId: Choose the account it was paid from");
  const left = (o.expectedMinor ?? 0n) - o.paidMinor;
  const amount = input.amountMinor ?? (left > 0n ? left.toString() : null);
  if (!amount) throw bad("amountMinor: Enter the amount paid");
  const created = await createTxn(db, userId, {
    ...(input.id ? { id: input.id } : {}),
    type: o.bill.kind === "subscription" ? "subscription" : "bill",
    date: input.date,
    accountId,
    amountMinor: amount,
    billOccurrenceId: o.id,
  });
  await budgetAlerts(db, userId);
  await syncCashflowEvents(db, userId);
  return created;
}

export async function skipOccurrence(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const o = await ownOccurrence(db, userId, id);
  if (o.paidMinor > 0n)
    throw new HttpError(
      409,
      "has_payments",
      "Part of this has been paid already",
    );
  await db.billOccurrence.update({
    where: { id },
    data: { status: "skipped" },
  });
  await syncCashflowEvents(db, userId);
  return getBill(db, userId, o.billId);
}

export async function rescheduleOccurrence(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const input = parseWith(RescheduleOccurrence, body);
  const o = await ownOccurrence(db, userId, id);
  if (
    await db.billOccurrence.findFirst({
      where: {
        billId: o.billId,
        dueDate: dbDate(input.dueDate),
        id: { not: id },
      },
    })
  ) {
    throw new HttpError(
      409,
      "duplicate",
      "This bill is already due on that day",
    );
  }
  await db.billOccurrence.update({
    where: { id },
    data: {
      dueDate: dbDate(input.dueDate),
      originalDue: o.originalDue ?? o.dueDate,
      status: o.status === "skipped" ? "unpaid" : o.status,
    },
  });
  await syncCashflowEvents(db, userId);
  return getBill(db, userId, o.billId);
}

// ---------------------------------------------------------------------------
// Debts and shared money
// ---------------------------------------------------------------------------

async function debtOut(db: Db, userId: string, id: string, asOf: string) {
  const { debt, state } = await debtNow(db, userId, id, asOf);
  const reducingTerm =
    debt.method === "reducing" && debt.termMonths && debt.ratePct
      ? emi(debt.principalMinor, debt.ratePct, debt.termMonths)
      : null;
  return {
    ...meta(debt),
    direction: debt.direction as "lent",
    counterparty: debt.counterparty,
    currency: debt.currency,
    principalMinor: debt.principalMinor.toString(),
    startDate: day(debt.startDate)!,
    accountId: debt.accountId,
    status: debt.status as "open",
    note: debt.note,
    method: debt.method as "none",
    ratePct: debt.ratePct,
    compounding: debt.compounding as "monthly" | null,
    fixedInterestMinor: s(debt.fixedInterestMinor),
    termMonths: debt.termMonths,
    dueDate: day(debt.dueDate),
    principalLeftMinor: state.principal.toString(),
    interestDueMinor: state.interestDue.toString(),
    totalDueMinor: (state.principal + state.interestDue).toString(),
    interestPaidMinor: state.interestPaid.toString(),
    paidMinor: (state.principalPaid + state.interestPaid).toString(),
    sourceTxnId: debt.sourceTxnId,
    payments: debt.payments.map((p) => ({
      id: p.id,
      txnId: p.txnId,
      date: day(p.date)!,
      principalMinor: p.principalMinor.toString(),
      interestMinor: p.interestMinor.toString(),
      feeMinor: p.feeMinor.toString(),
    })),
    emiMinor: s(reducingTerm),
  };
}

export async function listDebts(db: PrismaClient, userId: string) {
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const rows = await db.debt.findMany({
    where: { userId, status: { not: "void" } },
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
  });
  const items = [];
  let owed = 0n;
  let owe = 0n;
  for (const r of rows) {
    const d = await debtOut(db, userId, r.id, date);
    items.push(d);
    if (r.status !== "open") continue;
    const v =
      (await toReporting(
        db,
        userId,
        BigInt(d.totalDueMinor),
        r.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;
    if (r.direction === "lent") owed += v;
    else owe += v;
  }
  return {
    items,
    currency: profile.reportingCurrency,
    owedToYouMinor: owed.toString(),
    youOweMinor: owe.toString(),
  };
}

export async function getDebt(db: PrismaClient, userId: string, id: string) {
  return debtOut(db, userId, id, await today(db, userId));
}

/** Records a debt that already exists, without moving any money. */
export async function saveDebt(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.debt.findFirst({
        where: { id, userId },
        include: { _count: { select: { payments: true } } },
      })
    : null;
  if (id && !current) throw notFound("Debt");
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const date = await today(db, userId);
  const base = current ? await debtOut(db, userId, current.id, date) : null;
  const strip = {
    id: undefined,
    createdAt: undefined,
    updatedAt: undefined,
    principalLeftMinor: undefined,
    interestDueMinor: undefined,
    totalDueMinor: undefined,
    interestPaidMinor: undefined,
    paidMinor: undefined,
    sourceTxnId: undefined,
    payments: undefined,
    emiMinor: undefined,
  };
  const input = parseWith(
    DebtInput,
    base ? { ...base, ...strip, ...(body as object) } : body,
  );
  if (current && current._count.payments > 0) {
    const changed =
      BigInt(input.principalMinor) !== current.principalMinor ||
      input.method !== current.method ||
      (input.ratePct ?? null) !== current.ratePct ||
      input.startDate !== day(current.startDate);
    if (changed)
      throw new HttpError(
        409,
        "has_repayments",
        "The terms of a debt with repayments stay as they were",
      );
  }
  if (input.accountId) await ownAccount(db, userId, input.accountId);
  const data = {
    direction: input.direction,
    counterparty: input.counterparty,
    currency: input.currency,
    principalMinor: BigInt(input.principalMinor),
    startDate: dbDate(input.startDate),
    method: input.method,
    ratePct: input.ratePct ?? null,
    compounding: input.compounding ?? null,
    fixedInterestMinor: big(input.fixedInterestMinor),
    termMonths: input.termMonths ?? null,
    dueDate: input.dueDate ? dbDate(input.dueDate) : null,
    accountId: input.accountId ?? null,
    status: input.status,
    note: input.note ?? null,
  };
  const row = current
    ? await db.debt.update({ where: { id: current.id }, data })
    : await db.debt.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  await syncCashflowEvents(db, userId);
  return debtOut(db, userId, row.id, date);
}

export async function deleteDebt(db: PrismaClient, userId: string, id: string) {
  const current = await db.debt.findFirst({
    where: { id, userId },
    include: { _count: { select: { payments: true } } },
  });
  if (!current) throw notFound("Debt");
  checkVersion(current);
  if (current._count.payments > 0 || current.sourceTxnId) {
    throw new HttpError(
      409,
      "linked_entry",
      "This debt has entries. Write it off, or delete its entries first",
    );
  }
  await db.debt.delete({ where: { id } });
  await syncCashflowEvents(db, userId);
}

/** Month-by-month plan for what is left of a debt. */
export async function debtSchedule(
  db: PrismaClient,
  userId: string,
  id: string,
  paymentMinor?: string | null,
) {
  const date = await today(db, userId);
  const { debt, state } = await debtNow(db, userId, id, date);
  const balance = state.principal + state.interestDue;
  const monthsLeft = debt.termMonths
    ? Math.max(
        1,
        debt.termMonths -
          Math.max(
            0,
            Math.floor(daysBetween(day(debt.startDate)!, date) / 30.44),
          ),
      )
    : null;
  const terms = {
    principal: debt.principalMinor,
    startDate: day(debt.startDate)!,
    method: debt.method as "none",
    ratePct: debt.ratePct,
    compounding: debt.compounding as "monthly" | null,
    fixedInterest: debt.fixedInterestMinor,
  };
  const payment = paymentMinor ? BigInt(paymentMinor) : null;
  const rows =
    balance > 0n
      ? schedule(
          { ...terms, method: debt.method === "fixed" ? "none" : terms.method },
          { from: date, balance, payment, months: payment ? null : monthsLeft },
        )
      : [];
  return {
    rows: rows.map((r) => ({
      n: r.n,
      date: r.date,
      paymentMinor: r.payment.toString(),
      interestMinor: r.interest.toString(),
      principalMinor: r.principal.toString(),
      balanceMinor: r.balance.toString(),
    })),
    totalInterestMinor: rows.reduce((a, r) => a + r.interest, 0n).toString(),
    payoffDate: rows.at(-1)?.balance === 0n ? rows.at(-1)!.date : null,
    paymentMinor: s(payment ?? rows[0]?.payment ?? null),
  };
}

/** Snowball or avalanche across open debts you owe, in the reporting currency. */
export async function planPayoff(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const input = parseWith(PayoffRequest, body);
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const rows = await db.debt.findMany({
    where: {
      userId,
      direction: "borrowed",
      status: "open",
      ...(input.debtIds ? { id: { in: input.debtIds } } : {}),
    },
  });
  const debts: Array<{
    id: string;
    balance: bigint;
    ratePct: string;
    minimum: bigint;
    counterparty: string;
  }> = [];
  for (const r of rows) {
    const { state } = await debtNow(db, userId, r.id, date);
    const balance =
      (await toReporting(
        db,
        userId,
        state.principal + state.interestDue,
        r.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;
    if (balance <= 0n) continue;
    const minimum =
      r.termMonths && r.ratePct && r.method === "reducing"
        ? ((await toReporting(
            db,
            userId,
            emi(r.principalMinor, r.ratePct, r.termMonths),
            r.currency,
            profile.reportingCurrency,
            date,
          )) ?? 0n)
        : 0n;
    debts.push({
      id: r.id,
      balance,
      ratePct:
        r.method === "none" || r.method === "fixed" ? "0" : (r.ratePct ?? "0"),
      minimum,
      counterparty: r.counterparty,
    });
  }
  const plan = payoffPlan(debts, BigInt(input.budgetMinor), input.strategy);
  return {
    strategy: input.strategy,
    order: plan.order.map((id) => ({
      id,
      counterparty: debts.find((d) => d.id === id)!.counterparty,
      paidOffMonth: plan.paidOff.find((p) => p.id === id)?.month ?? null,
    })),
    months: plan.months,
    debtFreeDate: plan.months ? addMonths(date, plan.months) : null,
    totalInterestMinor: s(plan.totalInterest),
    currency: profile.reportingCurrency,
  };
}

/** A friendly reminder to copy or share. Nothing is sent from the server. */
export async function reminderDraft(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const d = await getDebt(db, userId, id);
  const amount = formatMoney(BigInt(d.totalDueMinor), d.currency);
  const text =
    d.direction === "lent"
      ? `Hi ${d.counterparty}, just a gentle reminder about the ${amount} from ${d.startDate}${d.note ? ` (${d.note})` : ""}. No rush, let me know when it suits you. Thanks!`
      : `Hi ${d.counterparty}, a note to say I haven't forgotten the ${amount} I owe you. I'll settle it soon. Thanks for your patience!`;
  return { text };
}

// ---------------------------------------------------------------------------
// Calendar reminders and scheduled work
// ---------------------------------------------------------------------------

/**
 * Keeps Cashflow's calendar events in step: upcoming bill occurrences, free
 * trials ending, credit card due dates and debt due dates. The calendar's
 * reminder engine sends the reminders.
 */
export async function syncCashflowEvents(db: PrismaClient, userId: string) {
  const date = await today(db, userId);
  const until = addDays(date, 60);
  const bills = await db.bill.findMany({
    where: { userId },
    include: {
      occurrences: {
        where: {
          dueDate: { gte: dbDate(addDays(date, -30)), lte: dbDate(until) },
        },
      },
    },
  });
  for (const b of bills) {
    const live = b.status === "active" && b.archivedAt === null;
    await syncManagedEventSet(
      db,
      userId,
      "bill_due",
      `${b.id}:`,
      b.occurrences.map((o) => ({
        id: o.id,
        event:
          live && (o.status === "unpaid" || o.status === "partial")
            ? {
                title: `${b.name} due`,
                date: day(o.dueDate)!,
                reminderDays: [b.reminderDays, 0],
                color: "orange" as const,
              }
            : null,
      })),
    );
    await syncManagedEvent(
      db,
      userId,
      { type: "trial_end", id: b.id },
      live && b.trialEnds && day(b.trialEnds)! >= date
        ? {
            title: `${b.name}: free trial ends`,
            date: day(b.trialEnds)!,
            reminderDays: [3, 1],
            color: "orange",
          }
        : null,
    );
  }
  const cards = await db.finAccount.findMany({
    where: { userId, type: "credit_card" },
  });
  for (const c of cards) {
    let due: string | null = null;
    if (c.dueDay && !c.archivedAt) {
      const thisMonth = `${date.slice(0, 8)}${String(Math.min(c.dueDay, 28)).padStart(2, "0")}`;
      due = thisMonth >= date ? thisMonth : addMonths(thisMonth, 1);
    }
    await syncManagedEvent(
      db,
      userId,
      { type: "card_due", id: c.id },
      due
        ? {
            title: `${c.name} payment due`,
            date: due,
            reminderDays: [3, 0],
            color: "orange",
          }
        : null,
    );
  }
  const debts = await db.debt.findMany({ where: { userId } });
  for (const d of debts) {
    const live =
      d.status === "open" && d.dueDate && day(d.dueDate)! >= addDays(date, -30);
    await syncManagedEvent(
      db,
      userId,
      { type: "debt_due", id: d.id },
      live
        ? {
            title:
              d.direction === "lent"
                ? `${d.counterparty} to repay`
                : `Repay ${d.counterparty}`,
            date: day(d.dueDate)!,
            reminderDays: [3, 0],
            color: "orange",
          }
        : null,
    );
  }
}

/**
 * Hourly from the cron: tops up bill occurrences, records automatic bill
 * expenses that came due, and notifies once about overdue bills.
 */
export async function runBills(db: PrismaClient, now = new Date()) {
  const todayUtc = now.toISOString().slice(0, 10);
  let recorded = 0;
  let overdue = 0;
  for (const b of await db.bill.findMany({
    where: {
      status: "active",
      archivedAt: null,
      nextDue: { lte: dbDate(addDays(todayUtc, 90)) },
    },
    take: 1000,
  })) {
    await ensureOccurrences(db, b, addDays(todayUtc, 90));
  }
  const due = await db.billOccurrence.findMany({
    where: {
      status: "unpaid",
      dueDate: { lte: dbDate(todayUtc) },
      bill: {
        autoRecord: true,
        status: "active",
        accountId: { not: null },
        amountMinor: { not: null },
      },
    },
    include: { bill: true },
    take: 200,
  });
  for (const o of due) {
    try {
      await createTxn(db, o.userId, {
        type: o.bill.kind === "subscription" ? "subscription" : "bill",
        date: day(o.dueDate)!,
        accountId: o.bill.accountId!,
        amountMinor: (o.expectedMinor ?? o.bill.amountMinor!).toString(),
        billOccurrenceId: o.id,
      });
      recorded += 1;
    } catch {
      // A missing rate or archived account: leave it for the person.
    }
  }
  const late = await db.billOccurrence.findMany({
    where: {
      status: { in: ["unpaid", "partial"] },
      dueDate: { lt: dbDate(todayUtc), gte: dbDate(addDays(todayUtc, -60)) },
      bill: { status: "active", archivedAt: null },
    },
    include: { bill: true },
    take: 500,
  });
  for (const o of late) {
    if (
      await db.notification.findFirst({
        where: { userId: o.userId, sourceType: "bill_overdue", sourceId: o.id },
      })
    )
      continue;
    await db.notification.create({
      data: {
        userId: o.userId,
        kind: "system",
        title: `Overdue: ${o.bill.name}`,
        body: `It was due on ${day(o.dueDate)}.`,
        link: `/cashflow/bills?bill=${o.billId}`,
        sourceType: "bill_overdue",
        sourceId: o.id,
      },
    });
    overdue += 1;
  }
  return { recorded, overdue };
}

// Account writes also keep card due dates in the calendar.
export async function addAccount(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const a = await createAccount(db, userId, body);
  if ((a.type as string) === "credit_card")
    await syncCashflowEvents(db, userId);
  return a;
}
export async function changeAccount(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const a = await updateAccount(db, userId, id, body);
  if ((a.type as string) === "credit_card")
    await syncCashflowEvents(db, userId);
  return a;
}
export async function removeAccount(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  await deleteAccount(db, userId, id);
  await syncCashflowEvents(db, userId);
}

export const absMinor = abs;

/** Safe-to-spend as JSON (minor units as strings). */
export async function safeOut(db: PrismaClient, userId: string) {
  const r = await safeToSpend(db, userId);
  return {
    currency: r.currency,
    availableMinor: r.available.toString(),
    billsDueMinor: r.billsDue.toString(),
    fundsDueMinor: r.fundsDue.toString(),
    until: r.until,
    safeMinor: r.safe.toString(),
    dailyMinor: r.daily.toString(),
  };
}

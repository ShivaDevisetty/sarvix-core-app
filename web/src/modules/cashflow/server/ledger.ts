import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { z } from "@/contract/zod";
import {
  AccountInput,
  BulkTxnRequest,
  CategoryInput,
  ManualRateInput,
  ReceiveRequest,
  RecipientInput,
  TagInput,
  TxnCreate,
  TxnPatch,
  TxnQuery,
} from "@/contract/cashflow";
import { allocate, convert } from "@/lib/money";
import { HttpError, notFound, parseWith } from "@/server/api";
import { checkVersion, clientId } from "@/server/sync";
import { addMonths, debtState, totals } from "../logic";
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
  systemCategory,
  today,
  toReporting,
  TXN_INCLUDE,
  txnOut,
} from "./common";
import { rateFor } from "./rates";

const tx = <T>(
  db: PrismaClient,
  fn: (t: Prisma.TransactionClient) => Promise<T>,
) => db.$transaction(fn, { timeout: 20_000 });
const bad = (message: string) =>
  new HttpError(400, "validation_failed", message);

// ---------------------------------------------------------------------------
// Profile and rates
// ---------------------------------------------------------------------------

export async function updateProfile(
  db: PrismaClient,
  userId: string,
  body: Record<string, unknown>,
) {
  const current = await getProfile(db, userId);
  const next = { ...current, ...body } as typeof current;
  if (!next.currencies.includes(next.reportingCurrency))
    next.currencies = [next.reportingCurrency, ...next.currencies];
  await db.financeProfile.update({
    where: { userId },
    data: {
      reportingCurrency: next.reportingCurrency,
      currencies: [...new Set(next.currencies)],
      fyStartMonth: next.fyStartMonth,
      privacyMode: next.privacyMode,
      taxTracking: next.taxTracking,
      paymentMethods: next.paymentMethods,
      favourites: next.favourites,
      watchlist: next.watchlist,
    },
  });
  return getProfile(db, userId);
}

const manualOut = (m: {
  id: string;
  from: string;
  to: string;
  rate: string;
  validFrom: Date;
  createdAt: Date;
  updatedAt: Date;
}) => ({
  id: m.id,
  from: m.from,
  to: m.to,
  rate: m.rate,
  validFrom: day(m.validFrom)!,
  createdAt: m.createdAt.toISOString(),
  updatedAt: m.updatedAt.toISOString(),
});

export async function listManualRates(db: PrismaClient, userId: string) {
  const rows = await db.manualRate.findMany({
    where: { userId },
    orderBy: [{ from: "asc" }, { to: "asc" }, { validFrom: "desc" }],
  });
  return { items: rows.map(manualOut) };
}

export async function saveManualRate(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const input = parseWith(ManualRateInput, body);
  if (input.from === input.to) throw bad("to: Choose two different currencies");
  const row = await db.manualRate.upsert({
    where: {
      userId_from_to_validFrom: {
        userId,
        from: input.from,
        to: input.to,
        validFrom: dbDate(input.validFrom),
      },
    },
    update: { rate: input.rate },
    create: {
      userId,
      from: input.from,
      to: input.to,
      rate: input.rate,
      validFrom: dbDate(input.validFrom),
    },
  });
  return manualOut(row);
}

export async function deleteManualRate(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const { count } = await db.manualRate.deleteMany({ where: { id, userId } });
  if (count === 0) throw notFound("Rate");
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

type AccountRow = Awaited<
  ReturnType<PrismaClient["finAccount"]["findFirstOrThrow"]>
>;

async function accountSums(db: Db, userId: string, ids?: string[]) {
  const where = {
    userId,
    deletedAt: null,
    ...(ids ? { accountId: { in: ids } } : {}),
  };
  const [settled, pending, counts] = await Promise.all([
    db.txn.groupBy({
      by: ["accountId"],
      where: { ...where, status: { not: "in_transit" } },
      _sum: { amountMinor: true },
    }),
    db.txn.groupBy({
      by: ["accountId"],
      where: { ...where, status: "pending" },
      _sum: { amountMinor: true },
    }),
    db.txn.groupBy({ by: ["accountId"], where, _count: { _all: true } }),
  ]);
  return {
    settled: new Map(
      settled.map((r) => [r.accountId, r._sum.amountMinor ?? 0n]),
    ),
    pending: new Map(
      pending.map((r) => [r.accountId, r._sum.amountMinor ?? 0n]),
    ),
    count: new Map(counts.map((r) => [r.accountId, r._count._all])),
  };
}

export async function accountBalances(
  db: Db,
  userId: string,
  accounts: AccountRow[],
) {
  const sums = await accountSums(
    db,
    userId,
    accounts.map((a) => a.id),
  );
  return new Map(
    accounts.map((a) => [
      a.id,
      a.openingMinor + (sums.settled.get(a.id) ?? 0n),
    ]),
  );
}

async function accountsOut(db: Db, userId: string, rows: AccountRow[]) {
  const profile = await getProfile(db, userId);
  const sums = await accountSums(
    db,
    userId,
    rows.map((r) => r.id),
  );
  const date = await today(db, userId);
  return Promise.all(
    rows.map(async (a) => {
      const balance = a.openingMinor + (sums.settled.get(a.id) ?? 0n);
      const reporting = await toReporting(
        db,
        userId,
        balance,
        a.currency,
        profile.reportingCurrency,
        date,
      );
      return {
        id: a.id,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
        name: a.name,
        type: a.type as "bank",
        currency: a.currency,
        openingMinor: a.openingMinor.toString(),
        creditLimitMinor: s(a.creditLimitMinor),
        statementDay: a.statementDay,
        dueDay: a.dueDay,
        institution: a.institution,
        note: a.note,
        sortOrder: a.sortOrder,
        archived: a.archivedAt !== null,
        balanceMinor: balance.toString(),
        pendingMinor: (sums.pending.get(a.id) ?? 0n).toString(),
        reportingBalanceMinor: s(reporting),
        entries: sums.count.get(a.id) ?? 0,
      };
    }),
  );
}

export async function listAccounts(db: PrismaClient, userId: string) {
  const profile = await getProfile(db, userId);
  const rows = await db.finAccount.findMany({
    where: { userId },
    orderBy: [
      { archivedAt: { sort: "asc", nulls: "first" } },
      { sortOrder: "asc" },
      { createdAt: "asc" },
    ],
  });
  return {
    items: await accountsOut(db, userId, rows),
    currency: profile.reportingCurrency,
  };
}

export async function getAccount(db: PrismaClient, userId: string, id: string) {
  const row = await ownAccount(db, userId, id);
  return (await accountsOut(db, userId, [row]))[0];
}

function accountData(input: ReturnType<typeof AccountInput.parse>) {
  return {
    name: input.name,
    type: input.type,
    currency: input.currency,
    openingMinor: BigInt(input.openingMinor),
    creditLimitMinor: big(input.creditLimitMinor),
    statementDay: input.statementDay ?? null,
    dueDay: input.dueDay ?? null,
    institution: input.institution ?? null,
    note: input.note ?? null,
    sortOrder: input.sortOrder,
    archivedAt: input.archived ? new Date() : null,
  };
}

export async function createAccount(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const id = clientId(body);
  const input = parseWith(AccountInput, body);
  const profile = await getProfile(db, userId);
  const row = await db.finAccount.create({
    data: { ...(id ? { id } : {}), userId, ...accountData(input) },
  });
  if (!profile.currencies.includes(input.currency)) {
    await db.financeProfile.update({
      where: { userId },
      data: { currencies: [...profile.currencies, input.currency] },
    });
  }
  return (await accountsOut(db, userId, [row]))[0];
}

export async function updateAccount(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const current = await ownAccount(db, userId, id);
  checkVersion(current);
  const merged = {
    name: current.name,
    type: current.type,
    currency: current.currency,
    openingMinor: current.openingMinor.toString(),
    creditLimitMinor: s(current.creditLimitMinor),
    statementDay: current.statementDay,
    dueDay: current.dueDay,
    institution: current.institution,
    note: current.note,
    sortOrder: current.sortOrder,
    archived: current.archivedAt !== null,
    ...(body as object),
  };
  const input = parseWith(AccountInput, merged);
  if (
    input.currency !== current.currency &&
    (await db.txn.count({ where: { accountId: id } })) > 0
  ) {
    throw new HttpError(
      409,
      "has_entries",
      "An account with entries keeps its currency",
    );
  }
  const data = accountData(input);
  const row = await db.finAccount.update({
    where: { id },
    data: {
      ...data,
      archivedAt: input.archived ? (current.archivedAt ?? new Date()) : null,
    },
  });
  return (await accountsOut(db, userId, [row]))[0];
}

export async function deleteAccount(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const current = await ownAccount(db, userId, id);
  checkVersion(current);
  if ((await db.txn.count({ where: { accountId: id } })) > 0) {
    throw new HttpError(
      409,
      "has_entries",
      "This account has entries. Archive it instead, so its history stays",
    );
  }
  await db.finAccount.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Categories, tags, recipients
// ---------------------------------------------------------------------------

type CategoryRow = Awaited<
  ReturnType<PrismaClient["finCategory"]["findFirstOrThrow"]>
>;
const categoryOut = (c: CategoryRow) => ({
  id: c.id,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
  name: c.name,
  kind: c.kind as "expense",
  parentId: c.parentId,
  nature: c.nature as "need" | null,
  color: c.color,
  icon: c.icon,
  sortOrder: c.sortOrder,
  archived: c.archivedAt !== null,
  system: c.system,
});

export async function listCategories(db: PrismaClient, userId: string) {
  await getProfile(db, userId);
  const rows = await db.finCategory.findMany({
    where: { userId },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return { items: rows.map(categoryOut) };
}

async function checkParent(
  db: Db,
  userId: string,
  id: string | null,
  parentId: string | null | undefined,
  kind: string,
) {
  if (!parentId) return null;
  if (parentId === id)
    throw bad("parentId: A category cannot be its own parent");
  const parent = await db.finCategory.findFirst({
    where: { id: parentId, userId },
  });
  if (!parent) throw bad("parentId: Category not found");
  if (parent.parentId) throw bad("parentId: Subcategories go one level deep");
  if (parent.kind !== kind)
    throw bad("parentId: The parent must be the same kind");
  return parentId;
}

export async function createCategory(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const id = clientId(body);
  const input = parseWith(CategoryInput, body);
  await getProfile(db, userId);
  const parentId = await checkParent(
    db,
    userId,
    null,
    input.parentId,
    input.kind,
  );
  const row = await db.finCategory.create({
    data: {
      ...(id ? { id } : {}),
      userId,
      name: input.name,
      kind: input.kind,
      parentId,
      nature: input.nature ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      sortOrder: input.sortOrder,
      archivedAt: input.archived ? new Date() : null,
    },
  });
  return categoryOut(row);
}

export async function updateCategory(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const current = await db.finCategory.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Category");
  checkVersion(current);
  const { system: _s, ...rest } = categoryOut(current);
  void _s;
  const input = parseWith(CategoryInput, {
    ...rest,
    id: undefined,
    createdAt: undefined,
    updatedAt: undefined,
    ...(body as object),
  });
  const parentId = await checkParent(
    db,
    userId,
    id,
    input.parentId,
    input.kind,
  );
  const row = await db.finCategory.update({
    where: { id },
    data: {
      name: input.name,
      kind: current.system ? current.kind : input.kind,
      parentId,
      nature: input.nature ?? null,
      color: input.color ?? null,
      icon: input.icon ?? null,
      sortOrder: input.sortOrder,
      archivedAt: input.archived ? (current.archivedAt ?? new Date()) : null,
    },
  });
  return categoryOut(row);
}

export async function deleteCategory(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const current = await db.finCategory.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Category");
  checkVersion(current);
  if (current.system)
    throw new HttpError(
      409,
      "built_in",
      "Built-in categories can be archived but not deleted",
    );
  const used = await db.txn.count({ where: { userId, categoryId: id } });
  if (used > 0)
    throw new HttpError(
      409,
      "in_use",
      "This category has entries. Archive it, or move the entries first",
    );
  await db.finCategory.updateMany({
    where: { userId, parentId: id },
    data: { parentId: null },
  });
  await db.finCategory.delete({ where: { id } });
}

export async function listTags(db: PrismaClient, userId: string) {
  const rows = await db.finTag.findMany({
    where: { userId },
    include: { _count: { select: { txns: true } } },
    orderBy: { name: "asc" },
  });
  return {
    items: rows.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      uses: t._count.txns,
    })),
  };
}

export async function createTag(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const input = parseWith(TagInput, body);
  const row = await db.finTag.upsert({
    where: { userId_name: { userId, name: input.name } },
    update: { color: input.color ?? null },
    create: { userId, name: input.name, color: input.color ?? null },
  });
  return { id: row.id, name: row.name, color: row.color, uses: 0 };
}

export async function deleteTag(db: PrismaClient, userId: string, id: string) {
  const { count } = await db.finTag.deleteMany({ where: { id, userId } });
  if (count === 0) throw notFound("Tag");
}

type RecipientRow = Awaited<
  ReturnType<PrismaClient["recipient"]["findFirstOrThrow"]>
>;
const recipientOut = (r: RecipientRow) => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  name: r.name,
  kind: r.kind as "own",
  country: r.country,
  currency: r.currency,
  note: r.note,
  archived: r.archivedAt !== null,
});

export async function listRecipients(db: PrismaClient, userId: string) {
  const rows = await db.recipient.findMany({
    where: { userId },
    orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
  });
  return { items: rows.map(recipientOut) };
}

export async function saveRecipient(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.recipient.findFirst({ where: { id, userId } })
    : null;
  if (id && !current) throw notFound("Recipient");
  if (current) checkVersion(current);
  const newId = id ? undefined : clientId(body);
  const input = parseWith(
    RecipientInput,
    current
      ? {
          ...recipientOut(current),
          id: undefined,
          createdAt: undefined,
          updatedAt: undefined,
          ...(body as object),
        }
      : body,
  );
  const data = {
    name: input.name,
    kind: input.kind,
    country: input.country ?? null,
    currency: input.currency ?? null,
    note: input.note ?? null,
    archivedAt: input.archived ? (current?.archivedAt ?? new Date()) : null,
  };
  const row = current
    ? await db.recipient.update({ where: { id: current.id }, data })
    : await db.recipient.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  return recipientOut(row);
}

export async function deleteRecipient(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const current = await db.recipient.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Recipient");
  checkVersion(current);
  await db.txn.updateMany({
    where: { userId, recipientId: id },
    data: { recipientId: null },
  });
  await db.recipient.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

const OUTFLOW = new Set([
  "expense",
  "split",
  "recurring",
  "bill",
  "subscription",
  "lent",
]);
/** Types whose single entry can be edited freely (amount, rate, lines). */
const EDITABLE = new Set(["expense", "income", "recurring", "refund"]);

async function rateOrAsk(
  db: Db,
  userId: string,
  from: string,
  to: string,
  date: string,
  given?: string | null,
) {
  if (from === to) return "1";
  if (given) return given;
  const answer = await rateFor(db as PrismaClient, userId, from, to, date);
  if (!answer.rate) {
    throw new HttpError(
      422,
      "rate_needed",
      `No exchange rate for ${from} to ${to} on ${date}. Enter a rate to continue`,
    );
  }
  return answer.rate;
}

async function setTags(
  db: Db,
  userId: string,
  txnIds: string[],
  names: string[],
) {
  await db.txnTag.deleteMany({ where: { txnId: { in: txnIds } } });
  if (names.length === 0) return;
  const unique = [...new Set(names)];
  const tags = await Promise.all(
    unique.map((name) =>
      db.finTag.upsert({
        where: { userId_name: { userId, name } },
        update: {},
        create: { userId, name },
      }),
    ),
  );
  await db.txnTag.createMany({
    data: txnIds.flatMap((txnId) => tags.map((t) => ({ txnId, tagId: t.id }))),
    skipDuplicates: true,
  });
}

function checkLines(lines: TxnCreate["lines"], amount: bigint) {
  if (lines.length === 0) return;
  const sum = lines.reduce((a, l) => a + BigInt(l.amountMinor), 0n);
  if (sum !== amount)
    throw bad(`lines: The parts add up to ${sum}, not ${amount}`);
}

/** Next date of a repeat rule after `from`. */
export function nextRepeat(
  from: string,
  rule: { frequency: string; interval: number },
) {
  if (rule.frequency === "weekly") {
    const d = new Date(`${from}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7 * rule.interval);
    return d.toISOString().slice(0, 10);
  }
  return addMonths(
    from,
    rule.frequency === "yearly" ? 12 * rule.interval : rule.interval,
  );
}

/** Recomputes how much of a bill occurrence is paid from its live entries. */
export async function settleOccurrence(
  db: Db,
  userId: string,
  occurrenceId: string,
) {
  const occ = await db.billOccurrence.findFirst({
    where: { id: occurrenceId, userId },
    include: { bill: true },
  });
  if (!occ) return;
  const entries = await db.txn.findMany({
    where: { userId, billOccurrenceId: occurrenceId, deletedAt: null },
  });
  let paid = 0n;
  for (const e of entries) {
    if (e.currency === occ.bill.currency) paid += abs(e.amountMinor);
    else {
      const r = await rateFor(
        db as PrismaClient,
        userId,
        e.currency,
        occ.bill.currency,
        day(e.date)!,
      );
      paid += r.rate
        ? abs(convert(e.amountMinor, e.currency, occ.bill.currency, r.rate))
        : 0n;
    }
  }
  const status =
    occ.status === "skipped" && paid === 0n
      ? "skipped"
      : paid === 0n
        ? "unpaid"
        : occ.expectedMinor !== null && paid < occ.expectedMinor
          ? "partial"
          : "paid";
  await db.billOccurrence.update({
    where: { id: occ.id },
    data: { paidMinor: paid, status },
  });
}

/** Debt state from its terms and live payments. */
export async function debtNow(
  db: Db,
  userId: string,
  debtId: string,
  asOf: string,
) {
  const debt = await db.debt.findFirst({
    where: { id: debtId, userId },
    include: { payments: { orderBy: { date: "asc" } } },
  });
  if (!debt) throw notFound("Debt");
  const state = debtState(
    {
      principal: debt.principalMinor,
      startDate: day(debt.startDate)!,
      method: debt.method as "none",
      ratePct: debt.ratePct,
      compounding: debt.compounding as "monthly" | null,
      fixedInterest: debt.fixedInterestMinor,
    },
    debt.payments.map((p) => ({
      date: day(p.date)!,
      amount: p.principalMinor + p.interestMinor,
    })),
    asOf,
  );
  return { debt, state };
}

async function refreshDebtStatus(db: Db, userId: string, debtId: string) {
  const { debt, state } = await debtNow(
    db,
    userId,
    debtId,
    await today(db, userId),
  );
  if (debt.status === "written_off" || debt.status === "void") return;
  const settled = state.principal === 0n && state.interestDue === 0n;
  await db.debt.update({
    where: { id: debtId },
    data: { status: settled ? "settled" : "open" },
  });
}

type NewEntry = Omit<
  Prisma.TxnUncheckedCreateInput,
  "userId" | "reportingCurrency" | "reportingMinor" | "rate" | "currency"
> & {
  currency: string;
  rate?: string;
};

/**
 * Adds a transaction of any of the 12 types. Each type expands into the
 * entries it needs, in one database transaction:
 * - transfers become an out leg and an in leg (and a fee entry);
 * - an international transfer to your own account stays in transit until
 *   it is marked received; to someone else it is an expense;
 * - a split records the full payment with your own share, and each other
 *   person's share becomes money lent to them;
 * - lent and borrowed money create a debt; a repayment splits into interest
 *   and principal by the debt's own terms;
 * - a bill or subscription payment settles the bill's occurrence;
 * - a refund points at the purchase and reduces that category.
 */
export async function createTxn(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const mainId = clientId(body) ?? undefined;
  const input = parseWith(TxnCreate, body);
  const amount = BigInt(input.amountMinor);
  if (amount === 0n) throw bad("amountMinor: Enter an amount");
  const profile = await getProfile(db, userId);
  const reporting = profile.reportingCurrency;

  return tx(db, async (t) => {
    const account = await ownAccount(t, userId, input.accountId);
    if (account.archivedAt) throw bad("accountId: This account is archived");
    const categoryId = await ownCategory(t, userId, input.categoryId);
    if (
      input.tripId &&
      !(await t.trip.findFirst({ where: { id: input.tripId, userId } }))
    )
      throw bad("tripId: Trip not found");
    for (const l of input.lines) await ownCategory(t, userId, l.categoryId);
    const groupId = mainId ?? `c${randomUUID().replace(/-/g, "").slice(0, 24)}`;
    const date = input.date;

    const entries: NewEntry[] = [];
    const common = {
      type: input.type,
      date: dbDate(date),
      payee: input.payee ?? null,
      note: input.note ?? null,
      paymentMethod: input.paymentMethod ?? null,
      tripId: input.tripId ?? null,
    };
    const main: NewEntry = {
      ...common,
      ...(mainId ? { id: mainId } : {}),
      groupId,
      role: "main",
      accountId: account.id,
      currency: account.currency,
      amountMinor: OUTFLOW.has(input.type) ? -amount : amount,
      categoryId,
      taxMinor: big(input.taxMinor),
      rate: input.rate ?? undefined,
    };
    const fee = async (from: typeof account) => {
      if (!input.feeMinor || BigInt(input.feeMinor) === 0n) return;
      entries.push({
        ...common,
        groupId,
        role: "fee",
        accountId: from.id,
        currency: from.currency,
        amountMinor: -BigInt(input.feeMinor),
        categoryId: await systemCategory(t, userId, "fees"),
        payee: input.payee ?? "Transfer fee",
      });
    };
    const debtsToCreate: Prisma.DebtUncheckedCreateInput[] = [];

    switch (input.type) {
      case "expense":
      case "income":
      case "recurring": {
        checkLines(input.lines, amount);
        if (input.type === "recurring") {
          if (!input.repeat) throw bad("repeat: Choose how often this repeats");
          main.repeat = input.repeat;
          main.repeatNext = dbDate(nextRepeat(date, input.repeat));
        }
        entries.push(main);
        break;
      }
      case "refund": {
        if (input.refundOfId) {
          const original = await t.txn.findFirst({
            where: { id: input.refundOfId, userId, deletedAt: null },
          });
          if (!original || original.amountMinor >= 0n)
            throw bad("refundOfId: Choose the purchase this refunds");
          const earlier = await t.txn.aggregate({
            where: { userId, refundOfId: original.id, deletedAt: null },
            _sum: { amountMinor: true },
          });
          if (
            (earlier._sum.amountMinor ?? 0n) + amount > -original.amountMinor &&
            original.currency === account.currency
          ) {
            throw bad("amountMinor: Refunds cannot be more than the purchase");
          }
          main.refundOfId = original.id;
          main.categoryId = categoryId ?? original.categoryId;
          main.payee = input.payee ?? original.payee;
        }
        entries.push(main);
        break;
      }
      case "split": {
        if (input.participants.length === 0)
          throw bad("participants: Add who shares this");
        const others = input.participants.reduce(
          (a, p) => a + BigInt(p.amountMinor),
          0n,
        );
        if (others > amount)
          throw bad("participants: The shares add up to more than the total");
        main.personalMinor = -(amount - others);
        checkLines(input.lines, amount);
        entries.push(main);
        for (const p of input.participants) {
          if (BigInt(p.amountMinor) === 0n) continue;
          debtsToCreate.push({
            userId,
            direction: "lent",
            counterparty: p.name,
            currency: account.currency,
            principalMinor: BigInt(p.amountMinor),
            startDate: dbDate(date),
            method: "none",
            accountId: account.id,
            sourceTxnId: main.id ?? groupId,
            note: input.payee
              ? `Share of ${input.payee}`
              : "Share of a split expense",
          });
        }
        break;
      }
      case "transfer":
      case "international": {
        const recipient = input.recipientId
          ? await t.recipient.findFirst({
              where: { id: input.recipientId, userId },
            })
          : null;
        if (input.recipientId && !recipient)
          throw bad("recipientId: Recipient not found");
        if (input.type === "transfer" && !input.toAccountId)
          throw bad("toAccountId: Choose the account the money goes to");
        if (!input.toAccountId) {
          // International transfer to someone else: money leaves for good.
          entries.push({
            ...main,
            amountMinor: -amount,
            categoryId:
              categoryId ?? (await systemCategory(t, userId, "sent_home")),
            recipientId: recipient?.id ?? null,
            purpose: input.purpose ?? null,
            payee: input.payee ?? recipient?.name ?? null,
          });
          await fee(account);
          break;
        }
        if (input.toAccountId === account.id)
          throw bad("toAccountId: Choose a different account");
        const to = await ownAccount(
          t,
          userId,
          input.toAccountId,
          "Destination account",
        );
        let received = amount;
        if (to.currency !== account.currency) {
          if (input.toAmountMinor) received = BigInt(input.toAmountMinor);
          else
            received = convert(
              amount,
              account.currency,
              to.currency,
              await rateOrAsk(
                t,
                userId,
                account.currency,
                to.currency,
                date,
                input.transferRate,
              ),
            );
        } else if (input.toAmountMinor) {
          received = BigInt(input.toAmountMinor);
        }
        const inTransit = input.type === "international" && !input.received;
        entries.push({
          ...main,
          role: "out",
          amountMinor: -amount,
          categoryId: null,
          recipientId: recipient?.id ?? null,
          purpose: input.purpose ?? null,
        });
        entries.push({
          ...common,
          groupId,
          role: "in",
          accountId: to.id,
          currency: to.currency,
          amountMinor: received,
          status: inTransit ? "in_transit" : "cleared",
          settledAt: inTransit ? null : dbDate(date),
          recipientId: recipient?.id ?? null,
          purpose: input.purpose ?? null,
        });
        await fee(account);
        break;
      }
      case "bill":
      case "subscription": {
        if (!input.billOccurrenceId)
          throw bad("billOccurrenceId: Choose the bill this pays");
        const occ = await t.billOccurrence.findFirst({
          where: { id: input.billOccurrenceId, userId },
          include: { bill: true },
        });
        if (!occ) throw bad("billOccurrenceId: Bill not found");
        main.billOccurrenceId = occ.id;
        main.categoryId =
          categoryId ??
          occ.bill.categoryId ??
          (await systemCategory(
            t,
            userId,
            input.type === "subscription" ? "subscriptions" : "bills",
          ));
        main.payee = input.payee ?? occ.bill.payee ?? occ.bill.name;
        checkLines(input.lines, amount);
        entries.push(main);
        break;
      }
      case "lent":
      case "borrowed": {
        const counterparty = input.counterparty ?? input.payee;
        if (!counterparty) throw bad("counterparty: Who is this with?");
        const terms = input.debt ?? { method: "none" as const };
        entries.push({ ...main, payee: counterparty, categoryId: null });
        debtsToCreate.push({
          userId,
          direction: input.type,
          counterparty,
          currency: account.currency,
          principalMinor: amount,
          startDate: dbDate(date),
          method: terms.method,
          ratePct: terms.ratePct ?? null,
          compounding: terms.compounding ?? null,
          fixedInterestMinor: big(terms.fixedInterestMinor),
          termMonths: terms.termMonths ?? null,
          dueDate: terms.dueDate ? dbDate(terms.dueDate) : null,
          accountId: account.id,
          sourceTxnId: main.id ?? groupId,
        });
        break;
      }
      case "repayment": {
        if (!input.debtId) throw bad("debtId: Choose the debt being repaid");
        const { debt, state } = await debtNow(t, userId, input.debtId, date);
        if (debt.status !== "open")
          throw bad("debtId: This debt is already closed");
        if (debt.currency !== account.currency)
          throw bad(
            `accountId: Use an account in ${debt.currency}, the debt's currency`,
          );
        const owed = state.principal + state.interestDue;
        if (amount > owed) throw bad(`amountMinor: Only ${owed} is still owed`);
        const interest =
          amount < state.interestDue ? amount : state.interestDue;
        const principal = amount - interest;
        const paying = debt.direction === "borrowed";
        entries.push({
          ...main,
          amountMinor: paying ? -amount : amount,
          debtId: debt.id,
          payee: input.payee ?? debt.counterparty,
          categoryId:
            interest > 0n
              ? (categoryId ??
                (await systemCategory(
                  t,
                  userId,
                  paying ? "interest" : "interest_income",
                )))
              : null,
          lines: {
            create: [
              ...(interest > 0n
                ? [{ kind: "interest", amountMinor: interest, sortOrder: 0 }]
                : []),
              ...(principal > 0n
                ? [{ kind: "principal", amountMinor: principal, sortOrder: 1 }]
                : []),
            ],
          },
        });
        break;
      }
    }

    // Store every entry with its rate to the reporting currency.
    const created = [];
    for (const e of entries) {
      const rate = await rateOrAsk(
        t,
        userId,
        e.currency,
        reporting,
        date,
        e.rate,
      );
      const { rate: _r, lines: nested, ...rest } = e;
      void _r;
      const inputLines =
        e === main && input.type !== "repayment" ? input.lines : [];
      const row = await t.txn.create({
        data: {
          ...rest,
          userId,
          rate,
          reportingCurrency: reporting,
          reportingMinor: convert(
            e.amountMinor as bigint,
            e.currency,
            reporting,
            rate,
          ),
          lines: nested ?? {
            create: inputLines.map((l, i) => ({
              kind: l.kind,
              categoryId: l.categoryId ?? null,
              label: l.label ?? null,
              amountMinor: BigInt(l.amountMinor),
              sortOrder: i,
            })),
          },
        },
      });
      created.push(row);
    }
    const mainRow =
      created.find((c) => c.role === "main" || c.role === "out") ?? created[0];

    for (const d of debtsToCreate) {
      const debt = await t.debt.create({
        data: { ...d, sourceTxnId: mainRow.id },
      });
      if (input.type === "lent" || input.type === "borrowed")
        await t.txn.update({
          where: { id: mainRow.id },
          data: { debtId: debt.id },
        });
    }
    if (input.type === "repayment") {
      const interest = BigInt(
        (nestedAmount(entries[0], "interest") ?? 0n).toString(),
      );
      const principal = BigInt(
        (nestedAmount(entries[0], "principal") ?? 0n).toString(),
      );
      await t.debtPayment.create({
        data: {
          userId,
          debtId: input.debtId!,
          txnId: mainRow.id,
          date: dbDate(date),
          principalMinor: principal,
          interestMinor: interest,
        },
      });
      await refreshDebtStatus(t, userId, input.debtId!);
    }
    if (mainRow.billOccurrenceId)
      await settleOccurrence(t, userId, mainRow.billOccurrenceId);
    await setTags(
      t,
      userId,
      created.filter((c) => c.role !== "fee").map((c) => c.id),
      input.tags,
    );

    const rows = await t.txn.findMany({
      where: { id: { in: created.map((c) => c.id) } },
      include: TXN_INCLUDE,
    });
    const out = rows.map(txnOut);
    const first = out.find((o) => o.id === mainRow.id)!;
    return { ...first, related: out.filter((o) => o.id !== mainRow.id) };
  });
}

function nestedAmount(e: NewEntry, kind: string) {
  const lines =
    (
      e.lines as
        { create?: { kind: string; amountMinor: bigint }[] } | undefined
    )?.create ?? [];
  return lines.find((l) => l.kind === kind)?.amountMinor ?? null;
}

async function ownTxn(db: Db, userId: string, id: string) {
  if (!id) throw notFound("Transaction");
  const row = await db.txn.findFirst({
    where: { id, userId },
    include: TXN_INCLUDE,
  });
  if (!row) throw notFound("Transaction");
  return row;
}

export async function getTxn(db: PrismaClient, userId: string, id: string) {
  const row = await ownTxn(db, userId, id);
  const group = row.groupId
    ? await db.txn.findMany({
        where: { userId, groupId: row.groupId, id: { not: id } },
        include: TXN_INCLUDE,
      })
    : [];
  return { ...txnOut(row), related: group.map(txnOut) };
}

/**
 * Changes one entry. Amounts and rates can change on single-entry types;
 * transfers, splits, debts and bill payments keep their amounts (delete and
 * add again), so their linked records never disagree.
 */
export async function updateTxn(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const patch = parseWith(TxnPatch, body);
  return tx(db, async (t) => {
    const current = await ownTxn(t, userId, id);
    checkVersion(current);
    if (current.deletedAt)
      throw new HttpError(
        409,
        "deleted",
        "Restore this entry before changing it",
      );
    const amountChange =
      patch.amountMinor !== undefined ||
      patch.rate !== undefined ||
      patch.lines !== undefined;
    if (
      amountChange &&
      !(EDITABLE.has(current.type) && current.role === "main")
    ) {
      throw new HttpError(
        409,
        "linked_entry",
        "This entry is linked to others. Delete it and add it again to change the amount",
      );
    }
    if (patch.categoryId !== undefined)
      await ownCategory(t, userId, patch.categoryId);
    if (
      patch.tripId &&
      !(await t.trip.findFirst({ where: { id: patch.tripId, userId } }))
    )
      throw bad("tripId: Trip not found");
    const magnitude =
      patch.amountMinor !== undefined
        ? BigInt(patch.amountMinor)
        : abs(current.amountMinor);
    const amount = current.amountMinor < 0n ? -magnitude : magnitude;
    const rate = patch.rate ?? current.rate;
    if (patch.lines) {
      for (const l of patch.lines) await ownCategory(t, userId, l.categoryId);
      checkLines(patch.lines, magnitude);
    } else if (patch.amountMinor !== undefined && current.lines.length > 0) {
      checkLines(
        current.lines.map((l) => ({
          kind: l.kind as "split",
          amountMinor: l.amountMinor.toString(),
        })),
        magnitude,
      );
    }
    await t.txn.update({
      where: { id },
      data: {
        ...(patch.date !== undefined ? { date: dbDate(patch.date) } : {}),
        ...(patch.categoryId !== undefined
          ? { categoryId: patch.categoryId }
          : {}),
        ...(patch.payee !== undefined ? { payee: patch.payee } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.paymentMethod !== undefined
          ? { paymentMethod: patch.paymentMethod }
          : {}),
        ...(patch.taxMinor !== undefined
          ? { taxMinor: big(patch.taxMinor) }
          : {}),
        ...(patch.reconciled !== undefined
          ? { reconciled: patch.reconciled }
          : {}),
        ...(patch.tripId !== undefined ? { tripId: patch.tripId } : {}),
        ...(patch.status !== undefined && current.status !== "in_transit"
          ? { status: patch.status }
          : {}),
        ...(amountChange
          ? {
              amountMinor: amount,
              rate,
              reportingMinor: convert(
                amount,
                current.currency,
                current.reportingCurrency,
                rate,
              ),
            }
          : {}),
        ...(patch.lines
          ? {
              lines: {
                deleteMany: {},
                create: patch.lines.map((l, i) => ({
                  kind: l.kind,
                  categoryId: l.categoryId ?? null,
                  label: l.label ?? null,
                  amountMinor: BigInt(l.amountMinor),
                  sortOrder: i,
                })),
              },
            }
          : {}),
      },
    });
    if (patch.date !== undefined && current.groupId) {
      await t.txn.updateMany({
        where: { userId, groupId: current.groupId, id: { not: id } },
        data: { date: dbDate(patch.date) },
      });
    }
    if (patch.tags) await setTags(t, userId, [id], patch.tags);
    if (current.billOccurrenceId)
      await settleOccurrence(t, userId, current.billOccurrenceId);
    return txnOut(await ownTxn(t, userId, id));
  });
}

/** The ids of an entry and every entry recorded with it. */
async function groupIds(
  db: Db,
  userId: string,
  row: { id: string; groupId: string | null },
) {
  if (!row.groupId) return [row.id];
  const rows = await db.txn.findMany({
    where: { userId, groupId: row.groupId },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/**
 * Moves an entry, and everything recorded with it, to Recently deleted.
 * Bill occurrences and debts are brought back in line.
 */
export async function deleteTxn(db: PrismaClient, userId: string, id: string) {
  await tx(db, async (t) => {
    const current = await ownTxn(t, userId, id);
    checkVersion(current);
    if (current.deletedAt) return;
    await removeGroup(t, userId, current);
  });
}

async function removeGroup(
  t: Db,
  userId: string,
  current: { id: string; groupId: string | null },
) {
  const ids = await groupIds(t, userId, current);
  const rows = await t.txn.findMany({ where: { id: { in: ids } } });
  const created = await t.debt.findMany({
    where: { userId, sourceTxnId: { in: ids } },
    include: { _count: { select: { payments: true } } },
  });
  if (created.some((d) => d._count.payments > 0)) {
    throw new HttpError(
      409,
      "has_repayments",
      "Someone has repaid part of this. Delete those repayments first",
    );
  }
  await t.txn.updateMany({
    where: { id: { in: ids } },
    data: { deletedAt: new Date() },
  });
  if (created.length)
    await t.debt.updateMany({
      where: { id: { in: created.map((d) => d.id) } },
      data: { status: "void" },
    });
  await t.debtPayment.deleteMany({ where: { txnId: { in: ids } } });
  for (const r of rows) {
    if (r.billOccurrenceId)
      await settleOccurrence(t, userId, r.billOccurrenceId);
    if (r.debtId && r.type === "repayment")
      await refreshDebtStatus(t, userId, r.debtId);
  }
}

export async function restoreTxn(db: PrismaClient, userId: string, id: string) {
  return tx(db, async (t) => {
    const current = await ownTxn(t, userId, id);
    const ids = await groupIds(t, userId, current);
    await t.txn.updateMany({
      where: { id: { in: ids } },
      data: { deletedAt: null },
    });
    await t.debt.updateMany({
      where: { userId, sourceTxnId: { in: ids }, status: "void" },
      data: { status: "open" },
    });
    const rows = await t.txn.findMany({
      where: { id: { in: ids } },
      include: { lines: true },
    });
    for (const r of rows) {
      if (r.type === "repayment" && r.debtId) {
        const line = (k: string) =>
          r.lines.find((l) => l.kind === k)?.amountMinor ?? 0n;
        await t.debtPayment.upsert({
          where: { txnId: r.id },
          update: {},
          create: {
            userId,
            debtId: r.debtId,
            txnId: r.id,
            date: r.date,
            principalMinor: line("principal"),
            interestMinor: line("interest"),
          },
        });
        await refreshDebtStatus(t, userId, r.debtId);
      }
      if (r.billOccurrenceId)
        await settleOccurrence(t, userId, r.billOccurrenceId);
    }
    return txnOut(await ownTxn(t, userId, id));
  });
}

/** Marks money in transit as received, optionally with the amount that arrived. */
export async function receiveTxn(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const input = parseWith(ReceiveRequest, body);
  return tx(db, async (t) => {
    const row = await ownTxn(t, userId, id);
    const leg =
      row.status === "in_transit"
        ? row
        : await t.txn.findFirst({
            where: {
              userId,
              groupId: row.groupId ?? "-",
              status: "in_transit",
            },
          });
    if (!leg)
      throw new HttpError(
        409,
        "not_in_transit",
        "This transfer has already arrived",
      );
    const amount = input.amountMinor
      ? BigInt(input.amountMinor)
      : leg.amountMinor;
    await t.txn.update({
      where: { id: leg.id },
      data: {
        status: "cleared",
        settledAt: dbDate(input.date),
        amountMinor: amount,
        reportingMinor: convert(
          amount,
          leg.currency,
          leg.reportingCurrency,
          leg.rate,
        ),
      },
    });
    return txnOut(await ownTxn(t, userId, leg.id));
  });
}

export async function bulkTxns(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const input = parseWith(BulkTxnRequest, body);
  const rows = await db.txn.findMany({
    where: { userId, id: { in: input.ids } },
  });
  if (rows.length !== new Set(input.ids).size) throw notFound("Transaction");
  const ids = rows.map((r) => r.id);
  switch (input.action) {
    case "categorise": {
      const categoryId = await ownCategory(db, userId, input.categoryId);
      const { count } = await db.txn.updateMany({
        where: { id: { in: ids }, role: { in: ["main", "fee"] } },
        data: { categoryId },
      });
      return { changed: count };
    }
    case "tag":
    case "untag": {
      if (!input.tag) throw bad("tag: Enter a tag");
      const tag = await db.finTag.upsert({
        where: { userId_name: { userId, name: input.tag } },
        update: {},
        create: { userId, name: input.tag },
      });
      if (input.action === "tag") {
        const { count } = await db.txnTag.createMany({
          data: ids.map((txnId) => ({ txnId, tagId: tag.id })),
          skipDuplicates: true,
        });
        return { changed: count };
      }
      const { count } = await db.txnTag.deleteMany({
        where: { tagId: tag.id, txnId: { in: ids } },
      });
      return { changed: count };
    }
    case "reconcile":
    case "unreconcile": {
      const { count } = await db.txn.updateMany({
        where: { id: { in: ids } },
        data: { reconciled: input.action === "reconcile" },
      });
      return { changed: count };
    }
    case "delete": {
      let changed = 0;
      for (const r of rows) {
        if (r.deletedAt) continue;
        await tx(db, (t) => removeGroup(t, userId, r));
        changed += 1;
      }
      return { changed };
    }
    case "restore": {
      for (const r of rows) await restoreTxn(db, userId, r.id);
      return { changed: rows.length };
    }
  }
}

export function txnWhere(
  userId: string,
  q: z.infer<typeof TxnQuery>,
): Prisma.TxnWhereInput {
  const where: Prisma.TxnWhereInput = {
    userId,
    deletedAt: q.deleted === "1" ? { not: null } : null,
  };
  if (q.accountId) where.accountId = q.accountId;
  if (q.categoryId)
    where.OR = [
      { categoryId: q.categoryId },
      { lines: { some: { categoryId: q.categoryId } } },
    ];
  if (q.type) where.type = q.type;
  if (q.status) where.status = q.status;
  if (q.tripId) where.tripId = q.tripId;
  if (q.tag) where.tags = { some: { tag: { name: q.tag } } };
  if (q.from || q.to)
    where.date = {
      ...(q.from ? { gte: dbDate(q.from) } : {}),
      ...(q.to ? { lte: dbDate(q.to) } : {}),
    };
  if (q.q) {
    const text = { contains: q.q, mode: "insensitive" as const };
    where.AND = [
      {
        OR: [
          { payee: text },
          { note: text },
          { purpose: text },
          { tags: { some: { tag: { name: text } } } },
        ],
      },
    ];
  }
  if (q.min || q.max) {
    const min = q.min ? BigInt(q.min) : null;
    const max = q.max ? BigInt(q.max) : null;
    const range = (sign: 1n | -1n) =>
      sign === 1n
        ? {
            amountMinor: {
              ...(min !== null ? { gte: min } : {}),
              ...(max !== null ? { lte: max } : {}),
            },
          }
        : {
            amountMinor: {
              ...(max !== null ? { gte: -max } : {}),
              ...(min !== null ? { lte: -min } : {}),
            },
          };
    where.AND = [
      ...((where.AND as Prisma.TxnWhereInput[]) ?? []),
      { OR: [range(1n), range(-1n)] },
    ];
  }
  return where;
}

export async function listTxns(
  db: PrismaClient,
  userId: string,
  q: z.infer<typeof TxnQuery>,
) {
  const profile = await getProfile(db, userId);
  const where = txnWhere(userId, q);
  const limit = q.limit ?? 100;
  const offset = q.cursor ? Number.parseInt(q.cursor, 10) || 0 : 0;
  const [rows, all] = await Promise.all([
    db.txn.findMany({
      where,
      include: TXN_INCLUDE,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      skip: offset,
      take: limit + 1,
    }),
    db.txn.findMany({
      where,
      select: {
        type: true,
        role: true,
        amountMinor: true,
        reportingMinor: true,
        reportingCurrency: true,
        currency: true,
        date: true,
        personalMinor: true,
        status: true,
        categoryId: true,
        lines: { select: { kind: true, amountMinor: true, categoryId: true } },
      },
    }),
  ]);
  const { values } = await inReporting(
    db,
    userId,
    profile.reportingCurrency,
    all,
  );
  const t = totals(all.map((r, i) => entryOf(r, values[i])));
  return {
    items: rows.slice(0, limit).map(txnOut),
    nextCursor: rows.length > limit ? String(offset + limit) : null,
    currency: profile.reportingCurrency,
    totals: {
      income: t.income.toString(),
      expense: t.expense.toString(),
      net: t.net.toString(),
    },
  };
}

/**
 * Creates the next copies of recurring expenses that have come due. Called
 * from the cron; each copy is created once (the parent's next date moves on).
 */
export async function runRecurring(db: PrismaClient, now = new Date()) {
  const due = await db.txn.findMany({
    where: { type: "recurring", deletedAt: null, repeatNext: { lte: now } },
    take: 200,
  });
  let created = 0;
  for (const parent of due) {
    const rule = parent.repeat as {
      frequency: string;
      interval: number;
      until?: string | null;
    } | null;
    if (!rule || !parent.repeatNext) continue;
    const date = day(parent.repeatNext)!;
    if (rule.until && date > rule.until) {
      await db.txn.update({
        where: { id: parent.id },
        data: { repeatNext: null },
      });
      continue;
    }
    await tx(db, async (t) => {
      const claimed = await t.txn.updateMany({
        where: { id: parent.id, repeatNext: parent.repeatNext },
        data: { repeatNext: dbDate(nextRepeat(date, rule)) },
      });
      if (claimed.count === 0) return;
      const rate =
        parent.currency === parent.reportingCurrency
          ? "1"
          : ((
              await rateFor(
                t as PrismaClient,
                parent.userId,
                parent.currency,
                parent.reportingCurrency,
                date,
              )
            ).rate ?? parent.rate);
      await t.txn.create({
        data: {
          userId: parent.userId,
          type: "expense",
          role: "main",
          date: dbDate(date),
          accountId: parent.accountId,
          amountMinor: parent.amountMinor,
          currency: parent.currency,
          reportingCurrency: parent.reportingCurrency,
          rate,
          reportingMinor: convert(
            parent.amountMinor,
            parent.currency,
            parent.reportingCurrency,
            rate,
          ),
          categoryId: parent.categoryId,
          payee: parent.payee,
          note: parent.note,
          paymentMethod: parent.paymentMethod,
          repeatParentId: parent.id,
        },
      });
      created += 1;
    });
  }
  return { created };
}

/** Splits an amount over category lines by weights (largest remainder). */
export function splitByWeights(total: bigint, weights: number[]) {
  return allocate(total, weights);
}

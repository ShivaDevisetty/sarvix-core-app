import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { FinanceProfile, Txn as TxnOut } from "@/contract/cashflow";
import { REGIONS } from "@/contract/regions";
import { convert } from "@/lib/money";
import { dateToDb, todayIn } from "@/lib/time";
import { loadSettings } from "@/modules/settings/server/settings";
import { HttpError, notFound } from "@/server/api";
import type { Entry } from "../logic";
import { rateCache } from "./rates";

export type Db = PrismaClient | Prisma.TransactionClient;

export const day = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : null;
export const dbDate = (iso: string) => dateToDb(iso);
export const s = (v: bigint | null | undefined) =>
  v === null || v === undefined ? null : v.toString();
export const big = (v: string | null | undefined) =>
  v === null || v === undefined ? null : BigInt(v);
export const abs = (v: bigint) => (v < 0n ? -v : v);

export async function today(db: Db, userId: string) {
  return todayIn((await loadSettings(db as PrismaClient, userId)).timeZone);
}

// ---------------------------------------------------------------------------
// Profile and default categories
// ---------------------------------------------------------------------------

const DEFAULT_CATEGORIES: {
  name: string;
  kind: "expense" | "income";
  nature?: "need" | "want";
  system?: string;
  icon: string;
}[] = [
  { name: "Groceries", kind: "expense", nature: "need", icon: "basket" },
  { name: "Eating out", kind: "expense", nature: "want", icon: "utensils" },
  { name: "Housing", kind: "expense", nature: "need", icon: "home" },
  { name: "Utilities", kind: "expense", nature: "need", icon: "bolt" },
  { name: "Transport", kind: "expense", nature: "need", icon: "car" },
  { name: "Health", kind: "expense", nature: "need", icon: "heart" },
  { name: "Education", kind: "expense", nature: "need", icon: "book" },
  { name: "Shopping", kind: "expense", nature: "want", icon: "bag" },
  { name: "Entertainment", kind: "expense", nature: "want", icon: "film" },
  { name: "Travel", kind: "expense", nature: "want", icon: "plane" },
  {
    name: "Subscriptions",
    kind: "expense",
    nature: "want",
    system: "subscriptions",
    icon: "repeat",
  },
  {
    name: "Bills",
    kind: "expense",
    nature: "need",
    system: "bills",
    icon: "receipt",
  },
  {
    name: "Gifts and donations",
    kind: "expense",
    nature: "want",
    icon: "gift",
  },
  {
    name: "Taxes",
    kind: "expense",
    nature: "need",
    system: "tax",
    icon: "landmark",
  },
  {
    name: "Fees and charges",
    kind: "expense",
    nature: "need",
    system: "fees",
    icon: "percent",
  },
  {
    name: "Interest paid",
    kind: "expense",
    nature: "need",
    system: "interest",
    icon: "percent",
  },
  {
    name: "Sent home and abroad",
    kind: "expense",
    system: "sent_home",
    icon: "send",
  },
  { name: "Other", kind: "expense", icon: "dots" },
  { name: "Salary", kind: "income", system: "salary", icon: "wallet" },
  { name: "Business", kind: "income", icon: "briefcase" },
  {
    name: "Interest earned",
    kind: "income",
    system: "interest_income",
    icon: "percent",
  },
  { name: "Gifts received", kind: "income", icon: "gift" },
  { name: "Other income", kind: "income", icon: "dots" },
];

const PAYMENT_METHODS: Record<string, string[]> = {
  IN: ["UPI", "Debit card", "Credit card", "Cash", "Net banking"],
  US: ["Debit card", "Credit card", "Cash", "ACH", "Zelle"],
  CA: ["Debit card", "Credit card", "Cash", "Interac"],
  GB: ["Debit card", "Credit card", "Cash", "Bank transfer"],
};

function profileOut(p: {
  reportingCurrency: string;
  currencies: string[];
  fyStartMonth: number;
  privacyMode: boolean;
  taxTracking: boolean;
  paymentMethods: string[];
  favourites: unknown;
  watchlist: unknown;
}): FinanceProfile {
  return {
    reportingCurrency: p.reportingCurrency,
    currencies: p.currencies,
    fyStartMonth: p.fyStartMonth,
    privacyMode: p.privacyMode,
    taxTracking: p.taxTracking,
    paymentMethods: p.paymentMethods,
    favourites: (p.favourites ?? []) as FinanceProfile["favourites"],
    watchlist: (p.watchlist ?? []) as FinanceProfile["watchlist"],
  };
}

/**
 * The person's Cashflow profile, created on first use from their settings
 * (currency and country), with the default categories.
 */
export async function getProfile(
  db: Db,
  userId: string,
): Promise<FinanceProfile> {
  const found = await db.financeProfile.findUnique({ where: { userId } });
  if (found) return profileOut(found);
  const settings = await db.userSettings.findUnique({ where: { userId } });
  const region = REGIONS.find((r) => r.country === settings?.country);
  const currency = settings?.currency ?? region?.currency ?? "INR";
  const fyStartMonth =
    settings?.country === "IN"
      ? 4
      : settings?.country === "GB"
        ? 4
        : settings?.country === "AU"
          ? 7
          : 1;
  const created = await db.financeProfile.upsert({
    where: { userId },
    update: {},
    create: {
      userId,
      reportingCurrency: currency,
      currencies: [currency],
      fyStartMonth,
      paymentMethods: PAYMENT_METHODS[settings?.country ?? ""] ?? [
        "Debit card",
        "Credit card",
        "Cash",
        "Bank transfer",
      ],
    },
  });
  if ((await db.finCategory.count({ where: { userId } })) === 0) {
    await db.finCategory.createMany({
      data: DEFAULT_CATEGORIES.map((c, i) => ({
        userId,
        name: c.name,
        kind: c.kind,
        nature: c.nature ?? null,
        system: c.system ?? null,
        icon: c.icon,
        sortOrder: i,
      })),
    });
  }
  return profileOut(created);
}

/** A built-in category by its stable key (fees, interest, sent_home...). */
export async function systemCategory(db: Db, userId: string, system: string) {
  const found = await db.finCategory.findFirst({ where: { userId, system } });
  if (found) return found.id;
  const c = DEFAULT_CATEGORIES.find((x) => x.system === system);
  const created = await db.finCategory.create({
    data: {
      userId,
      name: c?.name ?? system,
      kind: c?.kind ?? "expense",
      system,
      nature: c?.nature ?? null,
      icon: c?.icon ?? null,
      sortOrder: 900,
    },
  });
  return created.id;
}

// ---------------------------------------------------------------------------
// Ownership checks
// ---------------------------------------------------------------------------

export async function ownAccount(
  db: Db,
  userId: string,
  id: string,
  what = "Account",
) {
  if (!id) throw notFound(what);
  const a = await db.finAccount.findFirst({ where: { id, userId } });
  if (!a) throw notFound(what);
  return a;
}

export async function ownCategory(
  db: Db,
  userId: string,
  id: string | null | undefined,
) {
  if (!id) return null;
  const c = await db.finCategory.findFirst({ where: { id, userId } });
  if (!c)
    throw new HttpError(
      400,
      "validation_failed",
      "categoryId: Category not found",
    );
  return c.id;
}

// ---------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------

export const TXN_INCLUDE = {
  lines: { orderBy: { sortOrder: "asc" } },
  tags: { include: { tag: true } },
} as const satisfies Prisma.TxnInclude;
export type TxnRow = Prisma.TxnGetPayload<{ include: typeof TXN_INCLUDE }>;

export function txnOut(t: TxnRow): TxnOut {
  return {
    id: t.id,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    type: t.type as TxnOut["type"],
    role: t.role as TxnOut["role"],
    groupId: t.groupId,
    date: day(t.date)!,
    accountId: t.accountId,
    amountMinor: t.amountMinor.toString(),
    currency: t.currency,
    reportingCurrency: t.reportingCurrency,
    rate: t.rate,
    reportingMinor: t.reportingMinor.toString(),
    personalMinor: s(t.personalMinor),
    categoryId: t.categoryId,
    payee: t.payee,
    note: t.note,
    paymentMethod: t.paymentMethod,
    taxMinor: s(t.taxMinor),
    status: t.status as TxnOut["status"],
    settledAt: day(t.settledAt),
    reconciled: t.reconciled,
    refundOfId: t.refundOfId,
    billOccurrenceId: t.billOccurrenceId,
    debtId: t.debtId,
    tripId: t.tripId,
    recipientId: t.recipientId,
    purpose: t.purpose,
    repeat: (t.repeat ?? null) as TxnOut["repeat"],
    tags: t.tags.map((x) => x.tag.name).sort(),
    lines: t.lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      categoryId: l.categoryId,
      label: l.label,
      amountMinor: l.amountMinor.toString(),
    })),
    deletedAt: t.deletedAt?.toISOString() ?? null,
  };
}

/** The fields the counting rules in logic.ts need, from a stored row. */
export function entryOf(
  t: Pick<
    TxnRow,
    | "type"
    | "role"
    | "amountMinor"
    | "reportingMinor"
    | "personalMinor"
    | "status"
    | "categoryId"
  > & {
    lines?: { kind: string; amountMinor: bigint; categoryId: string | null }[];
  },
  reporting?: bigint,
): Entry {
  return {
    type: t.type as Entry["type"],
    role: t.role as Entry["role"],
    amount: t.amountMinor,
    reporting: reporting ?? t.reportingMinor,
    personal: t.personalMinor,
    status: t.status as Entry["status"],
    categoryId: t.categoryId,
    lines: (t.lines ?? []).map((l) => ({
      kind: l.kind,
      amount: l.amountMinor,
      categoryId: l.categoryId,
    })),
  };
}

/**
 * Restates stored entries in the current reporting currency. Entries saved
 * while the reporting currency was the same keep their stored amount; others
 * are converted at the rate on their own date. Currencies with no rate are
 * reported so the screen can ask for one.
 */
export async function inReporting<
  T extends {
    reportingCurrency: string;
    reportingMinor: bigint;
    amountMinor: bigint;
    currency: string;
    date: Date;
  },
>(db: Db, userId: string, currency: string, rows: T[]) {
  const lookup = rateCache(db as PrismaClient, userId);
  const missing = new Set<string>();
  const values: bigint[] = [];
  for (const r of rows) {
    if (r.reportingCurrency === currency) {
      values.push(r.reportingMinor);
      continue;
    }
    const answer = await lookup(r.currency, currency, day(r.date)!);
    if (answer.rate)
      values.push(convert(r.amountMinor, r.currency, currency, answer.rate));
    else {
      missing.add(r.currency);
      values.push(0n);
    }
  }
  return { values, missing: [...missing] };
}

/** Converts an amount for display in the reporting currency, today. */
export async function toReporting(
  db: Db,
  userId: string,
  amount: bigint,
  from: string,
  to: string,
  date: string,
) {
  if (from === to) return amount;
  const answer = await rateCache(db as PrismaClient, userId)(from, to, date);
  return answer.rate ? convert(amount, from, to, answer.rate) : null;
}

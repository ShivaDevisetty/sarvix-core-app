import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ACCOUNT_TYPES_LABELS } from "@/contract/cashflow";
import {
  ASSET_LABELS,
  AssetInput,
  GoalInput,
  LiabilityInput,
  ValuationInput,
} from "@/contract/wealth";
import { netWorth, type WorthItem } from "@/modules/cashflow/logic";
import {
  day,
  dbDate,
  type Db,
  getProfile,
  ownAccount,
  today,
  toReporting,
} from "@/modules/cashflow/server/common";
import { accountBalances, debtNow } from "@/modules/cashflow/server/ledger";
import { HttpError, notFound, parseWith } from "@/server/api";
import { checkVersion, clientId } from "@/server/sync";

const bad = (message: string) =>
  new HttpError(400, "validation_failed", message);
const meta = (r: { id: string; createdAt: Date; updatedAt: Date }) => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

type AssetRow = Prisma.AssetGetPayload<{ include: { valuations: true } }>;

/** The value of an asset on a date: its linked account's balance, else its latest valuation. */
function valueOn(a: AssetRow, date: string, balances: Map<string, bigint>) {
  if (a.accountId && balances.has(a.accountId))
    return { value: balances.get(a.accountId)!, date };
  const v = [...a.valuations]
    .filter((x) => day(x.date)! <= date)
    .sort((x, y) => (x.date < y.date ? 1 : -1))[0];
  return v ? { value: v.valueMinor, date: day(v.date)! } : null;
}

async function assetsOut(db: Db, userId: string, rows: AssetRow[]) {
  const date = await today(db, userId);
  const accounts = await db.finAccount.findMany({
    where: {
      userId,
      id: { in: rows.map((r) => r.accountId).filter((x): x is string => !!x) },
    },
  });
  const balances = await accountBalances(db, userId, accounts);
  return rows.map((a) => {
    const v = valueOn(a, date, balances);
    return {
      ...meta(a),
      name: a.name,
      type: a.type as "other",
      currency: a.currency,
      liquid: a.liquid,
      accountId: a.accountId,
      note: a.note,
      archived: a.archivedAt !== null,
      valueMinor: v ? v.value.toString() : null,
      valueDate: v?.date ?? null,
      valuations: [...a.valuations]
        .sort((x, y) => (x.date < y.date ? -1 : 1))
        .map((x) => ({
          id: x.id,
          date: day(x.date)!,
          valueMinor: x.valueMinor.toString(),
        })),
    };
  });
}

async function ownAsset(db: Db, userId: string, id: string) {
  if (!id) throw notFound("Asset");
  const a = await db.asset.findFirst({
    where: { id, userId },
    include: { valuations: true },
  });
  if (!a) throw notFound("Asset");
  return a;
}

export async function listAssets(db: PrismaClient, userId: string) {
  const rows = await db.asset.findMany({
    where: { userId },
    include: { valuations: true },
    orderBy: [
      { archivedAt: { sort: "asc", nulls: "first" } },
      { createdAt: "asc" },
    ],
  });
  return { items: await assetsOut(db, userId, rows) };
}

export async function getAsset(db: PrismaClient, userId: string, id: string) {
  return (await assetsOut(db, userId, [await ownAsset(db, userId, id)]))[0];
}

export async function saveAsset(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id ? await ownAsset(db, userId, id) : null;
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const base = current
    ? {
        name: current.name,
        type: current.type,
        currency: current.currency,
        liquid: current.liquid,
        accountId: current.accountId,
        note: current.note,
        archived: current.archivedAt !== null,
      }
    : {};
  const input = parseWith(AssetInput, { ...base, ...(body as object) });
  if (input.accountId) {
    const acc = await ownAccount(db, userId, input.accountId);
    if (acc.currency !== input.currency)
      throw bad(`currency: The linked account is in ${acc.currency}`);
  }
  const date = input.valueDate ?? (await today(db, userId));
  const data = {
    name: input.name,
    type: input.type,
    currency: input.currency,
    liquid: input.liquid,
    accountId: input.accountId ?? null,
    note: input.note ?? null,
    archivedAt: input.archived ? (current?.archivedAt ?? new Date()) : null,
  };
  const row = await db.$transaction(async (t) => {
    const a = current
      ? await t.asset.update({ where: { id: current.id }, data })
      : await t.asset.create({
          data: { ...(newId ? { id: newId } : {}), userId, ...data },
        });
    if (input.valueMinor) {
      await t.assetValuation.upsert({
        where: { assetId_date: { assetId: a.id, date: dbDate(date) } },
        update: { valueMinor: BigInt(input.valueMinor) },
        create: {
          assetId: a.id,
          date: dbDate(date),
          valueMinor: BigInt(input.valueMinor),
        },
      });
    }
    return a;
  });
  return getAsset(db, userId, row.id);
}

export async function deleteAsset(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const a = await ownAsset(db, userId, id);
  checkVersion(a);
  await db.asset.delete({ where: { id } });
}

export async function addValuation(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const input = parseWith(ValuationInput, body);
  const a = await ownAsset(db, userId, id);
  if (a.accountId)
    throw new HttpError(
      409,
      "linked_account",
      "This asset follows its Cashflow account's balance",
    );
  await db.assetValuation.upsert({
    where: { assetId_date: { assetId: a.id, date: dbDate(input.date) } },
    update: { valueMinor: BigInt(input.valueMinor) },
    create: {
      assetId: a.id,
      date: dbDate(input.date),
      valueMinor: BigInt(input.valueMinor),
    },
  });
  await db.asset.update({
    where: { id: a.id },
    data: { updatedAt: new Date() },
  });
  return getAsset(db, userId, id);
}

export async function deleteValuation(
  db: PrismaClient,
  userId: string,
  id: string,
  valuationId: string,
) {
  const a = await ownAsset(db, userId, id);
  const { count } = await db.assetValuation.deleteMany({
    where: { id: valuationId, assetId: a.id },
  });
  if (count === 0) throw notFound("Valuation");
  return getAsset(db, userId, id);
}

// ---------------------------------------------------------------------------
// Liabilities
// ---------------------------------------------------------------------------

type LiabilityRow = Awaited<
  ReturnType<PrismaClient["liability"]["findFirstOrThrow"]>
>;
const liabilityOut = (l: LiabilityRow) => ({
  ...meta(l),
  name: l.name,
  type: l.type as "other",
  currency: l.currency,
  balanceMinor: l.balanceMinor.toString(),
  asOf: day(l.asOf)!,
  note: l.note,
  archived: l.archivedAt !== null,
});

export async function listLiabilities(db: PrismaClient, userId: string) {
  const rows = await db.liability.findMany({
    where: { userId },
    orderBy: [
      { archivedAt: { sort: "asc", nulls: "first" } },
      { createdAt: "asc" },
    ],
  });
  return { items: rows.map(liabilityOut) };
}

export async function saveLiability(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.liability.findFirst({ where: { id, userId } })
    : null;
  if (id && !current) throw notFound("Liability");
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const base = current
    ? {
        ...liabilityOut(current),
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
      }
    : {};
  const input = parseWith(LiabilityInput, { ...base, ...(body as object) });
  const data = {
    name: input.name,
    type: input.type,
    currency: input.currency,
    balanceMinor: BigInt(input.balanceMinor),
    asOf: dbDate(input.asOf),
    note: input.note ?? null,
    archivedAt: input.archived ? (current?.archivedAt ?? new Date()) : null,
  };
  const row = current
    ? await db.liability.update({ where: { id: current.id }, data })
    : await db.liability.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  return liabilityOut(row);
}

export async function deleteLiability(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const current = await db.liability.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Liability");
  checkVersion(current);
  await db.liability.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Net worth
// ---------------------------------------------------------------------------

type Part = {
  item: WorthItem;
  group: string;
  label: string;
  currency: string;
  native: bigint;
};

/**
 * Everything that makes up net worth on a date, converted into the reporting
 * currency. Accounts and debts come from Cashflow; assets and liabilities
 * from here.
 */
export async function worth(db: Db, userId: string, date?: string) {
  const profile = await getProfile(db, userId);
  const on = date ?? (await today(db, userId));
  const cur = profile.reportingCurrency;
  const missing = new Set<string>();
  const conv = async (v: bigint, from: string) => {
    const r = await toReporting(db, userId, v, from, cur, on);
    if (r === null) missing.add(from);
    return r ?? 0n;
  };
  const parts: Part[] = [];
  const accounts = await db.finAccount.findMany({
    where: { userId, archivedAt: null },
  });
  const balances = await accountBalances(db, userId, accounts);
  for (const a of accounts) {
    const native = balances.get(a.id) ?? 0n;
    parts.push({
      item: {
        kind: "account",
        id: a.id,
        accountType: a.type,
        value: await conv(native, a.currency),
      },
      group: a.type === "credit_card" || native < 0n ? "cards" : a.type,
      label: ACCOUNT_TYPES_LABELS[a.type as "bank"] ?? a.type,
      currency: a.currency,
      native,
    });
  }
  const allBalances = new Map(balances);
  const assets = await db.asset.findMany({
    where: { userId, archivedAt: null },
    include: { valuations: true },
  });
  for (const a of assets) {
    const v = valueOn(a, on, allBalances);
    if (!v) continue;
    parts.push({
      item: {
        kind: "asset",
        id: a.id,
        value: await conv(v.value, a.currency),
        liquid: a.liquid,
        accountId: a.accountId,
      },
      group: a.type,
      label: ASSET_LABELS[a.type as "other"] ?? a.type,
      currency: a.currency,
      native: v.value,
    });
  }
  const debts = await db.debt.findMany({ where: { userId, status: "open" } });
  for (const d of debts) {
    const { state } = await debtNow(db, userId, d.id, on);
    const owed = state.principal + state.interestDue;
    if (owed <= 0n) continue;
    const value = await conv(owed, d.currency);
    if (d.direction === "lent")
      parts.push({
        item: { kind: "receivable", id: d.id, value },
        group: "receivable",
        label: "Owed to you",
        currency: d.currency,
        native: owed,
      });
    else
      parts.push({
        item: { kind: "debt", id: d.id, value },
        group: "debt",
        label: "Loans and debts",
        currency: d.currency,
        native: owed,
      });
  }
  const transit = await db.txn.findMany({
    where: { userId, deletedAt: null, status: "in_transit" },
  });
  for (const t of transit)
    parts.push({
      item: {
        kind: "in_transit",
        id: t.id,
        value: await conv(t.amountMinor, t.currency),
      },
      group: "in_transit",
      label: "Money in transit",
      currency: t.currency,
      native: t.amountMinor,
    });
  const liabilities = await db.liability.findMany({
    where: { userId, archivedAt: null },
  });
  for (const l of liabilities)
    parts.push({
      item: {
        kind: "liability",
        id: l.id,
        value: await conv(l.balanceMinor, l.currency),
      },
      group: l.type,
      label:
        {
          tax: "Tax due",
          accrued_interest: "Interest due",
          mortgage: "Mortgage",
          other: "Other liabilities",
        }[l.type] ?? l.type,
      currency: l.currency,
      native: l.balanceMinor,
    });

  const totals = netWorth(parts.map((p) => p.item));
  const linked = new Set(accounts.map((a) => a.id));
  const owns = parts.filter((p) => {
    if (p.item.kind === "asset")
      return !(p.item.accountId && linked.has(p.item.accountId));
    if (p.item.kind === "account") return p.item.value >= 0n;
    return p.item.kind === "receivable" || p.item.kind === "in_transit";
  });
  const owes = parts.filter(
    (p) =>
      p.item.kind === "debt" ||
      p.item.kind === "liability" ||
      (p.item.kind === "account" && p.item.value < 0n),
  );
  const sum = (
    list: Part[],
    key: (p: Part) => string,
    label: (p: Part) => string,
    sign = 1n,
  ) => {
    const m = new Map<string, { label: string; amount: bigint }>();
    for (const p of list) {
      const k = key(p);
      const e = m.get(k) ?? { label: label(p), amount: 0n };
      e.amount += sign * p.item.value;
      m.set(k, e);
    }
    return [...m.entries()]
      .filter(([, v]) => v.amount !== 0n)
      .sort((a, b) => (b[1].amount > a[1].amount ? 1 : -1))
      .map(([k, v]) => ({
        key: k,
        label: v.label,
        amountMinor: v.amount.toString(),
      }));
  };
  return {
    currency: cur,
    date: on,
    totals,
    byType: sum(
      owns,
      (p) => p.group,
      (p) => p.label,
    ),
    byCurrency: sum(
      owns,
      (p) => p.currency,
      (p) => p.currency,
    ),
    owed: sum(
      owes,
      (p) => (p.item.kind === "account" ? "cards" : p.group),
      (p) => (p.item.kind === "account" ? "Cards and overdrafts" : p.label),
      -1n,
    ).map((x) => ({
      ...x,
      amountMinor: (BigInt(x.amountMinor) < 0n
        ? -BigInt(x.amountMinor)
        : BigInt(x.amountMinor)
      ).toString(),
    })),
    missing: [...missing],
    privacyMode: profile.privacyMode,
  };
}

const monthOf = (date: string) => `${date.slice(0, 8)}01`;

/** Records this month's net worth once (the cron and the Snapshot button call this). */
export async function takeSnapshot(
  db: PrismaClient,
  userId: string,
  replace = false,
) {
  const w = await worth(db, userId);
  const month = dbDate(monthOf(w.date));
  const data = {
    currency: w.currency,
    totalMinor: w.totals.total,
    liquidMinor: w.totals.liquid,
    assetsMinor: w.totals.assets,
    liabilitiesMinor: w.totals.liabilities,
    breakdown: {
      byType: w.byType,
      owed: w.owed,
      byCurrency: w.byCurrency,
    } as Prisma.InputJsonValue,
  };
  if (replace)
    await db.netWorthSnapshot.upsert({
      where: { userId_month: { userId, month } },
      update: data,
      create: { userId, month, ...data },
    });
  else
    await db.netWorthSnapshot.createMany({
      data: [{ userId, month, ...data }],
      skipDuplicates: true,
    });
  return snapshotOut(
    await db.netWorthSnapshot.findUniqueOrThrow({
      where: { userId_month: { userId, month } },
    }),
  );
}

const snapshotOut = (
  s: Awaited<ReturnType<PrismaClient["netWorthSnapshot"]["findFirstOrThrow"]>>,
) => ({
  month: day(s.month)!,
  currency: s.currency,
  totalMinor: s.totalMinor.toString(),
  liquidMinor: s.liquidMinor.toString(),
  assetsMinor: s.assetsMinor.toString(),
  liabilitiesMinor: s.liabilitiesMinor.toString(),
});

/** Monthly snapshots for everyone with Cashflow set up; once per month each. From the hourly cron. */
export async function runSnapshots(db: PrismaClient, now = new Date()) {
  const month = dbDate(monthOf(now.toISOString().slice(0, 10)));
  const due = await db.financeProfile.findMany({
    where: { user: { netWorthSnapshots: { none: { month } } } },
    select: { userId: true },
    take: 200,
  });
  let taken = 0;
  for (const { userId } of due) {
    try {
      await takeSnapshot(db, userId);
      taken += 1;
    } catch {
      // Try again next hour.
    }
  }
  return { taken };
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

type GoalRow = Awaited<
  ReturnType<PrismaClient["wealthGoal"]["findFirstOrThrow"]>
>;

async function goalsOut(
  db: Db,
  userId: string,
  rows: GoalRow[],
  w?: Awaited<ReturnType<typeof worth>>,
) {
  const now = w ?? (rows.length ? await worth(db, userId) : null);
  const out = [];
  for (const g of rows) {
    const inReporting = now
      ? g.kind === "liquid"
        ? now.totals.liquid
        : now.totals.total
      : null;
    const current =
      inReporting === null || !now
        ? null
        : g.currency === now.currency
          ? inReporting
          : await toReporting(
              db,
              userId,
              inReporting,
              now.currency,
              g.currency,
              now.date,
            );
    let achievedAt = g.achievedAt;
    if (!achievedAt && current !== null && current >= g.targetMinor) {
      achievedAt = new Date();
      await db.wealthGoal.update({ where: { id: g.id }, data: { achievedAt } });
    }
    out.push({
      ...meta(g),
      name: g.name,
      kind: g.kind as "net_worth",
      currency: g.currency,
      targetMinor: g.targetMinor.toString(),
      targetDate: day(g.targetDate),
      currentMinor: current === null ? null : current.toString(),
      pct:
        current === null || g.targetMinor === 0n
          ? 0
          : Math.max(
              0,
              Math.min(100, Number((current * 100n) / g.targetMinor)),
            ),
      achievedAt: achievedAt?.toISOString() ?? null,
      milestoneId: g.milestoneId,
    });
  }
  return out;
}

export async function listGoals(db: PrismaClient, userId: string) {
  const rows = await db.wealthGoal.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  return { items: await goalsOut(db, userId, rows) };
}

export async function saveGoal(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.wealthGoal.findFirst({ where: { id, userId } })
    : null;
  if (id && !current) throw notFound("Goal");
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const base = current
    ? {
        name: current.name,
        kind: current.kind,
        currency: current.currency,
        targetMinor: current.targetMinor.toString(),
        targetDate: day(current.targetDate),
      }
    : {};
  const input = parseWith(GoalInput, { ...base, ...(body as object) });
  const data = {
    name: input.name,
    kind: input.kind,
    currency: input.currency,
    targetMinor: BigInt(input.targetMinor),
    targetDate: input.targetDate ? dbDate(input.targetDate) : null,
  };
  const changedTarget =
    current &&
    (current.targetMinor !== data.targetMinor || current.kind !== data.kind);
  const row = current
    ? await db.wealthGoal.update({
        where: { id: current.id },
        data: { ...data, ...(changedTarget ? { achievedAt: null } : {}) },
      })
    : await db.wealthGoal.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  return (await goalsOut(db, userId, [row]))[0];
}

export async function deleteGoal(db: PrismaClient, userId: string, id: string) {
  const current = await db.wealthGoal.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Goal");
  checkVersion(current);
  await db.wealthGoal.delete({ where: { id } });
}

/** Adds a My Journey milestone for a goal, once. */
export async function goalMilestone(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const g = await db.wealthGoal.findFirst({ where: { id, userId } });
  if (!g) throw notFound("Goal");
  if (!g.milestoneId) {
    const { createRecord } = await import("@/server/records");
    const { JOURNEY } = await import("@/modules/journey/server/journey");
    const { formatMoney } = await import("@/lib/money");
    const reached = g.achievedAt !== null;
    const m = await createRecord(db, JOURNEY.milestones, userId, {
      kind: "financial",
      title: g.name,
      startDate: reached
        ? g.achievedAt!.toISOString().slice(0, 10)
        : (day(g.targetDate) ?? null),
      status: reached ? "past" : "future",
      description: `${g.kind === "liquid" ? "Liquid net worth" : "Net worth"} of ${formatMoney(g.targetMinor, g.currency)}.`,
      source: { type: "cashflow", id: g.id },
    });
    await db.wealthGoal.update({
      where: { id: g.id },
      data: { milestoneId: m.id },
    });
  }
  return (await listGoals(db, userId)).items.find((x) => x.id === id)!;
}

// ---------------------------------------------------------------------------
// Overview and export
// ---------------------------------------------------------------------------

export async function wealthOverview(db: PrismaClient, userId: string) {
  const w = await worth(db, userId);
  const history = await db.netWorthSnapshot.findMany({
    where: { userId },
    orderBy: { month: "asc" },
    take: 120,
  });
  const goals = await db.wealthGoal.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  const current = {
    month: monthOf(w.date),
    currency: w.currency,
    totalMinor: w.totals.total.toString(),
    liquidMinor: w.totals.liquid.toString(),
    assetsMinor: w.totals.assets.toString(),
    liabilitiesMinor: w.totals.liabilities.toString(),
  };
  const past = history
    .map(snapshotOut)
    .filter((s) => s.month !== current.month);
  return {
    currency: w.currency,
    date: w.date,
    totalMinor: w.totals.total.toString(),
    liquidMinor: w.totals.liquid.toString(),
    assetsMinor: w.totals.assets.toString(),
    liabilitiesMinor: w.totals.liabilities.toString(),
    byType: w.byType,
    byCurrency: w.byCurrency,
    owed: w.owed,
    history: [...past, current],
    goals: await goalsOut(db, userId, goals, w),
    missingRates: w.missing,
    privacyMode: w.privacyMode,
  };
}

export async function exportWealth(db: PrismaClient, userId: string) {
  return {
    exportedAt: new Date().toISOString(),
    assets: (await listAssets(db, userId)).items,
    liabilities: (await listLiabilities(db, userId)).items,
    goals: (await listGoals(db, userId)).items,
    snapshots: (
      await db.netWorthSnapshot.findMany({
        where: { userId },
        orderBy: { month: "asc" },
      })
    ).map(snapshotOut),
  };
}

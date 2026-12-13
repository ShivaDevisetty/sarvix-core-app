import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  DATE_FORMATS,
  ImportCreate,
  ImportMapping,
  ImportPreviewRequest,
  ImportRowsPatch,
  ReconcileRequest,
  ReportDefinition,
  SavedReportInput,
} from "@/contract/cashflow";
import type { z } from "@/contract/zod";
import { toMinor } from "@/lib/money";
import { HttpError, notFound, parseWith } from "@/server/api";
import { checkVersion, clientId } from "@/server/sync";
import {
  addDays,
  addMonths,
  byCategory,
  counts,
  importKey,
  totals,
} from "../logic";
import {
  abs,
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
  TXN_INCLUDE,
  txnOut,
} from "./common";
import { accountBalances, createTxn } from "./ledger";
import { safeToSpend } from "./planning";

const bad = (message: string) =>
  new HttpError(400, "validation_failed", message);
const LIQUID = ["bank", "cash", "wallet", "savings"];

type Row = Prisma.TxnGetPayload<{
  include: { lines: true; tags: { include: { tag: true } } };
}>;

async function rowsBetween(
  db: Db,
  userId: string,
  from: string,
  to: string,
  extra: Prisma.TxnWhereInput = {},
) {
  return db.txn.findMany({
    where: {
      userId,
      deletedAt: null,
      date: { gte: dbDate(from), lte: dbDate(to) },
      ...extra,
    },
    include: { lines: true, tags: { include: { tag: true } } },
    orderBy: { date: "asc" },
  });
}

const monthStart = (date: string) => `${date.slice(0, 8)}01`;
const monthEnd = (date: string) => addDays(addMonths(monthStart(date), 1), -1);

// ---------------------------------------------------------------------------
// Overview and insights
// ---------------------------------------------------------------------------

export async function overview(db: PrismaClient, userId: string) {
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const start = monthStart(date);
  const rows = await rowsBetween(db, userId, start, monthEnd(date));
  const { values, missing } = await inReporting(
    db,
    userId,
    profile.reportingCurrency,
    rows,
  );
  const t = totals(rows.map((r, i) => entryOf(r, values[i])));
  const accounts = await db.finAccount.findMany({
    where: { userId, archivedAt: null },
  });
  const balances = await accountBalances(db, userId, accounts);
  let cash = 0n;
  let cards = 0n;
  const missingNow = new Set(missing);
  for (const a of accounts) {
    const v = await toReporting(
      db,
      userId,
      balances.get(a.id) ?? 0n,
      a.currency,
      profile.reportingCurrency,
      date,
    );
    if (v === null) {
      missingNow.add(a.currency);
      continue;
    }
    if (a.type === "credit_card") cards += v;
    else if (LIQUID.includes(a.type)) cash += v;
  }
  const transit = await db.txn.findMany({
    where: { userId, deletedAt: null, status: "in_transit" },
  });
  let inTransit = 0n;
  for (const t2 of transit)
    inTransit +=
      (await toReporting(
        db,
        userId,
        t2.amountMinor,
        t2.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;
  const safe = await safeToSpend(db, userId, date);
  const { listBills, listBudgets } = await import("./planning");
  const bills = await listBills(db, userId);
  const budgets = await listBudgets(db, userId, date);
  const recent = await db.txn.findMany({
    where: { userId, deletedAt: null },
    include: TXN_INCLUDE,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 8,
  });
  return {
    currency: profile.reportingCurrency,
    month: {
      start,
      income: t.income.toString(),
      expense: t.expense.toString(),
      net: t.net.toString(),
    },
    cashMinor: cash.toString(),
    inTransitMinor: inTransit.toString(),
    cardsMinor: cards.toString(),
    safeToSpend: {
      safeMinor: safe.safe.toString(),
      dailyMinor: safe.daily.toString(),
      until: safe.until,
    },
    billsDue: bills.timeline
      .filter((o) => o.dueDate <= addDays(date, 14))
      .slice(0, 8),
    budgets: budgets.items.map((b) => ({
      id: b.budget.id,
      name: b.budget.name,
      pct: b.total.pct,
      remainingMinor: b.total.remaining,
      currency: b.budget.currency,
    })),
    recent: recent.map(txnOut),
    accounts: accounts.length,
    privacyMode: profile.privacyMode,
    missingRates: [...missingNow],
  };
}

const add = (
  m: Map<string, { label: string; amount: bigint; count: number }>,
  key: string,
  label: string,
  v: bigint,
) => {
  if (v === 0n) return;
  const cur = m.get(key) ?? { label, amount: 0n, count: 0 };
  cur.amount += v;
  cur.count += 1;
  m.set(key, cur);
};
const ranked = (
  m: Map<string, { label: string; amount: bigint; count: number }>,
  limit = 50,
) =>
  [...m.entries()]
    .sort((a, b) =>
      b[1].amount > a[1].amount ? 1 : b[1].amount < a[1].amount ? -1 : 0,
    )
    .slice(0, limit)
    .map(([key, v]) => ({
      key,
      label: v.label,
      amountMinor: v.amount.toString(),
      count: v.count,
    }));

export async function insights(
  db: PrismaClient,
  userId: string,
  q: { from?: string; to?: string },
) {
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const from = q.from ?? monthStart(date);
  const to = q.to ?? monthEnd(date);
  if (from > to) throw bad("from: The start comes after the end");
  const rows = await rowsBetween(db, userId, from, to);
  const { values } = await inReporting(
    db,
    userId,
    profile.reportingCurrency,
    rows,
  );
  const entries = rows.map((r, i) => entryOf(r, values[i]));
  const t = totals(entries);
  const cats = await db.finCategory.findMany({ where: { userId } });
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const nature = new Map(cats.map((c) => [c.id, c.nature]));
  const parentOf = new Map(cats.map((c) => [c.id, c.parentId]));

  const byCat = new Map<
    string,
    { label: string; amount: bigint; count: number }
  >();
  for (const [k, v] of byCategory(entries))
    add(byCat, k, catName.get(k) ?? "Uncategorised", v);
  const byTag = new Map<
    string,
    { label: string; amount: bigint; count: number }
  >();
  const byPayee = new Map<
    string,
    { label: string; amount: bigint; count: number }
  >();
  const months = new Map<string, { income: bigint; expense: bigint }>();
  const days = new Map<string, bigint>();
  const curr = new Map<string, { income: bigint; expense: bigint }>();
  let need = 0n;
  let want = 0n;
  let unset = 0n;
  let moved = 0n;
  let fees = 0n;
  let sentAbroad = 0n;
  let taxPaid = 0n;
  let withheld = 0n;
  let interestPaid = 0n;
  let interestEarned = 0n;
  const sent = new Map<
    string,
    { name: string; amount: bigint; count: number }
  >();
  const recipients = new Map(
    (await db.recipient.findMany({ where: { userId } })).map((r) => [
      r.id,
      r.name,
    ]),
  );
  const sentHomeCat = cats.find((c) => c.system === "sent_home")?.id;

  rows.forEach((r, i) => {
    const e = entries[i];
    const c = counts(e);
    const d = day(r.date)!;
    const m = months.get(d.slice(0, 7)) ?? { income: 0n, expense: 0n };
    m.income += c.income;
    m.expense += c.expense;
    months.set(d.slice(0, 7), m);
    if (c.expense !== 0n) days.set(d, (days.get(d) ?? 0n) + c.expense);
    const cc = curr.get(r.currency) ?? { income: 0n, expense: 0n };
    const own = counts({ ...e, reporting: e.amount });
    cc.income += own.income;
    cc.expense += own.expense;
    curr.set(r.currency, cc);
    if (c.expense !== 0n) {
      for (const tg of r.tags) add(byTag, tg.tag.name, tg.tag.name, c.expense);
      if (r.payee) add(byPayee, r.payee.toLowerCase(), r.payee, c.expense);
      const cat = r.categoryId;
      const nat = cat
        ? (nature.get(cat) ??
          (parentOf.get(cat) ? nature.get(parentOf.get(cat)!) : null))
        : null;
      if (nat === "need") need += c.expense;
      else if (nat === "want") want += c.expense;
      else unset += c.expense;
    }
    if (r.role === "out") moved += -values[i];
    if (r.role === "fee") fees += -values[i];
    if (r.type === "international" && r.role === "main") {
      sentAbroad += -values[i];
      const key = r.recipientId ?? (r.payee ?? "Someone").toLowerCase();
      const cur = sent.get(key) ?? {
        name:
          (r.recipientId && recipients.get(r.recipientId)) ||
          r.payee ||
          "Someone",
        amount: 0n,
        count: 0,
      };
      cur.amount += -values[i];
      cur.count += 1;
      sent.set(key, cur);
    } else if (
      r.categoryId &&
      r.categoryId === sentHomeCat &&
      r.role === "main"
    ) {
      sentAbroad += -values[i];
    }
    if (r.taxMinor) {
      const tax =
        values[i] === 0n || r.amountMinor === 0n
          ? 0n
          : (r.taxMinor * abs(values[i])) / abs(r.amountMinor);
      if (r.amountMinor < 0n) taxPaid += tax;
      else withheld += tax;
    }
    if (r.type === "repayment") {
      if (r.amountMinor < 0n) interestPaid += c.expense;
      else interestEarned += c.income;
    }
  });

  const inTransitRows = await db.txn.findMany({
    where: { userId, deletedAt: null, status: "in_transit" },
  });
  let inTransit = 0n;
  for (const r of inTransitRows)
    inTransit +=
      (await toReporting(
        db,
        userId,
        r.amountMinor,
        r.currency,
        profile.reportingCurrency,
        date,
      )) ?? 0n;

  const watch = profile.watchlist.map((w) => {
    let spent = 0n;
    if (w.kind === "category") {
      for (const [k, v] of byCategory(entries))
        if (k === w.key || parentOf.get(k) === w.key) spent += v;
    } else {
      spent = byPayee.get(w.key.toLowerCase())?.amount ?? 0n;
    }
    return {
      kind: w.kind,
      key: w.key,
      limitMinor: w.limitMinor,
      spentMinor: spent.toString(),
    };
  });

  return {
    currency: profile.reportingCurrency,
    from,
    to,
    totals: {
      income: t.income.toString(),
      expense: t.expense.toString(),
      net: t.net.toString(),
    },
    byCategory: ranked(byCat),
    byTag: ranked(byTag),
    byPayee: ranked(byPayee, 20),
    byMonth: [...months.entries()]
      .sort()
      .map(([month, v]) => ({
        month,
        income: v.income.toString(),
        expense: v.expense.toString(),
      })),
    byDay: [...days.entries()]
      .sort()
      .map(([d, v]) => ({ date: d, expense: v.toString() })),
    needsWants: {
      need: need.toString(),
      want: want.toString(),
      unset: unset.toString(),
    },
    transfers: {
      moved: moved.toString(),
      inTransit: inTransit.toString(),
      fees: fees.toString(),
      sentAbroad: sentAbroad.toString(),
    },
    sentHome: [...sent.entries()].map(([k, v]) => ({
      recipientId: k,
      name: v.name,
      amountMinor: v.amount.toString(),
      count: v.count,
    })),
    tax: { paid: taxPaid.toString(), withheld: withheld.toString() },
    interest: {
      paid: interestPaid.toString(),
      earned: interestEarned.toString(),
    },
    watchlist: watch,
    byCurrency: [...curr.entries()].map(([currency, v]) => ({
      currency,
      income: v.income.toString(),
      expense: v.expense.toString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Saved reports
// ---------------------------------------------------------------------------

type Definition = z.infer<typeof ReportDefinition>;
type ReportRow = Awaited<
  ReturnType<PrismaClient["savedReport"]["findFirstOrThrow"]>
>;
const reportOut = (r: ReportRow) => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  name: r.name,
  definition: r.definition as Definition,
});

export async function listReports(db: PrismaClient, userId: string) {
  const rows = await db.savedReport.findMany({
    where: { userId },
    orderBy: { name: "asc" },
  });
  return { items: rows.map(reportOut) };
}

export async function saveReport(
  db: PrismaClient,
  userId: string,
  id: string | null,
  body: unknown,
) {
  const current = id
    ? await db.savedReport.findFirst({ where: { id, userId } })
    : null;
  if (id && !current) throw notFound("Report");
  if (current) checkVersion(current);
  const newId = current ? undefined : clientId(body);
  const input = parseWith(
    SavedReportInput,
    current
      ? {
          name: current.name,
          definition: current.definition,
          ...(body as object),
        }
      : body,
  );
  const data = {
    name: input.name,
    definition: input.definition as Prisma.InputJsonValue,
  };
  const row = current
    ? await db.savedReport.update({ where: { id: current.id }, data })
    : await db.savedReport.create({
        data: { ...(newId ? { id: newId } : {}), userId, ...data },
      });
  return reportOut(row);
}

export async function deleteReport(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const current = await db.savedReport.findFirst({ where: { id, userId } });
  if (!current) throw notFound("Report");
  checkVersion(current);
  await db.savedReport.delete({ where: { id } });
}

/** Runs a report definition: income and expense grouped one way. */
export async function runReport(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const def = parseWith(ReportDefinition, body);
  const profile = await getProfile(db, userId);
  const date = await today(db, userId);
  const from = def.from ?? monthStart(addMonths(date, -11));
  const to = def.to ?? date;
  const where: Prisma.TxnWhereInput = {};
  if (def.types?.length) where.type = { in: def.types };
  if (def.accountIds?.length) where.accountId = { in: def.accountIds };
  if (def.categoryIds?.length)
    where.OR = [
      { categoryId: { in: def.categoryIds } },
      { lines: { some: { categoryId: { in: def.categoryIds } } } },
    ];
  if (def.tags?.length)
    where.tags = { some: { tag: { name: { in: def.tags } } } };
  const rows = await rowsBetween(db, userId, from, to, where);
  const { values } = await inReporting(
    db,
    userId,
    profile.reportingCurrency,
    rows,
  );
  const labels = new Map<string, string>();
  if (def.groupBy === "category")
    for (const c of await db.finCategory.findMany({ where: { userId } }))
      labels.set(c.id, c.name);
  if (def.groupBy === "account")
    for (const a of await db.finAccount.findMany({ where: { userId } }))
      labels.set(a.id, a.name);
  const groups = new Map<
    string,
    { income: bigint; expense: bigint; count: number }
  >();
  const put = (key: string, income: bigint, expense: bigint) => {
    if (income === 0n && expense === 0n) return;
    const g = groups.get(key) ?? { income: 0n, expense: 0n, count: 0 };
    g.income += income;
    g.expense += expense;
    g.count += 1;
    groups.set(key, g);
  };
  rows.forEach((r: Row, i) => {
    const e = entryOf(r, values[i]);
    const c = counts(e);
    switch (def.groupBy) {
      case "category": {
        if (c.expense !== 0n)
          for (const [k, v] of byCategory([e])) put(k, 0n, v);
        if (c.income !== 0n) put(r.categoryId ?? "uncategorised", c.income, 0n);
        break;
      }
      case "tag":
        for (const t of r.tags.length
          ? r.tags.map((x) => x.tag.name)
          : ["(no tag)"])
          put(t, c.income, c.expense);
        break;
      case "payee":
        put(r.payee ?? "(no payee)", c.income, c.expense);
        break;
      case "month":
        put(day(r.date)!.slice(0, 7), c.income, c.expense);
        break;
      case "account":
        put(r.accountId, c.income, c.expense);
        break;
      case "type":
        put(r.type, c.income, c.expense);
        break;
    }
  });
  const sorted = [...groups.entries()].sort((a, b) =>
    def.groupBy === "month"
      ? a[0] < b[0]
        ? -1
        : 1
      : b[1].expense + b[1].income > a[1].expense + a[1].income
        ? 1
        : -1,
  );
  let income = 0n;
  let expense = 0n;
  for (const [, g] of sorted) {
    income += g.income;
    expense += g.expense;
  }
  return {
    currency: profile.reportingCurrency,
    rows: sorted.map(([key, g]) => ({
      key,
      label:
        labels.get(key) ?? (key === "uncategorised" ? "Uncategorised" : key),
      income: g.income.toString(),
      expense: g.expense.toString(),
      count: g.count,
    })),
    totals: { income: income.toString(), expense: expense.toString() },
  };
}

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

/** Parses CSV text (RFC 4180 quoting) into rows of cells. */
export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

function guessDelimiter(text: string) {
  const head = text.split(/\r?\n/).slice(0, 5).join("\n");
  const scores = ([",", ";", "\t", "|"] as const).map(
    (d) => [d, head.split(d).length] as const,
  );
  return scores.sort((a, b) => b[1] - a[1])[0][0];
}

/** Parses a date in the given layout; null when it is not a real date. */
export function parseDate(
  text: string,
  format: (typeof DATE_FORMATS)[number],
): string | null {
  const t = text.trim();
  const parts = t.split(/[-/.\s]+/).map((p) => Number.parseInt(p, 10));
  if (parts.length < 3 || parts.some(Number.isNaN)) return null;
  let [y, m, d] = [0, 0, 0];
  if (format === "YYYY-MM-DD") [y, m, d] = parts;
  else if (format === "MM/DD/YYYY") [m, d, y] = parts;
  else [d, m, y] = parts;
  if (y < 100) y += 2000;
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const check = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(check.getTime()) ||
    check.toISOString().slice(0, 10) !== iso
    ? null
    : iso;
}

/** Parses a statement amount ("1,234.50", "(12.00)", "-3,5", "₹ 200 CR") into minor units. */
export function parseAmount(
  text: string,
  currency: string,
  decimal: "." | ",",
): bigint | null {
  let t = text.trim();
  if (!t) return null;
  let negative = false;
  if (/^\(.*\)$/.test(t)) {
    negative = true;
    t = t.slice(1, -1);
  }
  if (/\b(dr|debit)\b/i.test(t)) negative = true;
  t = t.replace(/\b(cr|dr|credit|debit)\b/gi, "");
  if (t.includes("-")) negative = !negative;
  t = t.replace(/[^0-9.,]/g, "");
  if (decimal === ",") t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  try {
    const v = toMinor(t, currency);
    return negative ? -v : v;
  } catch {
    return null;
  }
}

function guessMapping(
  headers: string[],
  sample: string[][],
  delimiter: string,
): z.infer<typeof ImportMapping> | null {
  const find = (...names: RegExp[]) =>
    headers.findIndex((h) => names.some((n) => n.test(h.trim())));
  const dateColumn = find(/date/i, /posted/i);
  const descriptionColumn = find(
    /desc/i,
    /narration/i,
    /details/i,
    /particular/i,
    /memo/i,
    /payee/i,
  );
  const amountColumn = find(/^amount/i, /value/i);
  const debitColumn = find(/debit/i, /withdraw/i, /^dr$/i);
  const creditColumn = find(/credit/i, /deposit/i, /^cr$/i);
  if (
    dateColumn < 0 ||
    descriptionColumn < 0 ||
    (amountColumn < 0 && (debitColumn < 0 || creditColumn < 0))
  )
    return null;
  const dates = sample.map((r) => r[dateColumn] ?? "");
  const readable = (f: (typeof DATE_FORMATS)[number]) => dates.filter((d) => parseDate(d, f) !== null).length;
  const dateFormat = [...DATE_FORMATS].sort((x, y) => readable(y) - readable(x))[0];
  const amounts = sample
    .map((r) => r[amountColumn >= 0 ? amountColumn : debitColumn] ?? "")
    .join(" ");
  const decimal =
    /\d,\d{2}(\D|$)/.test(amounts) && !/\d\.\d{2}(\D|$)/.test(amounts)
      ? ","
      : ".";
  return {
    hasHeader: true,
    delimiter: delimiter as ",",
    dateColumn,
    dateFormat,
    descriptionColumn,
    amountColumn: amountColumn >= 0 ? amountColumn : null,
    debitColumn: amountColumn >= 0 ? null : debitColumn,
    creditColumn: amountColumn >= 0 ? null : creditColumn,
    decimal,
    negateAmounts: false,
  };
}

export function previewImport(body: unknown) {
  const input = parseWith(ImportPreviewRequest, body);
  const delimiter = input.delimiter ?? guessDelimiter(input.csv);
  const rows = parseCsv(input.csv, delimiter);
  if (rows.length === 0) throw bad("csv: The file has no rows");
  const [headers, ...rest] = rows;
  return {
    delimiter,
    headers,
    sample: rest.slice(0, 8),
    guess: guessMapping(headers, rest.slice(0, 8), delimiter),
    rows: rest.length,
  };
}

type BatchRow = Prisma.ImportBatchGetPayload<{ include: { rows: true } }>;
function batchOut(
  b: BatchRow,
  errors: { rowNo: number; message: string }[] = [],
) {
  return {
    id: b.id,
    accountId: b.accountId,
    fileName: b.fileName,
    status: b.status as "review",
    statementBalanceMinor: s(b.statementBalanceMinor),
    statementDate: day(b.statementDate),
    rows: [...b.rows]
      .sort((x, y) => x.rowNo - y.rowNo)
      .map((r) => ({
        id: r.id,
        rowNo: r.rowNo,
        date: day(r.date)!,
        amountMinor: r.amountMinor.toString(),
        description: r.description,
        status: r.status as "new",
        matchTxnId: r.matchTxnId,
        categoryId: r.categoryId,
      })),
    errors,
    createdAt: b.createdAt.toISOString(),
  };
}

/**
 * Reads a statement into rows for review. Nothing is recorded yet. Each row
 * is checked against earlier imports (same account, date, amount and
 * description) and against entries already in the ledger (same account and
 * amount within three days), so it is clear what is new.
 */
export async function createImport(
  db: PrismaClient,
  userId: string,
  body: unknown,
) {
  const input = parseWith(ImportCreate, body);
  const account = await ownAccount(db, userId, input.accountId);
  const m = input.mapping;
  const cells = parseCsv(input.csv, m.delimiter);
  const data = m.hasHeader ? cells.slice(1) : cells;
  if (data.length > 5000) throw bad("csv: Import up to 5,000 rows at a time");
  const errors: { rowNo: number; message: string }[] = [];
  const parsed: {
    rowNo: number;
    date: string;
    amount: bigint;
    description: string;
    hash: string;
  }[] = [];
  data.forEach((r, i) => {
    const rowNo = i + 1 + (m.hasHeader ? 1 : 0);
    const date = parseDate(r[m.dateColumn] ?? "", m.dateFormat);
    if (!date)
      return errors.push({
        rowNo,
        message: `Unreadable date "${r[m.dateColumn] ?? ""}"`,
      });
    let amount: bigint | null;
    if (m.amountColumn != null)
      amount = parseAmount(
        r[m.amountColumn] ?? "",
        account.currency,
        m.decimal,
      );
    else {
      const debit = parseAmount(
        r[m.debitColumn!] ?? "",
        account.currency,
        m.decimal,
      );
      const credit = parseAmount(
        r[m.creditColumn!] ?? "",
        account.currency,
        m.decimal,
      );
      amount =
        debit || credit
          ? (credit ? abs(credit) : 0n) - (debit ? abs(debit) : 0n)
          : null;
    }
    if (amount === null || amount === 0n)
      return errors.push({ rowNo, message: "No amount" });
    if (m.negateAmounts) amount = -amount;
    const description =
      (r[m.descriptionColumn] ?? "").trim().slice(0, 200) || "(no description)";
    parsed.push({
      rowNo,
      date,
      amount,
      description,
      hash: importKey(account.id, date, amount, description),
    });
  });
  if (parsed.length === 0)
    throw bad(
      errors[0]
        ? `csv: Row ${errors[0].rowNo}: ${errors[0].message}`
        : "csv: No rows to import",
    );

  const hashes = [...new Set(parsed.map((p) => p.hash))];
  const imported = new Set(
    (
      await db.txn.findMany({
        where: { accountId: account.id, importHash: { in: hashes } },
        select: { importHash: true },
      })
    ).map((t) => t.importHash),
  );
  const dates = parsed.map((p) => p.date).sort();
  const existing = await db.txn.findMany({
    where: {
      userId,
      accountId: account.id,
      deletedAt: null,
      importHash: null,
      date: {
        gte: dbDate(addDays(dates[0], -3)),
        lte: dbDate(addDays(dates.at(-1)!, 3)),
      },
    },
    select: { id: true, date: true, amountMinor: true },
  });
  const used = new Set<string>();
  const seen = new Set<string>();
  const rows = parsed.map((p) => {
    if (imported.has(p.hash) || seen.has(p.hash))
      return { ...p, status: "duplicate", matchTxnId: null };
    seen.add(p.hash);
    const match = existing.find(
      (e) =>
        !used.has(e.id) &&
        e.amountMinor === p.amount &&
        Math.abs(Date.parse(day(e.date)!) - Date.parse(p.date)) <=
          3 * 86_400_000,
    );
    if (match) {
      used.add(match.id);
      return { ...p, status: "matched", matchTxnId: match.id };
    }
    return { ...p, status: "new", matchTxnId: null };
  });
  const batch = await db.importBatch.create({
    data: {
      userId,
      accountId: account.id,
      fileName: input.fileName,
      mapping: m as Prisma.InputJsonValue,
      statementBalanceMinor: input.statementBalanceMinor
        ? BigInt(input.statementBalanceMinor)
        : null,
      statementDate: input.statementDate ? dbDate(input.statementDate) : null,
      rows: {
        create: rows.map((r) => ({
          rowNo: r.rowNo,
          date: dbDate(r.date),
          amountMinor: r.amount,
          description: r.description,
          hash: r.hash,
          status: r.status,
          matchTxnId: r.matchTxnId,
        })),
      },
    },
    include: { rows: true },
  });
  return batchOut(batch, errors);
}

async function ownBatch(db: Db, userId: string, id: string) {
  if (!id) throw notFound("Import");
  const b = await db.importBatch.findFirst({
    where: { id, userId },
    include: { rows: true },
  });
  if (!b) throw notFound("Import");
  return b;
}

export async function listImports(db: PrismaClient, userId: string) {
  const rows = await db.importBatch.findMany({
    where: { userId },
    include: { rows: true },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return { items: rows.map((b) => batchOut(b)) };
}

export const getImport = async (db: PrismaClient, userId: string, id: string) =>
  batchOut(await ownBatch(db, userId, id));

export async function patchImportRows(
  db: PrismaClient,
  userId: string,
  id: string,
  body: unknown,
) {
  const input = parseWith(ImportRowsPatch, body);
  const b = await ownBatch(db, userId, id);
  if (b.status !== "review")
    throw new HttpError(409, "committed", "This import is finished");
  if (input.categoryId) await ownCategory(db, userId, input.categoryId);
  await db.importRow.updateMany({
    where: {
      batchId: b.id,
      id: { in: input.rowIds },
      status: { in: ["new", "skipped"] },
    },
    data: {
      ...(input.status ? { status: input.status } : {}),
      ...(input.categoryId !== undefined
        ? { categoryId: input.categoryId }
        : {}),
    },
  });
  return getImport(db, userId, id);
}

export async function discardImport(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const b = await ownBatch(db, userId, id);
  if (b.status === "review")
    await db.importBatch.update({
      where: { id: b.id },
      data: { status: "discarded" },
    });
}

/**
 * Records the new rows as expenses or income, marks matched entries as
 * reconciled, and compares the account with the statement's closing balance.
 */
export async function commitImport(
  db: PrismaClient,
  userId: string,
  id: string,
) {
  const b = await ownBatch(db, userId, id);
  if (b.status !== "review")
    throw new HttpError(409, "committed", "This import is finished");
  let imported = 0;
  let skipped = 0;
  for (const r of [...b.rows].sort((x, y) => x.rowNo - y.rowNo)) {
    if (r.status === "matched" && r.matchTxnId) {
      // Remember the statement line, so importing it again finds a duplicate.
      await db.txn.updateMany({
        where: { id: r.matchTxnId, userId, importHash: null },
        data: { importHash: r.hash },
      });
      await db.txn.updateMany({
        where: { id: r.matchTxnId, userId },
        data: { reconciled: true },
      });
      continue;
    }
    if (r.status !== "new") {
      skipped += 1;
      continue;
    }
    const created = await createTxn(db, userId, {
      type: r.amountMinor < 0n ? "expense" : "income",
      date: day(r.date)!,
      accountId: b.accountId,
      amountMinor: abs(r.amountMinor).toString(),
      payee: r.description.slice(0, 120),
      categoryId: r.categoryId,
    });
    await db.txn.update({
      where: { id: created.id },
      data: { importHash: r.hash, reconciled: true },
    });
    await db.importRow.update({
      where: { id: r.id },
      data: { status: "imported", matchTxnId: created.id },
    });
    imported += 1;
  }
  await db.importBatch.update({
    where: { id: b.id },
    data: { status: "committed" },
  });
  const reconciliation =
    b.statementBalanceMinor !== null
      ? await reconcile(
          db,
          userId,
          b.accountId,
          day(b.statementDate) ?? (await today(db, userId)),
          b.statementBalanceMinor.toString(),
        )
      : null;
  return { imported, skipped, reconciliation };
}

/** Statement balance against the computed balance on a date, with entries not yet ticked off. */
export async function reconcile(
  db: PrismaClient,
  userId: string,
  accountId: string,
  date: string,
  statementMinor: string,
) {
  const account = await ownAccount(db, userId, accountId);
  const sum = await db.txn.aggregate({
    where: {
      userId,
      accountId,
      deletedAt: null,
      status: { not: "in_transit" },
      date: { lte: dbDate(date) },
    },
    _sum: { amountMinor: true },
  });
  const computed = account.openingMinor + (sum._sum.amountMinor ?? 0n);
  const open = await db.txn.findMany({
    where: {
      userId,
      accountId,
      deletedAt: null,
      reconciled: false,
      date: { lte: dbDate(date) },
    },
    include: TXN_INCLUDE,
    orderBy: { date: "desc" },
    take: 200,
  });
  const statement = BigInt(statementMinor);
  return {
    accountId,
    date,
    computedMinor: computed.toString(),
    statementMinor: statement.toString(),
    differenceMinor: (statement - computed).toString(),
    unreconciled: open.map(txnOut),
  };
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/** Cells that a spreadsheet would run as a formula get a leading quote. Plain negative numbers stay numbers. */
const risky = (v: string) => /^[=+@\t\r]/.test(v) || (/^-/.test(v) && !/^-\d+(\.\d+)?$/.test(v));
const cell = (v: string) => {
  const safe = risky(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) || safe !== v ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: string[][]) =>
  rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

/** Rows for a transactions export, amounts in major units of each account's currency. */
export async function exportRows(
  db: PrismaClient,
  userId: string,
  q: { from?: string; to?: string; kind?: string },
) {
  const { fromMinor } = await import("@/lib/money");
  const date = await today(db, userId);
  const from = q.from ?? `${date.slice(0, 4)}-01-01`;
  const to = q.to ?? date;
  if (q.kind === "budgets") {
    const { listBudgets } = await import("./planning");
    const { items } = await listBudgets(db, userId, to);
    const cats = new Map(
      (await db.finCategory.findMany({ where: { userId } })).map((c) => [
        c.id,
        c.name,
      ]),
    );
    return [
      [
        "Budget",
        "Period start",
        "Category",
        "Planned",
        "Spent",
        "Remaining",
        "Currency",
      ],
      ...items.flatMap((b) =>
        b.lines.map((l) => [
          b.budget.name,
          b.period.start,
          l.categoryId ? (cats.get(l.categoryId) ?? "") : "Everything",
          fromMinor(BigInt(l.planned), b.budget.currency),
          fromMinor(BigInt(l.spent), b.budget.currency),
          fromMinor(BigInt(l.remaining), b.budget.currency),
          b.budget.currency,
        ]),
      ),
    ];
  }
  if (q.kind === "debts") {
    const { listDebts } = await import("./planning");
    const { items } = await listDebts(db, userId);
    return [
      [
        "Direction",
        "With",
        "Start",
        "Principal",
        "Still owed",
        "Interest paid",
        "Currency",
        "Status",
      ],
      ...items.map((d) => [
        d.direction,
        d.counterparty,
        d.startDate,
        fromMinor(BigInt(d.principalMinor), d.currency),
        fromMinor(BigInt(d.totalDueMinor), d.currency),
        fromMinor(BigInt(d.interestPaidMinor), d.currency),
        d.currency,
        d.status,
      ]),
    ];
  }
  const rows = await db.txn.findMany({
    where: {
      userId,
      deletedAt: null,
      date: { gte: dbDate(from), lte: dbDate(to) },
    },
    include: TXN_INCLUDE,
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const accounts = new Map(
    (await db.finAccount.findMany({ where: { userId } })).map((a) => [
      a.id,
      a.name,
    ]),
  );
  const categories = new Map(
    (await db.finCategory.findMany({ where: { userId } })).map((c) => [
      c.id,
      c.name,
    ]),
  );
  return [
    [
      "Date",
      "Type",
      "Account",
      "Payee",
      "Category",
      "Amount",
      "Currency",
      "Reporting amount",
      "Reporting currency",
      "Rate",
      "Status",
      "Tags",
      "Note",
    ],
    ...rows.map((r) => [
      day(r.date)!,
      r.role === "main" ? r.type : `${r.type} (${r.role})`,
      accounts.get(r.accountId) ?? "",
      r.payee ?? "",
      (r.categoryId && categories.get(r.categoryId)) || "",
      fromMinor(r.amountMinor, r.currency),
      r.currency,
      fromMinor(r.reportingMinor, r.reportingCurrency),
      r.reportingCurrency,
      r.rate,
      r.status,
      r.tags.map((t) => t.tag.name).join("; "),
      r.note ?? "",
    ]),
  ];
}

export async function reconcileAccount(
  db: PrismaClient,
  userId: string,
  accountId: string,
  body: unknown,
) {
  const input = parseWith(ReconcileRequest, body);
  return reconcile(db, userId, accountId, input.date, input.statementMinor);
}

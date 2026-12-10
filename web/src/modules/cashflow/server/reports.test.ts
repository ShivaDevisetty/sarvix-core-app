import { inflateRawSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crc32, xlsx } from "@/lib/xlsx";
import { createTestAccount, ctx, deleteTestAccounts, type TestAccount } from "@/test/accounts";
import { parseAmount, parseCsv, parseDate, toCsv } from "./reports";

void inflateRawSync;

describe("statement parsing", () => {
  it("reads quoted CSV cells, CRLF and a byte-order mark", () => {
    expect(parseCsv('﻿Date,Desc,Amount\r\n2026-03-01,"Coffee, large",-4.50\r\n2026-03-02,"Say ""hi""",10\r\n\r\n')).toEqual([
      ["Date", "Desc", "Amount"],
      ["2026-03-01", "Coffee, large", "-4.50"],
      ["2026-03-02", 'Say "hi"', "10"],
    ]);
    expect(parseCsv("a;b\n1;2", ";")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("reads dates in each layout and refuses impossible ones", () => {
    expect(parseDate("2026-03-09", "YYYY-MM-DD")).toBe("2026-03-09");
    expect(parseDate("09/03/2026", "DD/MM/YYYY")).toBe("2026-03-09");
    expect(parseDate("03/09/2026", "MM/DD/YYYY")).toBe("2026-03-09");
    expect(parseDate("9.3.26", "DD.MM.YYYY")).toBe("2026-03-09");
    expect(parseDate("31/02/2026", "DD/MM/YYYY")).toBeNull();
    expect(parseDate("soon", "YYYY-MM-DD")).toBeNull();
  });

  it("reads amounts with separators, signs, brackets and Dr/Cr", () => {
    expect(parseAmount("1,234.50", "INR", ".")).toBe(123450n);
    expect(parseAmount("-3,5", "EUR", ",")).toBe(-350n);
    expect(parseAmount("1.234,56", "EUR", ",")).toBe(123456n);
    expect(parseAmount("(12.00)", "USD", ".")).toBe(-1200n);
    expect(parseAmount("₹ 200.00 Dr", "INR", ".")).toBe(-20000n);
    expect(parseAmount("200 CR", "INR", ".")).toBe(20000n);
    expect(parseAmount("12.345", "KWD", ".")).toBe(12345n);
    expect(parseAmount("", "INR", ".")).toBeNull();
    expect(parseAmount("abc", "INR", ".")).toBeNull();
  });

  it("quotes CSV export cells and defuses formulas", () => {
    expect(toCsv([["a,b", '"q"', "=SUM(A1)", "plain"]])).toBe('"a,b","""q""","\'=SUM(A1)",plain\r\n');
  });

  it("writes a zip whose entries check out", () => {
    const book = xlsx("Transactions", [["Date", "Amount"], ["2026-03-01", "-4.50"], ["2026-03-02", "<b>&"]]);
    const view = new DataView(book.buffer, book.byteOffset, book.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // Walk the local entries and check each CRC.
    let at = 0;
    const names: string[] = [];
    while (view.getUint32(at, true) === 0x04034b50) {
      const crc = view.getUint32(at + 14, true);
      const size = view.getUint32(at + 18, true);
      const nameLen = view.getUint16(at + 26, true);
      names.push(new TextDecoder().decode(book.subarray(at + 30, at + 30 + nameLen)));
      const data = book.subarray(at + 30 + nameLen, at + 30 + nameLen + size);
      expect(crc32(data)).toBe(crc);
      if (names.at(-1) === "xl/worksheets/sheet1.xml") {
        const xml = new TextDecoder().decode(data);
        expect(xml).toContain("<v>-4.50</v>");
        expect(xml).toContain("&lt;b&gt;&amp;");
      }
      at += 30 + nameLen + size;
    }
    expect(names).toContain("[Content_Types].xml");
    expect(names).toContain("xl/workbook.xml");
  });
});

type Handler = (req: Request, c: { params: Promise<never> }) => Promise<Response>;
const call = async (h: Handler, req: Request, params: Record<string, string> = {}) => {
  const res = await h(req, ctx(params) as never);
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, type, body: res.status === 204 ? null : type.includes("json") ? await res.json() : await res.text() };
};

describe.skipIf(!process.env.DATABASE_URL)("Cashflow reports and imports API", () => {
  let a: TestAccount;
  let db: import("@/generated/prisma/client").PrismaClient;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: Record<string, any> = {};
  let bank: string;
  let cash: string;
  const go = (route: string, method: string, path: string, body?: unknown, params: Record<string, string> = {}) =>
    call(r[route][method] as Handler, a.req(`/api/v1/cashflow/${path}`, { method, body }), params);

  const CSV = [
    "Txn Date,Narration,Withdrawal,Deposit,Balance",
    "01/03/2026,UPI-Grocer,1250.00,,98750.00",
    "02/03/2026,Salary March,,500000.00,598750.00",
    '03/03/2026,"Rent, March",200000.00,,398750.00',
    "04/03/2026,ATM,5000.00,,393750.00",
    "bad,row,1,,",
  ].join("\n");

  beforeAll(async () => {
    a = await createTestAccount("report-a");
    db = (await import("@/server/db")).requireDb();
    await db.userSettings.updateMany({ where: { userId: a.userId }, data: { timeZone: "UTC", currency: "INR", country: "IN" } });
    for (const p of ["accounts", "transactions", "overview", "insights", "reports", "reports/run", "imports/preview", "imports", "imports/[id]", "imports/[id]/commit", "accounts/[id]/reconcile", "export"]) {
      r[p] = await import(/* @vite-ignore */ `@/app/api/v1/cashflow/${p}/route`);
    }
    bank = (await go("accounts", "POST", "accounts", { name: "HDFC", type: "bank", currency: "INR", openingMinor: "10000000" })).body.id;
    cash = (await go("accounts", "POST", "accounts", { name: "Cash", type: "cash", currency: "INR" })).body.id;
  });
  afterAll(() => deleteTestAccounts(a));

  it("guesses the columns of a bank statement", async () => {
    const p = await go("imports/preview", "POST", "imports/preview", { csv: CSV });
    expect(p.status).toBe(200);
    expect(p.body.guess).toMatchObject({ dateColumn: 0, descriptionColumn: 1, debitColumn: 2, creditColumn: 3, dateFormat: "DD/MM/YYYY" });
    expect(p.body.rows).toBe(5);
  });

  it("imports new rows, matches ones already entered, and skips repeats", async () => {
    // Already typed in by hand: the ATM withdrawal (a day earlier).
    const atm = await go("transactions", "POST", "transactions", { type: "expense", date: "2026-03-03", accountId: bank, amountMinor: "500000", payee: "Cash" });
    const mapping = (await go("imports/preview", "POST", "imports/preview", { csv: CSV })).body.guess;
    const first = await go("imports", "POST", "imports", { accountId: bank, fileName: "march.csv", csv: CSV, mapping, statementBalanceMinor: "39375000", statementDate: "2026-03-04" });
    expect(first.status).toBe(201);
    expect(first.body.errors).toEqual([{ rowNo: 6, message: 'Unreadable date "bad"' }]);
    const statuses = first.body.rows.map((x: { description: string; status: string; amountMinor: string }) => [x.description, x.status, x.amountMinor]);
    expect(statuses).toEqual([
      ["UPI-Grocer", "new", "-125000"],
      ["Salary March", "new", "50000000"],
      ["Rent, March", "new", "-20000000"],
      ["ATM", "matched", "-500000"],
    ]);
    const done = await go("imports/[id]/commit", "POST", `imports/${first.body.id}/commit`, {}, { id: first.body.id });
    expect(done.body).toMatchObject({ imported: 3, skipped: 0 });
    expect(done.body.reconciliation).toMatchObject({ computedMinor: "39375000", statementMinor: "39375000", differenceMinor: "0" });
    expect((await db.txn.findUnique({ where: { id: atm.body.id } }))?.reconciled).toBe(true);

    const again = await go("imports", "POST", "imports", { accountId: bank, fileName: "march-again.csv", csv: CSV, mapping });
    expect(again.body.rows.every((x: { status: string }) => x.status === "duplicate")).toBe(true);
    const twice = await go("imports/[id]/commit", "POST", `imports/${again.body.id}/commit`, {}, { id: again.body.id });
    expect(twice.body).toMatchObject({ imported: 0, skipped: 4 });
    expect(await db.txn.count({ where: { userId: a.userId, accountId: bank, deletedAt: null } })).toBe(4);
  });

  it("reports a gap between the statement and the ledger", async () => {
    const rec = await go("accounts/[id]/reconcile", "POST", `accounts/${bank}/reconcile`, { date: "2026-03-04", statementMinor: "39370000" }, { id: bank });
    expect(rec.body.differenceMinor).toBe("-5000");
  });

  it("gives insights without counting transfers or lending as spending", async () => {
    await go("transactions", "POST", "transactions", { type: "transfer", date: "2026-03-06", accountId: bank, toAccountId: cash, amountMinor: "1000000" });
    await go("transactions", "POST", "transactions", { type: "lent", date: "2026-03-06", accountId: cash, amountMinor: "200000", counterparty: "Sam" });
    await go("transactions", "POST", "transactions", { type: "expense", date: "2026-03-07", accountId: cash, amountMinor: "30000", payee: "Tea stall", tags: ["snacks"] });
    const i = await go("insights", "GET", "insights?from=2026-03-01&to=2026-03-31");
    expect(i.body.totals).toEqual({ income: "50000000", expense: "20655000", net: "29345000" });
    expect(i.body.transfers.moved).toBe("1000000");
    expect(i.body.byTag).toEqual([{ key: "snacks", label: "snacks", amountMinor: "30000", count: 1 }]);
    expect(i.body.byMonth).toEqual([{ month: "2026-03", income: "50000000", expense: "20655000" }]);
    const rep = await go("reports/run", "POST", "reports/run", { from: "2026-03-01", to: "2026-03-31", groupBy: "account" });
    const byAcc = Object.fromEntries(rep.body.rows.map((x: { label: string; expense: string }) => [x.label, x.expense]));
    expect(byAcc).toEqual({ HDFC: "20625000", Cash: "30000" });
    const saved = await go("reports", "POST", "reports", { name: "By account", definition: { groupBy: "account" } });
    expect(saved.status).toBe(201);
  });

  it("exports CSV and Excel", async () => {
    const csv = await go("export", "GET", "export?from=2026-03-01&to=2026-03-31");
    expect(csv.type).toContain("text/csv");
    expect(csv.body.split("\r\n")[0]).toContain("Date,Type,Account");
    expect(csv.body).toContain('"Rent, March"');
    const res = await (r.export.GET as Handler)(a.req("/api/v1/cashflow/export?format=xlsx&kind=debts"), ctx() as never);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new DataView(bytes.buffer).getUint32(0, true)).toBe(0x04034b50);
  });

  it("summarises the month on the overview", async () => {
    const o = await go("overview", "GET", "overview");
    expect(o.status).toBe(200);
    expect(o.body).toMatchObject({ currency: "INR", accounts: 2, privacyMode: false, missingRates: [] });
  });
});
